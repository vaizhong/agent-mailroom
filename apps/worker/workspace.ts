import { type Actor, addressOf, input, audit, Problem } from "./auth";
import { unified } from "../../packages/core/sources";
import { listThreads, timeline } from "./thread-list";
import type { MailFlags } from "../../packages/core/threads";

async function flags(
  db: D1Database,
  mailbox: string,
  key: string,
): Promise<MailFlags & { latest: string | null; answered: number | null }> {
  const row = await db
    .prepare(
      `SELECT
 coalesce((SELECT max(seq) FROM messages WHERE mailbox=?1 AND conversation=?2),0) throughSeq, m.id latest, r.at answered,
 (SELECT json_group_array(label) FROM mail_labels WHERE mailbox=?1 AND conversation=?2) tags,
 f.seen,f.archived,f.starred FROM (SELECT 1)
 LEFT JOIN messages m ON m.seq=(SELECT seq FROM messages WHERE mailbox=?1 AND conversation=?2 ORDER BY received DESC,seq DESC LIMIT 1)
 LEFT JOIN reply_receipts r ON r.message=m.id AND r.draft IS NULL
 LEFT JOIN mail_flags f ON f.mailbox=?1 AND f.conversation=?2`,
    )
    .bind(mailbox, key)
    .first<{
      throughSeq: number;
      latest: string | null;
      answered: number | null;
      tags: string;
      seen: number | null;
      archived: number | null;
      starred: number | null;
    }>();
  if (!row) throw new Problem(404, "No conversation");
  return {
    through: row.throughSeq,
    latest: row.latest,
    answered: row.answered,
    unread: row.throughSeq > (row.seen ?? 0),
    starred: !!row.starred,
    archived: !!row.archived && row.archived >= row.throughSeq,
    labels: JSON.parse(row.tags),
  };
}
async function update(
  db: D1Database,
  actor: Actor,
  mailbox: string,
  key: string,
  id: string,
  data: Record<string, unknown>,
) {
  const { action, label, through } = data;
  let write: D1PreparedStatement;
  if (action === "answered") {
    if (
      typeof through !== "number" ||
      !Number.isSafeInteger(through) ||
      through <= 0
    )
      throw new Problem(400, "Missing message boundary");
    write = db
      .prepare(
        `INSERT INTO reply_receipts(message,at)
      SELECT m.id,?4 FROM messages m
      WHERE m.mailbox=?1 AND m.conversation=?2 AND m.seq=(SELECT seq FROM messages WHERE mailbox=?1 AND conversation=?2 ORDER BY received DESC,seq DESC LIMIT 1)
        AND ?3=(SELECT max(seq) FROM messages WHERE mailbox=?1 AND conversation=?2)
        AND NOT EXISTS(SELECT 1 FROM reply_receipts r JOIN outbox o ON o.id=r.draft
          WHERE r.message=m.id AND o.state IN ('sending','unknown'))
      ON CONFLICT DO NOTHING`,
      )
      .bind(mailbox, key, through, Date.now());
  } else if (action === "label" || action === "unlabel") {
    if (
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 32 ||
      /[\x00-\x1f\x7f]/.test(label)
    )
      throw new Problem(400, "Invalid label");
    write = db
      .prepare(
        action === "label"
          ? "INSERT OR IGNORE INTO mail_labels(mailbox,conversation,label) VALUES(?,?,?)"
          : "DELETE FROM mail_labels WHERE mailbox=? AND conversation=? AND label=?",
      )
      .bind(mailbox, key, label.trim());
  } else {
    const names = {
      read: "seen",
      unread: "seen",
      archive: "archived",
      restore: "archived",
      star: "starred",
      unstar: "starred",
    };
    if (typeof action !== "string" || !Object.hasOwn(names, action))
      throw new Problem(400, "Unknown mail action");
    const field = names[action as keyof typeof names];
    let value = action === "star" ? 1 : 0;
    if (action === "read" || action === "archive") {
      if (
        typeof through !== "number" ||
        !Number.isSafeInteger(through) ||
        through <= 0
      )
        throw new Problem(400, "Missing message boundary");
      value = through;
    }
    // Use the newest *displayed* sequence so a racing arrival remains unread in the inbox.
    write = db
      .prepare(
        `INSERT INTO mail_flags(mailbox,conversation,${field})
   SELECT ?1,?2,?3 WHERE ?4=0 OR EXISTS(SELECT 1 FROM messages WHERE mailbox=?1 AND conversation=?2 AND seq=?4)
   ON CONFLICT(mailbox,conversation) DO UPDATE SET ${field}=excluded.${field}`,
      )
      .bind(mailbox, key, value, field === "starred" ? 0 : value);
  }
  const [result] = await db.batch([
    write,
    db
      .prepare(
        "INSERT INTO audit(actor,action,mailbox,target,at) SELECT ?,?,?,?,? WHERE changes()>0",
      )
      .bind(actor.id, "thread." + action, mailbox, id, Date.now()),
  ]);
  if (!result.meta.changes && action !== "label" && action !== "unlabel")
    throw new Problem(409, "Stale message boundary");
  return flags(db, mailbox, key);
}

