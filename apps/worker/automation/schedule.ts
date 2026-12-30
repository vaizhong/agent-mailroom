import { eligible, record } from "../task-writes";
import { noReview } from "../review-lock";

interface Timer {
  message: string;
  mailbox: string;
  next_owner: string | null;
}

async function expire(db: D1Database, row: Timer, now: number) {
  const { message, mailbox, next_owner } = row;
  const revision = crypto.randomUUID();
  const handingOff = next_owner !== null;
  const changed = `EXISTS(SELECT 1 FROM tasks WHERE message=?3 AND revision=?4)`;
  // Only the winning write can record events or star the thread. A manual
  // reassignment, cancellation or completion consumes the same waiting state.
  const writes = [
    db
      .prepare(
        `UPDATE tasks AS t SET updated=?1,revision=?4${handingOff ? ",owner=?5" : ""}
      WHERE t.message=?3 AND t.mailbox=?2 AND t.completed IS NULL
        AND NOT EXISTS(SELECT 1 FROM manual_google WHERE mailbox=?2)
        AND EXISTS(SELECT 1 FROM automation_runs WHERE message=?3 AND flow='waiting' AND due<=?1)
        ${handingOff ? "AND ?5 IN (" + eligible + ") AND t.owner IS NOT ?5" : ""}
        AND ${noReview("?3", "?1")}`,
      )
      .bind(
        now,
        mailbox,
        message,
        revision,
        ...(handingOff ? [next_owner] : []),
      ),
    ...record(
      db,
      message,
      revision,
      "system",
      handingOff ? "handoff" : "remind",
      "",
    ),
    db
      .prepare(
        `UPDATE automation_runs SET finished=?1,flow=CASE
        WHEN ${changed} THEN '${handingOff ? "handed_off" : "reminded"}'
        WHEN NOT ${noReview("?3", "?1")} THEN 'review'
        ELSE 'unavailable' END
      WHERE mailbox=?2 AND message=?3 AND flow='waiting' AND due<=?1`,
      )
      .bind(now, mailbox, message, revision),
  ];
  if (!handingOff)
    writes.push(
      db
        .prepare(
          `INSERT INTO mail_flags(mailbox,conversation,starred)
      SELECT m.mailbox,m.conversation,1 FROM messages m JOIN tasks t ON t.message=m.id
      WHERE m.id=? AND t.revision=?
      ON CONFLICT(mailbox,conversation) DO UPDATE SET starred=1`,
        )
        .bind(message, revision),
    );
  await db.batch(writes);
}

export async function runTimers(db: D1Database) {
  const now = Date.now();
  const { results } = await db
    .prepare(
      `SELECT message,mailbox,next_owner FROM automation_runs
     WHERE flow='waiting' AND due<=? AND mailbox NOT IN (SELECT mailbox FROM manual_google)
     ORDER BY due,seq LIMIT 20`,
    )
    .bind(now)
    .all<Timer>();
  await Promise.all(results.map((row) => expire(db, row, now)));
}
