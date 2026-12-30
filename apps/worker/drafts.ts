import { noReview } from "./review-lock";
import { recipientOf, addressOf, Problem, type Actor, type Env } from "./auth";
import type {
  Draft,
  DraftPage,
  DraftSummary,
} from "../../packages/core/outbox";
import { senderMode, type Payload } from "./resend";

export const active = `o.agent IS NOT NULL AND a.revoked IS NULL AND a.expires>?1 AND a.outbound!='none'
 AND (o.parent IS NOT NULL OR a.outbound='compose')
 AND NOT EXISTS(SELECT 1 FROM tasks linked WHERE linked.message=o.parent
   AND (linked.completed IS NOT NULL OR linked.owner IS NOT o.agent))
 AND EXISTS(SELECT 1 FROM agent_grants g WHERE g.agent=o.agent AND g.mailbox=o.mailbox)`;
export const effective = `CASE
 WHEN o.state='pending' AND NOT (${active}) THEN 'inactive'
 WHEN o.state='sending' AND o.updated<=?1-60000 THEN 'unknown'
 ELSE o.state END`;
const columns = `o.seq,o.id,o.agent,o.automation,coalesce(a.name,o.automation) name,o.mailbox,o.recipient AS "to",o.subject,o.parent,
 ${effective} AS state,o.created,o.updated`;
const tables = " FROM outbox o LEFT JOIN agents a ON o.agent=a.id ";
export const retryWindow = 23 * 3600 * 1000;
export function event(
  db: D1Database,
  actor: Pick<Actor, "id">,
  action: string,
  id: string,
  revision: string,
  now: number,
) {
  return db
    .prepare(
      "INSERT INTO audit(actor,action,mailbox,target,at) SELECT ?,?,mailbox,id,? FROM outbox WHERE id=? AND revision=?",
    )
    .bind(actor.id, action, now, id, revision);
}

export async function listDrafts(
  env: Env,
  actor: Actor,
  query: URLSearchParams,
): Promise<DraftPage> {
  const view = query.get("view") ?? "all";
  const before = query.get("before");
  if (
    !["pending", "history", "all"].includes(view) ||
    (before !== null &&
      (!/^[1-9][0-9]*$/.test(before) || !Number.isSafeInteger(Number(before))))
  )
    throw new Problem(400, "Invalid view or cursor");
  const args: (number | string)[] = [Date.now()];
  let where = " WHERE 1=1";
  if (actor.scope !== "admin") {
    where +=
      " AND o.agent=?2 AND EXISTS(SELECT 1 FROM agent_grants g WHERE g.agent=o.agent AND g.mailbox=o.mailbox)";
    args.push(actor.id);
  }
  const count = env.DB.prepare(
    "SELECT count(*) AS n" +
      tables +
      where +
      " AND o.state='pending' AND " +
      active,
  ).bind(...args);
  if (view === "pending") where += " AND o.state='pending' AND " + active;
  if (view === "history") where += " AND " + effective + "!='pending'";
  if (before) {
    where += " AND o.seq<?";
    args.push(Number(before));
  }
  const stale =
    actor.scope === "admin"
      ? ",CASE WHEN o.state='pending' AND o.parent IS NOT NULL THEN (SELECT stale FROM reply_context c WHERE c.id=o.id) END needsReview"
      : "";
  const rows = env.DB.prepare(
    "SELECT " +
      columns +
      stale +
      tables +
      where +
      " ORDER BY o.seq DESC LIMIT 26",
  ).bind(...args);
  const [total, page] = await env.DB.batch([count, rows]);
  const items = (page.results.slice(0, 25) as unknown as DraftSummary[]).map(
    ({ needsReview, ...item }) =>
      needsReview ? { ...item, needsReview: true } : item,
  );
  return {
    items,
    next: page.results.length > 25 ? items[24].seq : null,
    pending: Number((total.results[0] as { n: number }).n),
  };
}

export type RecordDraft = Omit<
  Draft,
  "mode" | "retryable" | "confirmRecipient"
> &
  Payload & { enabled: number; changedAddress: number; submitted: string };
export async function lookup(env: Env, actor: Actor, id: string) {
  const own =
    actor.scope === "admin"
      ? ""
      : " AND o.agent=? AND EXISTS(SELECT 1 FROM agent_grants g WHERE g.agent=o.agent AND g.mailbox=o.mailbox)";
  const row = await env.DB.prepare(
    `SELECT ${columns},o.body AS text,o.reason,o.provider_id AS providerId,o.approved,o.approved_revision AS approvedRevision,o.revision,
 EXISTS(SELECT 1 FROM messages latest WHERE latest.id=o.reviewed_message
   AND (latest.sender<>o.recipient OR latest.reply_address IS NOT o.recipient)) changedAddress,
 coalesce((SELECT body FROM draft_versions WHERE draft=o.id ORDER BY seq LIMIT 1),o.body) submitted,
 o.in_reply_to AS inReplyTo,o.thread_refs AS threadRefs,m.sender AS originalSender,
 (${active}) AS enabled ${tables} LEFT JOIN messages m ON m.id=o.parent WHERE o.id=?${own}`,
  )
    .bind(Date.now(), id, ...(own ? [actor.id] : []))
    .first<RecordDraft>();
  if (!row) throw new Problem(404, "Draft not found");
  return row;
}
export function present(env: Env, row: RecordDraft): Draft {
  const {
    inReplyTo,
    threadRefs,
    enabled,
    submitted,
    changedAddress,
    ...draft
  } = row;
  const mode = senderMode(env, draft.mailbox);
  const retryable = Boolean(
    enabled &&
      mode === "resend" &&
      draft.approved &&
      Date.now() - draft.approved < retryWindow &&
      (draft.state === "failed" || draft.state === "unknown"),
  );
  const confirmRecipient =
    !!draft.parent &&
    (recipientOf(draft.originalSender) !== draft.to || !!changedAddress);
  return { ...draft, mode, retryable, confirmRecipient };
}

