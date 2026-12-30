import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const mailbox = "support@example.test",
  other = "finance@example.test";
const compose = {
  mailbox,
  subject: "Meeting",
  to: "client@example.test",
  text: "See you Friday.",
};
let rt, replyToId;
const calls = [];
let status = 200;
async function mock(req) {
  calls.push({
    url: req.url,
    key: req.headers.get("Idempotency-Key"),
    payload: await req.json(),
  });
  return Response.json({ id: "accepted-id" }, { status });
}
async function request(
  path,
  data,
  key = rt.token,
  server = rt,
  method = data ? "POST" : "GET",
) {
  const r = await fetch(server.origin + "/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  return { status: r.status, data: await r.json() };
}
async function setup(server) {
  for (const address of [mailbox, other])
    assert.equal(
      (await request("admin/mailboxes", { address }, server.token, server))
        .status,
      200,
    );
}
async function issue(outbound, server = rt, box = mailbox) {
  const r = await request(
    "admin/agents",
    { name: "agent", mailboxes: [box], days: 7, scope: "read", outbound },
    server.token,
    server,
  );
  assert.equal(r.status, 200);
  return { ...r.data, api: new Mailroom(server.origin, r.data.key) };
}
async function inbound(subject, headers) {
  const raw = [
    "From: hello@example.test",
    "To: " + other,
    "Subject: " + subject,
    ...headers,
    "",
    "Hello",
  ].join("\r\n");
  const res = await fetch(
    rt.origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ to: mailbox, from: "bounce@example.test" }),
    { method: "POST", body: raw },
  );
  assert.ok(res.ok, await res.text());
  return (await new Mailroom(rt.origin, rt.token).list({ mailbox, q: subject }))
    .items[0].id;
}
function decide(
  draft,
  action = "approve",
  extra = {
    mode: draft.mode,
    ...(draft.confirmRecipient ? { confirmedTo: draft.to } : {}),
  },
  server = rt,
) {
  return request(
    "admin/outbox/" + draft.id + "/" + action,
    { revision: draft.revision, ...extra },
    server.token,
    server,
  );
}
before(async () => {
  rt = await localRuntime({ mockSender: mailbox, outboundService: mock });
  await setup(rt);
  replyToId = await inbound("Project", [
    "Reply-To: Team <Desk@example.test>",
    "Message-ID: <project@example.test>",
    "References: <root@example.test>",
  ]);
});
after(async () => await rt.mf.dispose());

test("default keys stay read-only, drafts scoped to mailbox and author", async () => {
  const legacy = await issue();
  assert.equal((await legacy.api.me()).outbound, "none");
  await assert.rejects(legacy.api.outbox(), { status: 403 });
  assert.equal(
    (
      await request("admin/agents", {
        scope: "headers",
        outbound: "reply",
        days: 1,
        name: "bad",
        mailboxes: [mailbox],
      })
    ).status,
    400,
  );
  const { api, key } = await issue("compose");
  const reply = await issue("reply");
  const input = { ...compose, requestId: "one" };
  await assert.rejects(reply.api.compose(input), { status: 403 });
  await assert.rejects(api.compose({ ...input, mailbox: other }), {
    status: 403,
  });
  const different = await issue("reply", rt, other);
  await assert.rejects(
    different.api.reply({
      mailbox: other,
      text: "oops",
      replyToId,
      requestId: "other",
    }),
    { status: 404 },
  );
  for (const invalid of [
    { subject: "X\r\nBcc: b@example.test" },
    { to: "a@example.test,b@example.test" },
    { from: other },
    { html: "<p>hi</p>" },
  ])
    await assert.rejects(api.compose({ ...input, ...invalid }), {
      status: 400,
    });
  const draft = await api.compose(input);
  assert.equal(draft.state, "pending");
  assert.equal((await api.compose(input)).id, draft.id);
  await assert.rejects(api.compose({ ...input, text: "edited" }), {
    status: 409,
  });
  await assert.rejects(reply.api.draft(draft.id), { status: 404 });
  assert.equal((await reply.api.outbox()).pending, 0);
  assert.equal((await api.outbox({ view: "pending" })).items.length, 1);
  const path = "outbox/" + draft.id + "/approve";
  for (const target of [path, "admin/" + path])
    assert.equal(
      (await request(target, { revision: draft.revision, mode: "resend" }, key))
        .status,
      403,
    );
  assert.equal(
    (await decide(draft, "approve", { mode: "resend", to: other })).status,
    400,
  );
  assert.equal((await decide(draft, "approve", { mode: "demo" })).status, 409);
  assert.equal((await api.cancel(draft.id, draft.revision)).state, "cancelled");
  assert.equal((await decide(draft)).status, 409);
  assert.equal(calls.length, 0);
});

