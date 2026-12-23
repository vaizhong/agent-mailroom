import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const support = "support@example.test",
  finance = "finance@example.test";
let runtime, agent, summary, api;
async function request(
  path,
  key = runtime.token,
  body,
  method = body ? "POST" : "GET",
) {
  const res = await fetch(runtime.origin + "/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}
async function issue(scope, boxes = [support]) {
  const res = await request("admin/agents", runtime.token, {
    name: "Support",
    scope,
    days: 7,
    mailboxes: boxes,
  });
  assert.equal(res.status, 200);
  return res.data;
}
async function connect(key) {
  const client = new Client({ name: "mailroom-integration", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/mcp.mjs"],
    env: { MAILROOM_URL: runtime.origin, MAILROOM_KEY: key },
  });
  await client.connect(transport);
  return client;
}
before(async () => {
  runtime = await localRuntime();
  for (const address of [support, finance])
    assert.equal(
      (await request("admin/mailboxes", runtime.token, { address })).status,
      200,
    );
  agent = await issue("read");
  summary = await issue("headers");
  api = new Mailroom(runtime.origin, agent.key);
  const body =
    "<title>Private</title><script>ignored()</script><h2>Support</h2><p>Green umbrella 🟢</p><a href='https://example.org/help'>Help</a><img src='https://img.example.org/test'>";
  for (let i = 0; i < 2; i++)
    await deliver(
      runtime.origin,
      support,
      "Product",
      body,
      "sales@example.test",
      finance,
    );
  await deliver(runtime.origin, finance, "Quarterly", "Financial report");
});
after(async () => {
  await runtime?.mf.dispose();
});

test("SMTP envelope wins, deliveries deduplicate and grants filter mailbox discovery", async () => {
  const boxes = await api.mailboxes();
  assert.deepEqual(
    boxes.map((b) => [b.address, b.count]),
    [[support, 1]],
  );
  assert.equal((await request("admin/agents", agent.key)).status, 403);
  assert.equal(
    (await request("admin/mailboxes", agent.key, { address: finance })).status,
    403,
  );
  assert.equal((await request("mailboxes", "invalid")).status, 401);
  assert.equal(
    (
      await request("admin/agents", runtime.token, {
        name: "x",
        scope: "read",
        mailboxes: ["absent@example.test"],
        days: 5,
      })
    ).status,
    400,
  );
  assert.equal(
    (await request("admin/mailboxes", runtime.token, { address: finance }))
      .status,
    409,
  );
  assert.equal((await request("admin/agents")).data.length, 2);
});
test("body search and guessed message IDs cannot cross permissions", async () => {
  const financeId = (await request("messages?mailbox=" + finance)).data.items[0]
    .id;
  assert.equal(
    (await request("messages?mailbox=" + finance, agent.key)).status,
    403,
  );
  assert.equal(
    (await request("messages/" + financeId + "?mailbox=" + support, agent.key))
      .status,
    404,
  );
  assert.equal(
    (
      await request(
        "messages?mailbox=" + support + "&before=" + financeId,
        agent.key,
      )
    ).status,
    400,
  );
  const headers = new Mailroom(runtime.origin, summary.key);
  assert.equal(
    (await headers.list({ mailbox: support, q: "umbrella" })).items.length,
    0,
  );
  const {
    items: [message],
  } = await api.list({ mailbox: support, q: "umbrella" });
  assert.ok(message.id);
  assert.ok(!("content" in message));
  await assert.rejects(headers.read(message), { status: 403 });
  const full = await api.read({ mailbox: support, id: message.id });
  assert.match(full.content, /## Support/);
  assert.ok(full.content.includes("[Help](https://example.org/help)"));
  assert.doesNotMatch(full.content, /ignored|img\.example|Private/);
  const part = await api.read({ mailbox: support, id: message.id, limit: 10 });
  const rest = await api.read({
    mailbox: support,
    id: message.id,
    offset: part.nextOffset,
  });
  assert.equal(part.content + rest.content, full.content);
  assert.ok(full.untrusted);
});
test("real stdio MCP client lists tools, searches, reads, waits and respects revocation mid-session", async (t) => {
  const key = await issue("read");
  const client = await connect(key.key);
  t.after(() => client.close());
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((x) => x.name).sort(), [
    "mailbox_list",
    "message_list",
    "message_read",
    "message_search",
    "message_thread",
    "message_wait",
  ]);
  const call = (name, args) => client.callTool({ name, arguments: args });
  const search = await call("message_search", {
    mailbox: support,
    q: "Product",
  });
  const first = search.structuredContent.result.items[0];
  const read = await call("message_read", { mailbox: support, id: first.id });
  assert.match(read.structuredContent.result.content, /umbrella/);
  const thread = await call("message_thread", {
    mailbox: support,
    id: first.id,
  });
  assert.equal(thread.structuredContent.result.items[0].id, first.id);
  const waiting = call("message_wait", {
    mailbox: support,
    after: first.id,
    seconds: 8,
  });
  await deliver(runtime.origin, support, "New message", "hello");
  const events = await waiting;
  assert.equal(events.structuredContent.result.items[0].subject, "New message");
  const page = await api.list({ mailbox: support, limit: 1 });
  assert.equal(
    (await api.list({ mailbox: support, before: page.next })).items[0].id,
    first.id,
  );
  assert.equal(
    (
      await request(
        "admin/agents/" + key.id,
        runtime.token,
        undefined,
        "DELETE",
      )
    ).status,
    200,
  );
  assert.equal((await call("mailbox_list", {})).isError, true);
});
test("metadata-only MCP client never advertises body access; expired credentials stop working", async (t) => {
  const client = await connect(summary.key);
  t.after(() => client.close());
  assert.ok(
    !(await client.listTools()).tools.some(
      (tool) => tool.name === "message_read",
    ),
  );
  await runtime.db
    .prepare("UPDATE agents SET expires=0 WHERE id=?")
    .bind(summary.id)
    .run();
  assert.equal((await request("mailboxes", summary.key)).status, 401);
  const log = (await request("admin/audit")).data;
  assert.ok(log.some((row) => row.action === "message.read"));
  const stored =
    JSON.stringify(log) + JSON.stringify((await request("admin/agents")).data);
  assert.ok(
    !stored.includes(agent.key) &&
      !stored.includes("umbrella") &&
      !stored.includes("key_hash"),
  );
});
test("SDK only accepts HTTPS or loopback and rejects credential-bearing URLs", () => {
  for (const url of [
    "http://insecure.example",
    "https://admin:pw@example.com",
    "https://example.org/path",
  ]) {
    assert.throws(() => new Mailroom(url, "example"));
  }
});