export function draftText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    value.length <= 30000 &&
    !value.includes("\0")
  );
}

function subjectOf(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 512 ||
    /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(value)
  )
    throw new Problem(400, "Invalid subject");
  return value.trim();
}
export async function submit(
  env: Env,
  actor: Actor,
  body: Record<string, unknown>,
) {
  const db = env.DB;
  const mailbox = addressOf(body.mailbox);
  const { text, requestId, replyToId } = body;
  const reply = replyToId !== undefined;
  const fields = [
    "mailbox",
    "requestId",
    "text",
    ...(reply ? ["replyToId"] : ["to", "subject"]),
  ];
  if (
    Object.keys(body).some((k) => !fields.includes(k)) ||
    !draftText(text) ||
    typeof requestId !== "string" ||
    !/^[A-Za-z0-9_.-]{1,96}$/.test(requestId)
  )
    throw new Problem(400, "Invalid draft");
  if (!reply && actor.outbound !== "compose")
    throw new Problem(403, "New messages not permitted");
  if (
    !(await db
      .prepare("SELECT 1 FROM agent_grants WHERE mailbox=? AND agent=?")
      .bind(mailbox, actor.id)
      .first())
  )
    throw new Problem(403, "Mailbox not granted");
  let to: string,
    subject: string,
    parent: string | null = null,
    inReplyTo: string | null = null,
    refs: string | null = null;
  if (reply) {
    if (typeof replyToId !== "string" || !/^[a-f0-9]{64}$/.test(replyToId))
      throw new Problem(400, "Invalid message ID");
    const source = await db
      .prepare(
        "SELECT reply_address,subject,internet_id,thread_refs FROM messages WHERE id=? AND mailbox=?",
      )
      .bind(replyToId, mailbox)
      .first<{
        reply_address: string | null;
        subject: string;
        internet_id: string | null;
        thread_refs: string | null;
      }>();
    if (!source) throw new Problem(404, "Original message not found");
    if (!source.reply_address || !source.internet_id || !source.thread_refs)
      throw new Problem(
        422,
        "Original message lacks a single reply address or Message-ID",
      );
    to = source.reply_address;
    subject = subjectOf(
      /^re:/i.test(source.subject) ? source.subject : "Re: " + source.subject,
    );
    parent = replyToId;
    inReplyTo = source.internet_id;
    refs = source.thread_refs;
  } else {
    const recipient = recipientOf(body.to);
    if (!recipient) throw new Problem(400, "Invalid recipient");
    to = recipient;
    subject = subjectOf(body.subject);
  }
  const id = crypto.randomUUID(),
    rev = crypto.randomUUID(),
    now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO outbox(id,agent,mailbox,request_id,recipient,subject,body,parent,in_reply_to,thread_refs,state,created,updated,revision,conversation,reviewed_task,reviewed_through)
  SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'pending',?11,?12,?13,coalesce((SELECT conversation FROM messages WHERE id=?8 AND mailbox=?3),?1),
    (SELECT revision FROM tasks WHERE message=?8),
    (SELECT max(seq) FROM messages WHERE mailbox=?3 AND conversation=(SELECT conversation FROM messages WHERE id=?8))
  WHERE ?8 IS NULL OR ((NOT EXISTS (SELECT 1 FROM tasks WHERE message=?8)
    OR EXISTS (SELECT 1 FROM tasks t JOIN agents a ON a.id=t.owner JOIN agent_grants g ON g.agent=a.id AND g.mailbox=t.mailbox
        WHERE t.message=?8 AND t.owner=?2 AND t.completed IS NULL AND a.tasks=1 AND a.revoked IS NULL AND a.expires>?11))
    AND ${noReview("?8", "?11")})
  ON CONFLICT(agent,request_id) DO NOTHING`,
      )
      .bind(
        id,
        actor.id,
        mailbox,
        requestId,
        to,
        subject,
        text,
        parent,
        inReplyTo,
        refs,
        now,
        now,
        rev,
      ),
    event(db, actor, reply ? "outbox.reply" : "outbox.compose", id, rev, now),
  ]);
  const key = await db
    .prepare("SELECT id FROM outbox WHERE agent=? AND request_id=?")
    .bind(actor.id, requestId)
    .first<string>("id");
  if (!key)
    throw new Problem(
      409,
      "Claim the task and resolve existing drafts before replying",
    );
  const row = await lookup(env, actor, key);
  if (
    row.mailbox !== mailbox ||
    row.to !== to ||
    row.subject !== subject ||
    row.submitted !== text ||
    row.parent !== parent
  )
    throw new Problem(409, "Request ID already used for a different draft");
  return present(env, row);
}
