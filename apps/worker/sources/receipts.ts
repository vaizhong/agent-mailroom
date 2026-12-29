import type { Connection } from "./protocol";

export type ImportRef = Pick<Connection, "provider" | "lease"> & {
  remote: string;
};

// A receipt is committed in the same batch as its message, attachments and tasks.
// An expired worker cannot acknowledge a message for a replacement connection.
export function receipt(
  db: D1Database,
  mailbox: string,
  source: ImportRef,
  result: { id: string } | { skipped: "size" | "text" },
) {
  return db
    .prepare(
      `INSERT INTO source_receipts(mailbox,provider,remote,message,skipped)
    SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(
      SELECT 1 FROM mail_sources WHERE mailbox=?1 AND lease=?6 AND paused=0)
    ON CONFLICT(mailbox,provider,remote) DO NOTHING`,
    )
    .bind(
      mailbox,
      source.provider,
      source.remote,
      "id" in result ? result.id : null,
      "skipped" in result ? result.skipped : null,
      source.lease,
    );
}
