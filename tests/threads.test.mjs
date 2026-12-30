import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const mailbox = "team@example.test",
  other = "finance@example.test";
let rt, api, author, reader, root, second, draft;
const route = (id, box = mailbox) =>
  "threads/" + id + "?mailbox=" + encodeURIComponent(box);
const list = (folder = "inbox", extra = {}) =>
  api.request("threads", { mailbox, folder, ...extra });
async function post(path, body, status = 200, key = rt.token) {
  const res = await fetch(rt.origin + "/v1/" + path, {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const obj = await res.json();
  assert.equal(res.status, status, JSON.stringify(obj));
  return obj;
}
async function incoming(n, header = "", box = mailbox) {
  const sender = "sam@example.test";
  const raw = [
    "From: " + sender,
    "To: " + box,
    "Subject: Same subject",
    "Message-ID: <n" + n + "@example.test>",
    ...(header ? [header] : []),
    "",
    "Incoming " + n,
  ].join("\r\n");
  const res = await fetch(
    rt.origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ to: box, from: sender }),
    { method: "POST", body: raw },
  );
  assert.ok(res.ok, await res.text());
  return (await api.list({ mailbox: box, limit: 1 })).items[0].id;
}
before(async () => {
  rt = await localRuntime({ demo: true });
  api = new Mailroom(rt.origin, rt.token);
  for (const address of [mailbox, other])
    await post("admin/mailboxes", { address });
  const agent = async (outbound) =>
    new Mailroom(
      rt.origin,
      (
        await post("admin/agents", {
          name: "Support",
          mailboxes: [mailbox],
          scope: "read",
          days: 1,
          outbound,
        })
      ).key,
    );
  author = await agent("compose");
  reader = await agent("none");
  root = await incoming(1);
  await incoming(2);
  second = await incoming(3, "In-Reply-To: <n1@example.test>");
  await incoming(3, "In-Reply-To: <n1@example.test>", other);
});
after(() => rt.mf.dispose());

