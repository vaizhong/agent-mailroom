import type { Env } from "../auth";
import { storeMail } from "../receive";
import { receipt } from "./receipts";
import { gmailPage, outlookPage } from "./cloud";
import { exchange } from "./oauth";
import { withImap, imapPage } from "./imap";
import { configured, seal, unseal } from "./vault";
import {
  SyncFailure,
  type Connection,
  type Cursor,
  type Page,
} from "./protocol";

const minute = 60000;

// Scheduled and user-initiated pulls share one renewable-by-expiry lease.
// An interrupted run leaves its cursor unchanged and its receipts reusable.
export function acquire(db: D1Database, mailbox: string) {
  const now = Date.now();
  return db
    .prepare(
      `UPDATE mail_sources SET lease=?1,lease_until=?2 WHERE mailbox=?3
    AND paused=0 AND lease_until<=?4 RETURNING mailbox,provider,secret,cursor,lease`,
    )
    .bind(crypto.randomUUID(), now + 2 * minute, mailbox, now)
    .first<Connection>();
}

async function consume(env: Env, source: Connection, page: Page) {
  const { mailbox, provider, lease } = source;
  const db = env.DB;
  const known = new Set<string>();
  if (page.items.length) {
    const receipts = await db
      .prepare(
        `SELECT remote FROM source_receipts WHERE mailbox=? AND provider=?
       AND remote IN (SELECT value FROM json_each(?))`,
      )
      .bind(mailbox, provider, JSON.stringify(page.items.map((i) => i.remote)))
      .all<{ remote: string }>();
    for (const row of receipts.results) known.add(row.remote);
  }
  for (const item of page.items) {
    if (known.has(item.remote)) continue;
    const message = await item.load();
    if (message === "gone") continue;
    const ref = { provider, lease, remote: item.remote };
    if (message === "size") {
      await receipt(db, mailbox, ref, { skipped: "size" }).run();
      continue;
    }
    if (!Number.isSafeInteger(message.received) || !message.raw.length)
      throw new SyncFailure("protocol");
    await storeMail(env, mailbox, message.raw, "", message.received, ref);
  }
  const now = Date.now();
  await db
    .prepare(
      `UPDATE mail_sources SET cursor=?,synced=?,due=?,error=NULL,lease=NULL,lease_until=0
      WHERE mailbox=? AND lease=?`,
    )
    .bind(
      JSON.stringify({ ...page.next, more: page.more }),
      now,
      page.more ? now : now + 4 * minute,
      mailbox,
      lease,
    )
    .run();
}

async function pull(env: Env, source: Connection) {
  const { mailbox, provider, lease } = source;
  const secret = await unseal(env, source);
  const cursor: Cursor = JSON.parse(source.cursor);
  if (provider === "qq" || provider === "163") {
    return withImap(provider, mailbox, secret, async (inbox) =>
      consume(env, source, await imapPage(inbox, cursor)),
    );
  }

  const token = await exchange(env, provider, { refresh: secret });
  if (token.refresh !== secret) {
    // Some authorities rotate the refresh token even if reading the next page fails.
    const result = await env.DB.prepare(
      "UPDATE mail_sources SET secret=? WHERE mailbox=? AND lease=?",
    )
      .bind(await seal(env, source, token.refresh), mailbox, lease)
      .run();
    if (!result.meta.changes) return;
  }
  const page =
    provider === "gmail"
      ? await gmailPage(token.access, cursor)
      : await outlookPage(token.access, cursor);
  await consume(env, source, page);
}

export async function sync(env: Env, source: Connection) {
  try {
    await pull(env, source);
  } catch (error) {
    const reason =
      error instanceof SyncFailure
        ? error.reason
        : error instanceof Error && error.message.startsWith("D1_")
          ? "storage"
          : "unavailable";
    const delay =
      error instanceof SyncFailure && reason === "throttled"
        ? (error.retryAfterMs ?? 15 * minute)
        : 4 * minute;
    await env.DB.prepare(
      `UPDATE mail_sources SET error=?,due=?,paused=?,lease=NULL,lease_until=0
         WHERE mailbox=? AND lease=?`,
    )
      .bind(
        reason,
        Date.now() + delay,
        Number(reason === "credentials"),
        source.mailbox,
        source.lease,
      )
      .run();
  }
}

export async function runSources(env: Env) {
  if (!configured(env)) return;
  // Oldest due first. Leave room for the existing timers and webhook worker.
  const { results } = await env.DB.prepare(
    `SELECT mailbox FROM mail_sources
    WHERE paused=0 AND due<=?1 AND lease_until<=?1 ORDER BY due,mailbox LIMIT 2`,
  )
    .bind(Date.now())
    .all<{ mailbox: string }>();
  for (const { mailbox } of results) {
    const source = await acquire(env.DB, mailbox);
    if (source) await sync(env, source);
  }
}
