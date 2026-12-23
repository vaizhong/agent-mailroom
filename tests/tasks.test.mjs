import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const mailbox = "support@example.test",
  other = "other@example.test";
let rt, admin, a, b, legacy, first, settings;
const path = "tasks/rules?mailbox=" + mailbox;
async function post(path, body, expected = 200, key = rt.token) {
  const res = await fetch(rt.origin + "/v1/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  assert.equal(res.status, expected, JSON.stringify(data));
  return data;
}
async function issue(name, tasks) {
  const grant = await post("admin/agents", {
    name,
    days: 1,
    scope: "read",
    tasks,
    outbound: "reply",
    mailboxes: [mailbox],
  });
  return { ...grant, api: new Mailroom(rt.origin, grant.key) };
}
async function mail(subject) {
  await deliver(
    rt.origin,
    mailbox,
    subject,
    "<p>Hello</p>",
    "alex@example.test",
    other,
  );
  return (await admin.list({ mailbox, q: subject })).items[0].id;
}
const taskPath = (id) => "tasks/" + id + "?mailbox=" + mailbox;
before(async () => {
  rt = await localRuntime({ demo: true });
  admin = new Mailroom(rt.origin, rt.token);
  for (const address of [mailbox, other])
    await post("admin/mailboxes", { address });
  legacy = await issue("Old");
  a = await issue("Alex", true);
  b = await issue("Bo", true);
  first = await mail("Historical");
  settings = await admin.request(path);
});
after(() => rt.mf.dispose());

test("opt-in grants, historical mail, scoped settings and first match", async () => {
  assert.equal(settings.enabled, false);
  assert.equal((await legacy.api.me()).tasks, false);
  await assert.rejects(legacy.api.tasks({ mailbox }), { status: 403 });
  await assert.rejects(a.api.tasks({ mailbox: other }), { status: 403 });
  await assert.rejects(a.api.request(path), { status: 403 });
  await post(
    "admin/agents",
    {
      name: "Header",
      scope: "headers",
      tasks: true,
      days: 1,
      mailboxes: [mailbox],
    },
    400,
  );
  await post(
    path,
    { ...settings, rules: [{ field: "body", contains: "Hi", category: "x" }] },
    400,
  );
  const config = {
    ...settings,
    enabled: true,
    rules: [
      { field: "subject", contains: "invoice", category: "账单" },
      { field: "sender", contains: "Alex@", category: "客户" },
    ],
  };
  settings = await post(path, config);
  await post(path, config, 409);
  await mail("INVOICE 1");
  await mail("INVOICE 1");
  await mail("Other case");
  assert.deepEqual(
    (await a.api.tasks({ mailbox })).items.map((x) => x.category),
    ["客户", "账单"],
  );
  assert.equal(
    (await a.api.tasks({ mailbox, category: "账单" })).items.length,
    1,
  );
  assert.equal((await admin.tasks({ mailbox: other })).items.length, 0);
  await assert.rejects(a.api.task(mailbox, first), { status: 404 });
  await post(taskPath(first), { action: "create", category: "手工" });
  await post(taskPath(first), { action: "create", category: "手工" }, 409);
});

test("competing agents, handoff, scoped reply, review lock, completion and audit", async () => {
  const { task } = await admin.task(mailbox, first);
  const claim = {
    id: first,
    mailbox,
    revision: task.revision,
    action: "claim",
  };
  const race = await Promise.allSettled([
    a.api.changeTask(claim),
    b.api.changeTask(claim),
  ]);
  assert.deepEqual(race.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(race.find((x) => x.status === "rejected").reason.status, 409);
  const current = race.find((x) => x.status === "fulfilled").value;
  const [winner, next] = current.owner === a.id ? [a, b] : [b, a];
  assert.equal(
    (await winner.api.tasks({ mailbox, view: "mine" })).items[0].id,
    first,
  );
  await assert.rejects(
    next.api.changeTask({
      ...claim,
      revision: current.revision,
      action: "complete",
    }),
    { status: 409 },
  );
  const released = await winner.api.changeTask({
    ...claim,
    revision: current.revision,
    action: "release",
    note: "请跟进",
  });
  await assert.rejects(next.api.changeTask(claim), { status: 409 });
  const taken = await next.api.changeTask({
    ...claim,
    revision: released.revision,
  });
  assert.equal(taken.note, "请跟进");
  const reply = { mailbox, replyToId: first, requestId: "reply", text: "Test" };
  await assert.rejects(winner.api.reply(reply), { status: 409 });
  await assert.rejects(legacy.api.reply(reply), { status: 409 });
  const draft = await next.api.reply(reply);
  assert.equal(draft.state, "pending");
  assert.equal((await admin.task(mailbox, first)).pending, draft.id);
  assert.ok(!("pending" in (await next.api.task(mailbox, first))));
  assert.equal((await next.api.reply(reply)).id, draft.id);
  await assert.rejects(next.api.reply({ ...reply, requestId: "dupe" }), {
    status: 409,
  });
  const finish = {
    ...claim,
    revision: taken.revision,
    action: "complete",
    note: "已处理",
  };
  await assert.rejects(next.api.changeTask(finish), { status: 409 });
  await post(
    taskPath(first),
    { action: "assign", owner: winner.id, revision: taken.revision },
    409,
  );
  assert.equal(
    (
      await post("admin/outbox/" + draft.id + "/approve", {
        revision: draft.revision,
        mode: "demo",
      })
    ).state,
    "simulated",
  );
  assert.equal((await admin.task(mailbox, first)).pending, null);
  const done = await next.api.changeTask(finish);
  assert.equal(done.state, "done");
  assert.equal(
    (await admin.tasks({ mailbox, view: "done" })).items[0].owner,
    next.id,
  );
  const { events } = await admin.task(mailbox, first);
  assert.deepEqual(
    events.map((e) => e.action),
    ["complete", "claim", "release", "claim", "create"],
  );
  assert.equal(
    (await admin.request("admin/audit")).filter(
      (e) => e.target === first && e.action === "task.claim",
    ).length,
    2,
  );
  const reopened = await post(taskPath(first), {
    revision: done.revision,
    action: "reopen",
  });
  assert.equal(reopened.state, "open");
  await post(
    taskPath(first),
    { action: "assign", owner: legacy.id, revision: reopened.revision },
    409,
  );
  await post(
    taskPath(first),
    { action: "assign", owner: a.id, revision: reopened.revision },
    403,
    b.key,
  );
});

test("revoke or expire a worker and reclaim without background jobs", async () => {
  for (const reason of ["revoked", "expires"]) {
    const old = await issue("temporary", true);
    const { task } = await admin.task(mailbox, first);
    const t = await post(taskPath(first), {
      action: "assign",
      revision: task.revision,
      owner: old.id,
    });
    assert.equal(t.owner, old.id);
    const stale = await old.api.reply({
      mailbox,
      replyToId: first,
      requestId: "old",
      text: "draft before revocation",
    });
    if (reason === "revoked") {
      const r = await fetch(rt.origin + "/v1/admin/agents/" + old.id, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + rt.token },
      });
      assert.equal(r.status, 200);
    } else
      await rt.db
        .prepare("UPDATE agents SET expires=1 WHERE id=?")
        .bind(old.id)
        .run();
    await assert.rejects(old.api.task(mailbox, first), { status: 401 });
    await post(
      "admin/outbox/" + stale.id + "/approve",
      { revision: stale.revision, mode: "demo" },
      409,
    );
    const open = (await admin.task(mailbox, first)).task;
    assert.equal(open.owner, null);
    assert.equal(open.state, "open");
    assert.equal(
      (
        await a.api.changeTask({
          action: "claim",
          id: first,
          mailbox,
          revision: open.revision,
        })
      ).owner,
      a.id,
    );
  }
});
test("MCP exposes only scoped task tools and handles a real claim and release", async () => {
  for (const actor of [legacy, b]) {
    const client = new Client({ name: "queue", version: "1" });
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ["dist/mcp.mjs"],
          env: { MAILROOM_URL: rt.origin, MAILROOM_KEY: actor.key },
        }),
      );
      const tools = (await client.listTools()).tools
        .map((t) => t.name)
        .filter((n) => n.startsWith("task_"))
        .sort();
      if (actor === legacy) {
        assert.deepEqual(tools, []);
        continue;
      }
      assert.deepEqual(tools, [
        "task_claim",
        "task_complete",
        "task_get",
        "task_list",
        "task_release",
      ]);
      const call = async (name, args) =>
        (await client.callTool({ name, arguments: args })).structuredContent
          .result;
      const [task] = (await call("task_list", { mailbox, view: "open" })).items;
      const current = await call("task_claim", {
        mailbox,
        id: task.id,
        revision: task.revision,
      });
      assert.equal(current.owner, b.id);
      assert.equal(
        (
          await call("task_release", {
            mailbox,
            id: task.id,
            revision: current.revision,
          })
        ).state,
        "open",
      );
    } finally {
      await client.close();
    }
  }
});
test("disabling rules preserves the queue and stops new work", async () => {
  await post(path, { ...settings, enabled: false });
  const count = (await admin.tasks({ mailbox })).items.length;
  await mail("INVOICE 2");
  assert.equal((await admin.tasks({ mailbox })).items.length, count);
});

test("category and cursor isolate consecutive pages and preserve default category", async () => {
  await post(path, {
    ...(await admin.request(path)),
    enabled: true,
    rules: [],
  });
  for (let i = 0; i < 26; i++) await mail("page-" + i);
  const query = { mailbox, category: "未分类", view: "open" };
  const one = await b.api.tasks(query);
  assert.equal(one.items.length, 25);
  const two = await b.api.tasks({ ...query, before: one.next });
  assert.equal(two.next, null);
  assert.deepEqual(
    two.items.map((t) => t.subject),
    ["page-0"],
  );
  assert.equal(new Set([...one.items, ...two.items].map((t) => t.id)).size, 26);
  await assert.rejects(b.api.tasks({ ...query, before: 0 }), { status: 400 });
});
