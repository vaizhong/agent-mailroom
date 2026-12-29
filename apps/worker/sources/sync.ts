import type { Env } from "../auth";
import { storeMail } from "../receive";
import { receipt } from "./receipts";
import { gmailPage, outlookPage } from "./cloud";
import { accessToken, acquire, failConnection } from "./connection";
import { withImap, imapPage } from "./imap";
import { configured, unseal } from "./vault";
import {
  SyncFailure,
  type Connection,
  type Cursor,
  type Page,
} from "./protocol";

const minute = 60000;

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
      `UPDATE mail_sources SET cursor=?,synced=?,due=?,error=NULL,failures=0,blocked_until=NULL,lease=NULL,lease_until=0
      WHERE mailbox=? AND lease=?`,
    )
    .bind(
      JSON.stringify({ ...page.next, more: page.more }),
      now,
      page.more ? now : (Math.floor(now / minute) + 1) * minute,
      mailbox,
      lease,
    )
    .run();
}

async function pull(env: Env, source: Connection) {
  const { mailbox, provider } = source;
  const secret = await unseal(env, source);
  const cursor: Cursor = JSON.parse(source.cursor);
  if (provider === "qq" || provider === "163") {
    return withImap(provider, mailbox, secret, async (inbox) =>
      consume(env, source, await imapPage(inbox, cursor)),
    );
  }

  const access = await accessToken(env, source, provider, secret);
  const page =
    provider === "gmail"
      ? await gmailPage(access, cursor)
      : await outlookPage(access, cursor);
  await consume(env, source, page);
}

export async function sync(env: Env, source: Connection) {
  try {
    await pull(env, source);
  } catch (error) {
    await failConnection(env.DB, source, error);
  }
}

export async function runSources(env: Env) {
  if (!configured(env)) return;
  const now = Date.now();
  const [, due] = await env.DB.batch<{ mailbox: string }>([
    env.DB.prepare(
      `INSERT INTO source_scheduler(id,last_tick) VALUES(1,?)
        ON CONFLICT(id) DO UPDATE SET last_tick=excluded.last_tick`,
    ).bind(now),
    env.DB.prepare(
      `SELECT mailbox FROM mail_sources
        WHERE paused=0 AND due<=?1 AND lease_until<=?1 AND coalesce(blocked_until,0)<=?1
        ORDER BY due,mailbox LIMIT 4`,
    ).bind(now),
  ]);
  // Share the oldest four between two lanes. Each mailbox processes one
  // bounded page, so a large initial import cannot monopolize the worker.
  const queue = due.results;
  async function runLane() {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const source = await acquire(env.DB, row.mailbox, "scheduled");
      if (source) await sync(env, source);
    }
  }
  await Promise.all([runLane(), runLane()]);
}
