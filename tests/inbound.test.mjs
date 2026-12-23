import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom, verifyWebhook } from "../dist/sdk.mjs";

const mailbox = "support@example.test",
  other = "finance@example.test";
async function fixture(t, opts = {}) {
  const rt = await localRuntime(opts);
  t.after(() => rt.mf.dispose());
  const request = async (path, body, status = 200, key = rt.token) => {
    const res = await fetch(rt.origin + "/v1/admin/" + path, {
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, status, path);
    return res.json();
  };
  for (const address of [mailbox, other])
    await request("mailboxes", { address });
  const config = () => request("inbound?mailbox=" + mailbox);
  const issue = async (attachments = false, box = mailbox) =>
    (
      await request("agents", {
        name: "QA",
        scope: "read",
        days: 1,
        mailboxes: [box],
        attachments,
      })
    ).key;
  return {
    ...rt,
    request,
    config,
    issue,
    admin: new Mailroom(rt.origin, rt.token),
  };
}
async function sendMixed(origin, subject) {
  const from = "reports@example.test";
  const raw = [
    "From: " + from,
    "To: " + mailbox,
    "Subject: " + subject,
    "Message-ID: <" + subject + "@example.test>",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="b"',
    "",
    "--b",
    "Content-Type: text/plain",
    "",
    "body",
    ...[
      ["../hello.txt", "text/plain", "hello 🌱"],
      ["sample.bin", "application/octet-stream", Buffer.from([0, 254, 128])],
      ["large.dat", "application/octet-stream", Buffer.alloc(512 * 1024 + 1)],
    ].flatMap(([name, mime, bytes]) => [
      "--b",
      "Content-Type: " + mime,
      'Content-Disposition: attachment; filename="' + name + '"',
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(bytes)
        .toString("base64")
        .match(/.{1,76}/g)
        .join("\r\n"),
    ]),
    "--b--",
    "",
  ].join("\r\n");
  const res = await fetch(
    origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ from, to: mailbox }),
    { method: "POST", body: raw },
  );
  assert.ok(res.ok, await res.text());
}
test("inbound defaults, attachment limits, isolated scopes and MCP text slices", async (t) => {
  const { request, config, issue, admin, origin } = await fixture(t);
  const readerKey = await issue();
  const reader = new Mailroom(origin, readerKey);
  assert.equal((await config()).attachments, false);
  await request("inbound", { mailbox, attachments: true, notify: true }, 409);
  await request(
    "inbound",
    { mailbox, attachments: true, notify: false },
    403,
    readerKey,
  );
  await request(
    "agents",
    {
      name: "Bad",
      scope: "headers",
      days: 1,
      mailboxes: [mailbox],
      attachments: true,
    },
    400,
  );
  await sendMixed(origin, "Disabled");
  const old = (await admin.list({ mailbox })).items[0].id;
  assert.deepEqual((await admin.read({ mailbox, id: old })).attachments, []);
  await request("inbound", { mailbox, attachments: true, notify: false });
  await sendMixed(origin, "Enabled");
  await sendMixed(origin, "Enabled");
  const items = (await admin.list({ mailbox })).items;
  assert.equal(items.length, 2);
  const id = items[0].id;
  const key = await issue(true),
    api = new Mailroom(origin, key);
  const file = { mailbox, id, part: 1 };
  assert.ok(!("attachments" in (await reader.read({ mailbox, id }))));
  await assert.rejects(reader.attachment(file), { status: 403 });
  const alternate = new Mailroom(origin, await issue(true, other));
  await assert.rejects(alternate.attachment(file), { status: 403 });
  await assert.rejects(alternate.attachment({ ...file, mailbox: other }), {
    status: 404,
  });
  const { attachments } = await api.read({ mailbox, id });
  assert.equal(attachments.length, 3);
  assert.ok(!attachments[0].filename.includes("/"));
  assert.equal(attachments[0].size, 10);
  assert.equal(attachments[2].available, false);
  assert.equal(
    Buffer.from((await api.attachment(file)).content, "base64").toString(),
    "hello 🌱",
  );
  assert.deepEqual(
    [
      ...Buffer.from(
        (await api.attachment({ ...file, part: 2 })).content,
        "base64",
      ),
    ],
    [0, 254, 128],
  );
  await assert.rejects(api.attachment({ ...file, part: 3 }), { status: 413 });
  const dir = await mkdtemp(join(tmpdir(), "mailroom-download-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "sample.bin");
  const download = () =>
    promisify(execFile)(
      process.execPath,
      ["dist/cli.mjs", "download", mailbox, id, "2", output],
      { env: { ...process.env, MAILROOM_URL: origin, MAILROOM_KEY: key } },
    );
  await download();
  assert.deepEqual([...(await readFile(output))], [0, 254, 128]);
  await assert.rejects(download(), /EEXIST/);
  const client = new Client({ name: "files", version: "1.5.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/mcp.mjs"],
      env: { MAILROOM_URL: origin, MAILROOM_KEY: key },
    }),
  );
  t.after(() => client.close());
  const call = (args) =>
    client.callTool({ name: "attachment_read", arguments: args });
  assert.equal(
    (await call({ ...file, offset: 6, limit: 1 })).structuredContent.result
      .content,
    "🌱",
  );
  assert.equal((await call({ ...file, part: 2 })).isError, true);
  assert.ok(
    (await request("audit")).some((a) => a.action === "attachment.read"),
  );
});
async function waitFor(config, match) {
  for (let i = 0; i < 50; i++) {
    const { deliveries } = await config();
    if (match(deliveries[0])) return deliveries[0];
    await delay(50);
  }
  assert.fail("Timed out waiting for delivery");
}
test("signed minimal webhook, duplicate suppression, retry lease and cancellation", async (t) => {
  const seen = [];
  const secret = randomBytes(32).toString("hex");
  let status = 503;
  const { request, config, origin, db } = await fixture(t, {
    webhookUrl: "https://notify.example.test/path",
    webhookSecret: secret,
    outboundService: async (req) => {
      seen.push({ body: await req.text(), headers: req.headers, url: req.url });
      return new Response("result", { status });
    },
  });
  const tick = async () => {
    const r = await fetch(origin + "/cdn-cgi/handler/scheduled");
    assert.ok(r.ok, await r.text());
  };
  const { destination } = await config();
  await request(
    "inbound",
    { mailbox, attachments: false, notify: true, destination: "stale" },
    409,
  );
  await request("inbound", {
    mailbox,
    attachments: false,
    notify: true,
    destination,
  });
  await deliver(origin, other, "Not subscribed", "private");
  await deliver(origin, mailbox, "Invoice", "private");
  await waitFor(config, (d) => d?.status === 503);
  await deliver(origin, mailbox, "Invoice", "private");
  assert.equal(seen.length, 1);
  const { body, headers, url } = seen[0];
  assert.equal(url, "https://notify.example.test/path");
  const event = JSON.parse(body);
  assert.deepEqual(Object.keys(event).sort(), [
    "id",
    "mailbox",
    "received",
    "type",
  ]);
  assert.equal(event.mailbox, mailbox);
  assert.equal(headers.get("Idempotency-Key"), event.id);
  assert.equal(
    headers.get("X-Mailroom-Signature"),
    "sha256=" +
      createHmac("sha256", secret)
        .update(headers.get("X-Mailroom-Timestamp") + "." + body)
        .digest("hex"),
  );
  assert.deepEqual(await verifyWebhook(body, headers, secret), event);
  assert.equal(await verifyWebhook(body + " ", headers, secret), null);
  const stale = new Headers(headers);
  const stamp = String(Math.floor(Date.now() / 1000) - 600);
  stale.set("X-Mailroom-Timestamp", stamp);
  stale.set(
    "X-Mailroom-Signature",
    "sha256=" +
      createHmac("sha256", secret)
        .update(stamp + "." + body)
        .digest("hex"),
  );
  assert.equal(await verifyWebhook(body, stale, secret), null);
  status = 200;
  await db.prepare("UPDATE deliveries SET due=0 WHERE state='pending'").run();
  await Promise.all([tick(), tick()]);
  await waitFor(config, (d) => d?.state === "delivered");
  assert.equal(seen.length, 2);
  assert.equal(seen[1].body, body);
  status = 429;
  await deliver(origin, mailbox, "Next", "private");
  await waitFor(config, (d) => d?.status === 429);
  await request("inbound", { mailbox, attachments: false, notify: false });
  assert.equal((await config()).deliveries[0].state, "cancelled");
  await tick();
  await deliver(origin, mailbox, "Disabled", "private");
  assert.equal(seen.length, 3);
});