test("reply locks target and thread, concurrent approvals claim the snapshot once", async () => {
  const { api } = await issue("reply");
  assert.equal((await api.read({ mailbox, id: replyToId })).canReply, true);
  const input = { mailbox, text: "Reviewed.", requestId: "two", replyToId };
  await assert.rejects(api.reply({ ...input, to: other }), { status: 400 });
  for (const [subject, headers] of [
    ["Missing", ["Message-ID: <legacy@example.test>"]],
    [
      "Ambiguous",
      [
        "Reply-To: a@example.test,b@example.test",
        "Message-ID: <multi@example.test>",
      ],
    ],
  ]) {
    const id = await inbound(subject, headers);
    if (subject === "Missing")
      await rt.db
        .prepare(
          "UPDATE messages SET internet_id=NULL,reply_address=NULL,thread_refs=NULL WHERE id=?",
        )
        .bind(id)
        .run();
    assert.equal((await api.read({ mailbox, id })).canReply, false);
    await assert.rejects(api.reply({ ...input, replyToId: id }), {
      status: 422,
    });
  }
  const draft = await api.reply(input);
  assert.equal(draft.originalSender, "hello@example.test");
  assert.equal(draft.to, "Desk@example.test");
  assert.equal(draft.confirmRecipient, true);
  assert.equal(
    (await decide(draft, "approve", { mode: draft.mode })).status,
    409,
  );
  assert.equal(
    (
      await decide(draft, "approve", {
        mode: draft.mode,
        confirmedTo: "hello@example.test",
      })
    ).status,
    409,
  );
  const results = await Promise.all([decide(draft), decide(draft)]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    url: "https://api.resend.com/emails",
    key: "mailroom/" + draft.id,
    payload: {
      from: mailbox,
      to: [draft.to],
      subject: "Re: Project",
      text: input.text,
      headers: {
        "In-Reply-To": "<project@example.test>",
        References: "<root@example.test> <project@example.test>",
      },
    },
  });
  assert.equal((await api.draft(draft.id)).state, "sent");
  assert.equal((await api.outbox({ view: "history" })).items[0].id, draft.id);
  const audit = (await request("admin/audit")).data.filter(
    (e) => e.target === draft.id,
  );
  assert.deepEqual(
    audit.map((e) => e.action),
    ["outbox.sent", "outbox.approve", "outbox.reply"],
  );
});

test("reject, revoke, expiry and sender allowlist prevent transmission", async () => {
  const initial = calls.length;
  const { api } = await issue("compose");
  const draft = await api.compose({ ...compose, requestId: "reject" });
  assert.equal((await decide(draft, "reject", { reason: " " })).status, 400);
  assert.equal(
    (await decide(draft, "reject", { reason: "Revise date" })).data.state,
    "rejected",
  );
  assert.equal((await api.draft(draft.id)).reason, "Revise date");
  assert.equal((await decide(draft)).status, 409);
  for (const reason of ["revoke", "expiry", "grant"]) {
    const agent = await issue("compose");
    const d = await agent.api.compose({ ...compose, requestId: reason });
    if (reason === "revoke")
      await request("admin/agents/" + agent.id, null, rt.token, rt, "DELETE");
    if (reason === "expiry")
      await rt.db
        .prepare("UPDATE agents SET expires=0 WHERE id=?")
        .bind(agent.id)
        .run();
    if (reason === "grant")
      await rt.db
        .prepare("DELETE FROM grants WHERE agent=?")
        .bind(agent.id)
        .run();
    assert.equal((await decide(d)).status, 409);
    assert.equal(
      (await request("admin/outbox/" + d.id)).data.state,
      "inactive",
    );
  }
  const blocked = await issue("compose", rt, other);
  const d = await blocked.api.compose({
    ...compose,
    mailbox: other,
    requestId: "blocked",
  });
  assert.equal(d.mode, "disabled");
  assert.equal((await decide(d)).status, 409);
  assert.equal(calls.length, initial);
});