export async function workspace(
  db: D1Database,
  actor: Actor,
  request: Request,
  path: string,
) {
  if (actor.scope !== "admin") {
    if (
      actor.scope !== "read" ||
      request.method !== "GET" ||
      !/^\/threads\/[a-f0-9]{64}$/.test(path)
    )
      throw new Problem(403, "Read access required");
    const params = new URL(request.url).searchParams;
    const mailbox = addressOf(params.get("mailbox"));
    const id = path.slice(9);
    const key = await db
      .prepare(
        "SELECT m.conversation FROM messages m JOIN agent_grants g ON g.mailbox=m.mailbox WHERE g.agent=? AND m.mailbox=? AND m.id=?",
      )
      .bind(actor.id, mailbox, id)
      .first<string>("conversation");
    if (!key) throw new Problem(404, "Unknown message");
    const page = await timeline(db, mailbox, key, params, actor.id);
    await audit(db, actor, "thread.read", mailbox, id).run();
    return {
      next: page.next,
      items: page.items.map(({ id, at, peer, state, subject }) => ({
        id,
        at,
        peer,
        state,
        subject,
      })),
    };
  }
  const params = new URL(request.url).searchParams;
  // Only an admin can aggregate. A conversation or write always needs a real address.
  if (
    request.method === "GET" &&
    (path === "/threads" || path === "/threads/latest")
  ) {
    const scope = params.get("mailbox");
    const mailbox = scope === unified ? null : addressOf(scope);
    if (path === "/threads") return listThreads(db, mailbox, params);
    const filter = mailbox ? "WHERE mailbox=?1" : "";
    const latest = db.prepare(
      `SELECT json_array(
        (SELECT coalesce(max(seq),0) FROM messages ${filter}),
        (SELECT coalesce(max(r.seq),0) FROM reply_receipts r ${mailbox ? "JOIN messages m ON m.id=r.message WHERE m.mailbox=?1" : ""}),
        (SELECT revision FROM outbox ${filter} ORDER BY updated DESC,seq DESC LIMIT 1),
        (SELECT revision FROM tasks ${filter} ORDER BY updated DESC,seq DESC LIMIT 1)
      ) latest`,
    );
    return (mailbox ? latest.bind(mailbox) : latest).first();
  }
  const mailbox = addressOf(params.get("mailbox"));
  const id = path.match(/^\/threads\/([a-f0-9]{64}|[a-f0-9-]{36})$/)?.[1];
  if (!id) throw new Problem(404, "Unknown conversation");
  const key = await db
    .prepare(
      "SELECT conversation FROM messages WHERE mailbox=?1 AND id=?2 UNION ALL SELECT conversation FROM outbox WHERE mailbox=?1 AND id=?2",
    )
    .bind(mailbox, id)
    .first<string>("conversation");
  if (!key) throw new Problem(404, "No such message in this mailbox");
  if (request.method === "POST")
    return update(db, actor, mailbox, key, id, await input(request));
  if (request.method !== "GET") throw new Problem(405, "Unsupported operation");
  const state = await flags(db, mailbox, key);
  return {
    ...state,
    ...(await timeline(db, mailbox, key, params, undefined, id)),
  };
}
