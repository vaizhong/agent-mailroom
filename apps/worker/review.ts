import type {
  Draft,
  DraftVersion,
  ReplyContext,
} from "../../packages/core/outbox";
import { Problem, type Actor, type Env } from "./auth";
import {
  active,
  draftText,
  event,
  lookup,
  present,
  type RecordDraft,
} from "./drafts";

// The final check belongs to the UPDATE claiming the send, never just the UI.
export const freshReply = `(o.parent IS NULL OR EXISTS (
  SELECT 1 FROM reply_context c WHERE c.id=o.id AND c.stale=0
  AND coalesce(c.result,'') NOT IN ('sending','unknown')
))`;

export async function reviewDetails(
  env: Env,
  actor: Actor,
  row: RecordDraft,
): Promise<Draft> {
  const draft = present(env, row);
  if (actor.scope !== "admin" || !row.agent) return draft;
  const [history, context] = await env.DB.batch([
    env.DB.prepare(
      "SELECT revision,previous,body,actor,reason,at,reviewed_message AS reviewedMessage,reviewed_reply AS reviewedReply,reviewed_task AS reviewedTask,reviewed_through AS reviewedThrough FROM draft_versions WHERE draft=? ORDER BY seq DESC LIMIT 20",
    ).bind(row.id),
    env.DB.prepare(
      `SELECT latest,throughSeq AS through,received,sender,
      (SELECT reply_address FROM messages WHERE id=c.latest) AS replyTo,
      receipt,replied,responder,result,stale,taskRevision,body_conflict AS conflict FROM reply_context c WHERE id=?`,
    ).bind(row.id),
  ]);
  draft.versions = history.results as unknown as DraftVersion[];
  const c = context.results[0] as unknown as ReplyContext | undefined;
  if (c) {
    draft.context = { ...c, stale: !!c.stale, conflict: !!c.conflict };
    if (c.stale) draft.retryable = false;
  }
  return draft;
}

// Save a new version only for the exact thread state that the admin reviewed.
// The immutable prior body also preserves idempotency for the submitting agent.
export async function revise(
  env: Env,
  actor: Actor,
  row: RecordDraft,
  data: Record<string, unknown>,
) {
  const { text, reason, latest, receipt, taskRevision, through } = data;
  if (
    !draftText(text) ||
    typeof reason !== "string" ||
    reason.length > 500 ||
    Object.keys(data).some(
      (k) =>
        ![
          "revision",
          "text",
          "reason",
          "latest",
          "receipt",
          "taskRevision",
          "through",
        ].includes(k),
    ) ||
    (taskRevision != null && typeof taskRevision !== "string") ||
    (row.parent &&
      (typeof latest !== "string" ||
        typeof through !== "number" ||
        !Number.isSafeInteger(through) ||
        typeof receipt !== "number" ||
        !Number.isSafeInteger(receipt))) ||
    (!row.parent &&
      (latest != null ||
        receipt != null ||
        taskRevision != null ||
        through != null))
  )
    throw new Problem(400, "Invalid revision");
  const now = Date.now(),
    revision = crypto.randomUUID(),
    db = env.DB;
  const save = db
    .prepare(
      `INSERT INTO draft_versions(draft,revision,previous,body,actor,reason,reviewed_message,reviewed_reply,reviewed_task,reviewed_through,at)
    SELECT o.id,?2,o.revision,o.body,?3,?4,c.latest,coalesce(c.receipt,0),c.taskRevision,c.throughSeq,?1
    FROM outbox o JOIN agents a ON a.id=o.agent LEFT JOIN reply_context c ON c.id=o.id
    WHERE o.id=?5 AND o.revision=?6 AND o.state='pending' AND ${active}
      AND (o.body<>?7 OR c.stale=1)
      AND (o.parent IS NULL OR (c.latest=?8 AND c.receipt=?9 AND c.taskRevision IS ?10 AND c.throughSeq=?11
        AND coalesce(c.result,'') NOT IN ('sending','unknown') AND (c.stale=0 OR ?4<>'')))`,
    )
    .bind(
      now,
      revision,
      actor.id,
      reason.trim(),
      row.id,
      row.revision,
      text,
      latest ?? null,
      receipt ?? 0,
      taskRevision ?? null,
      through ?? null,
    );
  const [saved] = await db.batch([
    save,
    db
      .prepare(
        `UPDATE outbox SET revision=?1,updated=?2,body=?3,reviewed_message=?4,reviewed_reply=?5,reviewed_task=?8,reviewed_through=?9
       WHERE id=?6 AND revision=?7 AND EXISTS(SELECT 1 FROM draft_versions WHERE revision=?1 AND draft=?6)`,
      )
      .bind(
        revision,
        now,
        text,
        latest ?? null,
        receipt ?? 0,
        row.id,
        row.revision,
        taskRevision ?? null,
        through ?? null,
      ),
    event(db, actor, "outbox.revise", row.id, revision, now),
  ]);
  if (!saved.meta.changes)
    throw new Problem(409, "Reload the conversation before revising");
  return reviewDetails(env, actor, await lookup(env, actor, row.id));
}

export function claimReceipt(
  db: D1Database,
  id: string,
  revision: string,
  now: number,
) {
  return db
    .prepare(
      `INSERT INTO reply_receipts(message,draft,at)
    SELECT coalesce(reviewed_message,parent),id,? FROM outbox
    WHERE id=? AND revision=? AND state='sending' AND parent IS NOT NULL
    ON CONFLICT(draft) DO NOTHING`,
    )
    .bind(now, id, revision);
}