test("only a new human decision can retry, within 23 hours with the same provider key", async () => {
  for (const code of [503, 429]) {
    const { api } = await issue("compose");
    const d = await api.compose({ ...compose, requestId: "retry" });
    status = code;
    const failed = (await decide(d)).data;
    status = 200;
    assert.equal(failed.state, code === 503 ? "unknown" : "failed");
    assert.equal((await decide(failed)).status, 409);
    const sent = (await decide(failed, "retry")).data;
    assert.equal(sent.providerId, "accepted-id");
    assert.deepEqual(calls.at(-1), calls.at(-2));
    assert.equal((await decide(failed, "retry")).status, 409);
  }
  const { api } = await issue("compose");
  const d = await api.compose({ ...compose, requestId: "lost" });
  await rt.db
    .prepare(
      "UPDATE outbox SET state='sending',updated=0,approved=1 WHERE id=?",
    )
    .bind(d.id)
    .run();
  const stale = await api.draft(d.id);
  assert.equal(stale.state, "unknown");
  assert.equal(stale.retryable, false);
  assert.equal((await decide(stale, "retry")).status, 409);
});
test("demo approvals cannot contact a provider", async (t) => {
  const demo = await localRuntime({
    demo: true,
    mockSender: mailbox,
    outboundService: mock,
  });
  t.after(() => demo.mf.dispose());
  const initial = calls.length;
  await setup(demo);
  const { api } = await issue("compose", demo);
  const d = await api.compose({ ...compose, requestId: "preview" });
  assert.equal(
    (await decide(d, "approve", { mode: "demo" }, demo)).data.state,
    "simulated",
  );
  assert.equal(calls.length, initial);
});
test("stdio MCP advertises only granted author tools, no decisions", async () => {
  for (const permission of ["reply", "compose"]) {
    const { key } = await issue(permission);
    const client = new Client({ name: "review", version: "2.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["dist/mcp.mjs"],
        env: { MAILROOM_URL: rt.origin, MAILROOM_KEY: key },
      }),
    );
    try {
      const names = (await client.listTools()).tools.map((x) => x.name);
      assert.equal(names.includes("message_compose"), permission === "compose");
      assert.ok(!names.some((n) => /approve|send|reject|retry/.test(n)));
      const args =
        permission === "compose"
          ? compose
          : { mailbox, replyToId, text: "Thank you" };
      const result = await client.callTool({
        name: "message_" + permission,
        arguments: { ...args, requestId: "mcp" },
      });
      const { state, id, revision } = result.structuredContent.result;
      assert.equal(state, "pending");
      assert.equal(
        (
          await client.callTool({
            name: "outbox_cancel",
            arguments: { id, revision },
          })
        ).structuredContent.result.state,
        "cancelled",
      );
    } finally {
      await client.close();
    }
  }
});

test("CLI can file, inspect and withdraw a pending message", async (t) => {
  const { key } = await issue("compose");
  const dir = await mkdtemp(join(tmpdir(), "mailroom-cli-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "draft.json");
  await writeFile(path, JSON.stringify({ ...compose, requestId: "cli" }));
  async function cli(...args) {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["dist/cli.mjs", ...args],
      { env: { ...process.env, MAILROOM_URL: rt.origin, MAILROOM_KEY: key } },
    );
    return JSON.parse(stdout);
  }
  const draft = await cli("compose", path);
  assert.equal((await cli("outbox")).pending, 1);
  assert.equal((await cli("draft", draft.id)).text, compose.text);
  assert.equal(
    (await cli("cancel", draft.id, draft.revision)).state,
    "cancelled",
  );
});
test("agent pagination and pending counts stay scoped across pages", async () => {
  const { api } = await issue("compose");
  for (let i = 0; i < 26; i++)
    await api.compose({ ...compose, requestId: "page-" + i });
  const first = await api.outbox({ view: "pending" });
  assert.equal(first.pending, 26);
  assert.equal(first.items.length, 25);
  const last = await api.outbox({ view: "pending", before: first.next });
  assert.equal(last.items.length, 1);
  assert.ok(last.items[0].seq < first.next);
  assert.equal(last.next, null);
});
