import { noReview } from "./review-lock";

export function eligibleFor(mailbox: "?2" | "flagged.mailbox" | "m.mailbox") {
  return `SELECT a.id FROM agents a JOIN agent_grants g ON g.agent=a.id
WHERE a.scope='read' AND a.tasks=1 AND a.revoked IS NULL AND a.expires>?1 AND g.mailbox=${mailbox}`;
}
export const eligible = eligibleFor("?2");

export function record(
  db: D1Database,
  id: string,
  revision: string,
  actor: string,
  action: string,
  note: string,
) {
  // A fresh revision ties both records to the winning mutation in the same D1 batch.
  return [
    db
      .prepare(
        `INSERT INTO task_events(message,actor,action,owner,note,at)
      SELECT message,?,?,owner,?,updated FROM tasks WHERE message=? AND revision=?`,
      )
      .bind(actor, action, note, id, revision),
    db
      .prepare(
        `INSERT INTO audit(actor,action,mailbox,target,at)
      SELECT ?,?,mailbox,message,updated FROM tasks WHERE message=? AND revision=?`,
      )
      .bind(actor, "task." + action, id, revision),
  ];
}

export function enqueue(
  db: D1Database,
  mailbox: string,
  id: string,
  category: string,
  now: number,
  source: "admin" | "classify" | "route" | { run: string },
) {
  const revision = crypto.randomUUID();
  const workflow = typeof source === "object";
  const owner = workflow
    ? "CASE WHEN r.assigned=1 THEN r.first_owner END"
    : source === "route"
      ? `(SELECT agent FROM mailbox_owners WHERE mailbox=?2 AND agent IN (${eligible}))`
      : "NULL";
  return [
    db
      .prepare(
        `INSERT INTO tasks(message,mailbox,category,updated,revision,owner)
      SELECT m.id,m.mailbox,?4,?1,?5,${owner}
      FROM messages m ${workflow ? "JOIN automation_runs r ON r.message=m.id AND r.id=?6" : ""}
      WHERE m.id=?3 AND m.mailbox=?2
      ${source === "admin" ? "" : "AND NOT EXISTS (SELECT 1 FROM manual_google WHERE mailbox=?2)"}
      ${source === "admin" ? "AND " + noReview("?3", "?1") : ""}
      ON CONFLICT(message) DO NOTHING`,
      )
      .bind(
        now,
        mailbox,
        id,
        category,
        revision,
        ...(workflow ? [source.run] : []),
      ),
    ...record(
      db,
      id,
      revision,
      source === "admin" ? "admin" : "system",
      source === "admin" ? "create" : workflow ? "automate" : source,
      "",
    ),
  ];
}