test("real references group mail, identical subjects and other mailboxes stay separate", async () => {
  const { items } = await list();
  assert.equal(items.length, 2);
  assert.equal(items.find((r) => r.id === second).count, 2);
  assert.deepEqual(
    (await api.request(route(root))).items.map((m) => m.id),
    [second, root],
  );
  await assert.rejects(api.request(route(root, other)), { status: 404 });
  await assert.rejects(reader.request("threads", { mailbox }), { status: 403 });
  await assert.rejects(reader.thread({ mailbox: other, id: root }), {
    status: 404,
  });
  const grant = await post("admin/agents", {
    name: "test",
    scope: "headers",
    mailboxes: [mailbox],
    days: 1,
  });
  await post(route(root), { action: "star" }, 403, grant.key);
  await assert.rejects(
    new Mailroom(rt.origin, grant.key).thread({ mailbox, id: root }),
    { status: 403 },
  );
});
test("persistent labels, seen, starred and archive respect racing arrivals", async () => {
  const { through } = await api.request(route(root));
  await post(route(root), { action: "read", through });
  assert.equal((await list("unread")).items.length, 1);
  await post(route(second), { action: "star" });
  const changes = await api.request("admin/audit");
  assert.ok(
    changes.some((e) => e.action === "thread.star" && e.target === second),
  );
  await post(route(second), { action: "label", label: "重要" });
  await post(route(root), { action: "label", label: "重要" });
  assert.deepEqual((await list("starred")).items[0].labels, ["重要"]);
  await post(route(root), { action: "archive", through });
  assert.equal((await list()).items.length, 1);
  assert.equal((await list("archive", { label: "重要" })).items.length, 1);
  const mark = () => api.request("threads/latest", { mailbox });
  const previous = await mark();
  const latest = await incoming(
    4,
    "References: <n3@example.test> <unknown@example.test>",
  );
  const state = await post(route(root), { action: "read", through });
  assert.notEqual((await mark()).latest, previous.latest);
  assert.equal(state.archived, false);
  assert.equal(state.unread, true);
  assert.equal((await list("inbox", { label: "重要" })).items[0].id, latest);
  await post(route(root), { action: "unlabel", label: "重要" });
  assert.deepEqual((await list()).labels, []);
  await post(route(root), { action: "label", label: " " }, 400);
  await post(route(root), { action: "archive", through: 9999999 }, 409);
});
test("pending, approvals, simulated sent and Agent scope", async () => {
  draft = await author.reply({
    mailbox,
    replyToId: root,
    text: "private-payload",
    requestId: "example",
  });
  assert.equal((await list("pending")).items[0].id, draft.id);
  assert.equal((await list("sent")).items.length, 0);
  assert.equal(
    (await list("all", { q: "private-payload" })).items[0].id,
    draft.id,
  );
  assert.equal((await author.thread({ mailbox, id: root })).items.length, 3);
  const path = "admin/outbox/" + draft.id;
  const { context } = await api.request(path);
  assert.equal(context.stale, true);
  await post(
    path + "/approve",
    { revision: draft.revision, mode: "demo" },
    409,
  );
  draft = await post(path + "/revise", {
    revision: draft.revision,
    text: draft.text,
    reason: "Reviewed the three messages",
    latest: context.latest,
    receipt: context.receipt,
    through: context.through,
  });
  assert.equal(draft.context.stale, false);
  await post("admin/outbox/" + draft.id + "/approve", {
    revision: draft.revision,
    mode: "demo",
  });
  assert.equal((await list("sent")).items[0].count, 4);
  assert.equal((await list("pending")).items.length, 0);
  assert.equal(
    (await api.request(route(draft.id))).items[0].state,
    "simulated",
  );
  assert.equal(
    (await author.thread({ mailbox, id: root })).items[0].id,
    draft.id,
  );
  const limited = await reader.thread({ mailbox, id: root });
  assert.equal(limited.items.length, 3);
  assert.deepEqual(Object.keys(limited.items[0]).sort(), [
    "at",
    "id",
    "peer",
    "state",
    "subject",
  ]);
  const compose = await author.compose({
    mailbox,
    to: "jane@example.test",
    subject: "Same subject",
    text: "hello",
    requestId: "fresh",
  });
  await post("admin/outbox/" + compose.id + "/reject", {
    reason: "revise",
    revision: compose.revision,
  });
  assert.equal((await list("sent")).items.length, 1);
  assert.equal((await list("all", { q: "Jane@" })).items[0].state, "rejected");
  assert.equal((await list("all", { q: "incoming 1" })).items[0].id, root);
});
test("task association, stable pagination and literal filters", async () => {
  await post("tasks/" + root + "?mailbox=" + mailbox, {
    action: "create",
    category: "咨询",
  });
  assert.equal((await list("tasks")).items[0].id, root);
  for (let i = 0; i < 26; i++)
    await deliver(rt.origin, mailbox, "Sample " + i, "content");
  const page = await list();
  assert.equal(page.items.length, 25);
  const more = await list("inbox", { before: page.next });
  assert.equal(
    new Set([...page.items, ...more.items].map((x) => x.id)).size,
    28,
  );
  assert.equal((await list("all", { q: "%" })).items.length, 0);
  await assert.rejects(list("constructor"), { status: 400 });
  await assert.rejects(list("inbox", { before: "bogus" }), { status: 400 });
});

test("deep search anchors remain accessible beyond the first 25 messages", async () => {
  for (let i = 10; i < 36; i++)
    await incoming(i, "References: <n1@example.test>");
  const hit = (await list("all", { q: "private-payload" })).items[0];
  const detail = await api.request(route(hit.id));
  assert.ok(detail.next);
  assert.equal(detail.items[0].id, draft.id);
  const next = await api.request("threads/" + root, {
    mailbox,
    before: detail.next,
  });
  assert.ok(next.items.some((t) => t.id === root));
  const inbox = (await list()).items[0];
  assert.equal(inbox.state, "received");
  assert.equal(inbox.count, 30);
});
