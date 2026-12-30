import { Problem, type Env } from "../auth";
import type { OAuthProvider } from "../../../packages/core/sources";
import { exchange } from "./oauth";
import { seal } from "./vault";
import { SyncFailure, type Connection } from "./protocol";

const minute = 60_000;
type Operation = "sync" | "scheduled" | "check";

// Checks and imports share a lease because either can rotate a refresh token.
// Recheck the deadline at acquisition: another worker may have just finished.
export async function acquire(
  db: D1Database,
  mailbox: string,
  operation: Operation,
) {
  const now = Date.now();
  const source = await db
    .prepare(
      `UPDATE mail_sources SET lease=?1, lease_until=?2,
      attempted=CASE WHEN ?5='check' THEN attempted ELSE ?4 END
      WHERE mailbox=?3 AND lease_until<=?4 AND coalesce(blocked_until,0)<=?4
      AND (paused=0 OR ?5='check') AND (?5!='scheduled' OR due<=?4)
      RETURNING mailbox,provider,secret,cursor,lease,paused,failures`,
    )
    .bind(crypto.randomUUID(), now + 2 * minute, mailbox, now, operation)
    .first<Connection>();
  if (!source && operation !== "scheduled") {
    const blocked = await db
      .prepare("SELECT 1 FROM mail_sources WHERE mailbox=? AND blocked_until>?")
      .bind(mailbox, now)
      .first();
    if (blocked) throw new Problem(429, "Wait for the provider retry window");
    throw new Problem(409, "Source unavailable or busy");
  }
  return source;
}

export async function accessToken(
  env: Env,
  source: Connection,
  provider: OAuthProvider,
  secret: string,
) {
  const token = await exchange(env, provider, { refresh: secret });
  if (token.refresh !== secret) {
    const result = await env.DB.prepare(
      "UPDATE mail_sources SET secret=? WHERE mailbox=? AND lease=?",
    )
      .bind(
        await seal(env, source, token.refresh),
        source.mailbox,
        source.lease,
      )
      .run();
    if (!result.meta.changes) throw new SyncFailure("storage");
  }
  return token.access;
}

export function release(db: D1Database, source: Connection) {
  return db
    .prepare(
      "UPDATE mail_sources SET lease=NULL,lease_until=0 WHERE mailbox=? AND lease=?",
    )
    .bind(source.mailbox, source.lease)
    .run();
}

export async function failConnection(
  db: D1Database,
  source: Connection,
  error: unknown,
  check = false,
) {
  const reason =
    error instanceof SyncFailure
      ? error.reason
      : error instanceof SyntaxError
        ? "protocol"
        : error instanceof Error && error.message.startsWith("D1_")
          ? "storage"
          : "unavailable";
  const requested =
    error instanceof SyncFailure ? error.retryAfterMs : undefined;
  const restricted = requested !== undefined || reason === "throttled";
  // An interactive read test must not reset a paused or backlogged import.
  if (check && !restricted && (source.paused || reason !== "credentials")) {
    if (reason === "credentials" && source.provider === "gmail")
      await db
        .prepare(
          "UPDATE mail_sources SET lease=NULL,lease_until=0,google_internal=0 WHERE mailbox=? AND lease=?",
        )
        .bind(source.mailbox, source.lease)
        .run();
    else await release(db, source);
    return reason;
  }
  const backoff = Math.min(30, 2 ** Math.min(source.failures, 5)) * minute;
  const delay =
    requested ??
    (reason === "throttled" ? Math.max(backoff, 15 * minute) : backoff);
  const due = Date.now() + delay;
  await db
    .prepare(
      `UPDATE mail_sources SET error=?1,due=?2,blocked_until=?3,failures=failures+1,
        google_internal=CASE WHEN ?1='credentials' THEN 0 ELSE google_internal END,
        paused=CASE WHEN ?1='credentials' THEN 1 ELSE paused END,lease=NULL,lease_until=0
        WHERE mailbox=?4 AND lease=?5`,
    )
    .bind(reason, due, restricted ? due : null, source.mailbox, source.lease)
    .run();
  return reason;
}
