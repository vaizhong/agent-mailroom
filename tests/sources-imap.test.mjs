import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { resolve } from "node:path";
import { unlink } from "node:fs/promises";
import { fixture } from "./helpers/sources.mjs";

const scriptPath = resolve("dist", "imap-fixture-" + process.pid + ".mjs");
before(() =>
  build({
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    mainFields: ["module", "main"],
    entryPoints: ["apps/worker/index.ts"],
    outfile: scriptPath,
    alias: { "cloudflare:sockets": "./tests/helpers/imap-server.mjs" },
  }),
);
after(() => unlink(scriptPath));
const auth = (provider, days = 7) => ({
  code: "test-app-code",
  provider,
  days,
});

test("QQ and NetEase synchronize read-only over TLS with exact byte lengths, limits and per-inbox UID state", async (t) => {
  const { run, settle, db, api, grant } = await fixture(t, { scriptPath });
  const boxes = ["sample@qq.com", "sample@163.com"];
  await run("connect", "bad@example.test", auth("qq"), 400);
  await run("connect", boxes[0], { ...auth("qq"), code: "invalid-code" }, 424);
  await run(
    "connect",
    boxes[1],
    { ...auth("163"), code: "bad\r\ncommand" },
    400,
  );
  assert.deepEqual(await api.mailboxes(), []);
  for (const [index, mailbox] of boxes.entries()) {
    const provider = index ? "163" : "qq";
    await run("connect", mailbox, auth(provider));
    const first = await settle(mailbox);
    assert.equal(first.error, null);
    assert.equal(first.imported, 4);
    assert.equal(first.more, true);
    assert.equal(first.skipped, 1);
    const agent = await grant(mailbox);
    await run("owner", mailbox, { agent: agent.id });
    await run("sync", mailbox);
    const second = await settle(mailbox);
    assert.equal(second.error, null);
    assert.equal(second.imported, 6);
    assert.equal(second.more, false);
    const tasks = (await api.tasks({ mailbox })).items;
    assert.equal(tasks.length, 2);
    assert.ok(tasks.every((task) => task.owner === agent.id));
    const { items } = await api.list({ mailbox });
    const row = await db
      .prepare("SELECT plain FROM messages WHERE id=?")
      .bind(items[0].id)
      .first();
    assert.match(row.plain, /中文邮件[\s\S]*OK this is data[\s\S]*Final line/);
    await run("sync", mailbox);
    assert.equal((await settle(mailbox)).imported, 6);
    const record = await db
      .prepare("SELECT cursor,secret FROM mail_sources WHERE mailbox=?")
      .bind(mailbox)
      .first();
    assert.deepEqual(JSON.parse(record.cursor).imap, { validity: 70, next: 8 });
    assert.doesNotMatch(record.secret, /test-app-code/);
    await db
      .prepare(
        "UPDATE mail_sources SET cursor=json_set(cursor,'$.imap.validity',69) WHERE mailbox=?",
      )
      .bind(mailbox)
      .run();
    await run("sync", mailbox);
    assert.equal((await settle(mailbox)).imported, 6);
    assert.equal((await api.tasks({ mailbox })).items.length, 2);
  }
  assert.equal(
    (await api.request("threads", { mailbox: "*" })).items.length,
    12,
  );
  await db
    .prepare(
      "UPDATE mail_sources SET secret=(SELECT secret FROM mail_sources WHERE mailbox=?) WHERE mailbox=?",
    )
    .bind(...boxes)
    .run();
  await run("sync", boxes[1]);
  assert.equal((await settle(boxes[1])).error, "config");
  const later = "defer@qq.com";
  await run("connect", later, { ...auth("qq"), defer: true });
  const paused = await settle(later);
  assert.ok(paused.paused);
  assert.equal(paused.imported, 0);
  assert.equal(paused.synced, null);
  assert.equal((await run("check", later)).ok, true);
  assert.deepEqual(await settle(later), paused);
  await run("sync", later, {}, 409);
  const owner = await grant(later);
  await run("owner", later, { agent: owner.id });
  await run("resume", later);
  assert.equal((await settle(later)).imported, 4);
  const batch = await api.tasks({ mailbox: later });
  assert.equal(batch.items.length, 4);
  assert.ok(batch.items.every((row) => row.owner === owner.id));
  await run("connect", "fresh@qq.com", auth("qq", 0));
  assert.equal((await settle("fresh@qq.com")).imported, 0);
  assert.doesNotMatch(
    JSON.stringify(await api.request("admin/sources")),
    /test-app-code|secret/,
  );
});

test("a truncated IMAP literal leaves the cursor intact, including during a concurrent pull", async (t) => {
  const { run, settle, db } = await fixture(t, { scriptPath });
  const mailbox = "broken@163.com";
  await run("connect", mailbox, auth("163"));
  const result = await settle(mailbox);
  assert.equal(result.error, "unavailable");
  assert.equal(result.imported, 0);
  const source = await db
    .prepare("SELECT cursor,lease FROM mail_sources")
    .first();
  assert.equal(source.lease, null);
  assert.equal(JSON.parse(source.cursor).imap.next, 1);
  await db
    .prepare("UPDATE mail_sources SET lease='test-only',lease_until=?")
    .bind(Date.now() + 30000)
    .run();
  for (const action of ["disconnect", "pause", "sync", "check"])
    await run(action, mailbox, {}, 409);
});

test("a cached IMAP window does not skip arrivals while the backlog drains", async (t) => {
  const { run, settle, db } = await fixture(t, { scriptPath });
  const box = "growing@qq.com";
  await run("connect", box, auth("qq"));
  assert.equal((await settle(box)).imported, 4);
  const state = async () =>
    JSON.parse(
      await db.prepare("SELECT cursor FROM mail_sources").first("cursor"),
    ).imap;
  assert.deepEqual(await state(), { validity: 70, next: 8, pending: [6, 7] });
  await run("sync", box);
  const backlog = await settle(box);
  assert.equal(backlog.imported, 6);
  assert.equal(backlog.more, true);
  assert.deepEqual(await state(), { validity: 70, next: 8 });
  await run("sync", box);
  const done = await settle(box);
  assert.equal(done.imported, 7);
  assert.equal(done.more, false);
  assert.deepEqual(await state(), { validity: 70, next: 9 });
});
