import { Problem } from "../auth";

// Receipts alone do not prove exclusive provenance. A separate native or
// non-Google copy survives. Ambiguous pre-upgrade copies need explicit consent.
export async function removeGoogle(
  db: D1Database,
  mailbox: string,
  data: Record<string, unknown>,
) {
  if (
    data.confirm !== mailbox ||
    typeof data.legacy !== "number" ||
    !Number.isSafeInteger(data.legacy) ||
    data.legacy < 0
  )
    throw new Problem(400, "Confirm the mailbox and legacy import count");
  const ticket = crypto.randomUUID();
  const start = db
    .prepare(
      `INSERT INTO audit(actor,action,mailbox,target,at)
    SELECT 'admin','source.google.remove',?1,?2,?3
    WHERE (EXISTS(SELECT 1 FROM mail_sources WHERE mailbox=?1 AND provider='gmail')
      OR EXISTS(SELECT 1 FROM source_receipts WHERE mailbox=?1 AND provider='gmail'))
    AND NOT EXISTS(SELECT 1 FROM mail_sources WHERE mailbox=?1 AND lease_until>?3)
    AND NOT EXISTS(SELECT 1 FROM outbox WHERE mailbox=?1 AND state='sending' AND updated>?3-60000)
    AND (SELECT count(*) FROM messages WHERE mailbox=?1 AND google_copy=2)=?4`,
    )
    .bind(mailbox, ticket, Date.now(), data.legacy);
  // The batch is atomic. Only the winning transaction has this audit ticket.
  const guard = `EXISTS(SELECT 1 FROM audit WHERE seq=(SELECT max(seq) FROM audit) AND mailbox=?1 AND target=?2)`;
  const remove = (table: string, where: string) =>
    db
      .prepare(
        "DELETE FROM " + table + " WHERE " + guard + " AND (" + where + ")",
      )
      .bind(mailbox, ticket);
  const messages = "SELECT id FROM messages WHERE mailbox=?1 AND google_copy>0";
  const drafts = `SELECT id FROM outbox WHERE mailbox=?1 AND (parent IN (${messages}) OR reviewed_message IN (${messages}))`;
  const orphan = `mailbox=?1 AND conversation IN (SELECT conversation FROM messages WHERE mailbox=?1 AND google_copy>0)
    AND conversation NOT IN (SELECT conversation FROM messages WHERE mailbox=?1 AND google_copy=0)
    AND conversation NOT IN (SELECT conversation FROM outbox WHERE mailbox=?1)`;
  const [started] = await db.batch([
    start,
    remove(
      "audit",
      `mailbox=?1 AND (target IN (${messages}) OR target IN (${drafts}) OR target IN (SELECT id FROM automation_runs WHERE message IN (${messages})))`,
    ),
    remove(
      "reply_receipts",
      `message IN (${messages}) OR draft IN (${drafts})`,
    ),
    remove(
      "draft_versions",
      `reviewed_message IN (${messages}) OR draft IN (${drafts})`,
    ),
    remove("outbox", `id IN (${drafts})`),
    remove("task_events", `message IN (${messages})`),
    remove("tasks", `message IN (${messages})`),
    remove("automation_runs", `message IN (${messages})`),
    remove("mail_flags", orphan),
    remove("mail_labels", orphan),
    remove("source_receipts", "mailbox=?1 AND provider='gmail'"),
    // Attachments and pending webhooks cascade from messages.
    remove("messages", "mailbox=?1 AND google_copy>0"),
    remove("mailbox_owners", "mailbox=?1"),
    remove("grants", "mailbox=?1"),
    remove("mail_sources", "mailbox=?1 AND provider='gmail'"),
  ]);
  if (!started.meta.changes)
    throw new Problem(409, "Check the mailbox, import count and sync status");
  return { ok: true };
}
