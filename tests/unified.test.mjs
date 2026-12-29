import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/sources.mjs";
import { deliver } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

test("unified conversations isolate flags, same message IDs, grants, assignment and pagination", async (t) => {
  const { api, origin, post, run, db, grant } = await fixture(t);
  const a = "support@example.test",
    b = "sales@example.test";
  for (const address of [a, b]) await post("admin/mailboxes", { address });
  const first = await grant(a, "Support");
  const second = await grant(b, "Sales");
  const next = await grant(a, "Dispatch");
  const reader = new Mailroom(origin, first.key);
  await run("owner", b, { agent: first.id }, 409);
  await run("owner", a, { agent: first.id });
  await run("owner", b, { agent: second.id });
  await post(
    "admin/sources/owner",
    { mailbox: a, agent: next.id },
    403,
    first.key,
  );
  await assert.rejects(reader.request("admin/sources"), { status: 403 });
  await assert.rejects(reader.request("threads", { mailbox: "*" }), {
    status: 403,
  });
  const list = (q = {}) => api.request("threads", { mailbox: "*", ...q });
  const mark = (box, row, action) =>
    post("threads/" + row.id + "?mailbox=" + box, {
      action,
      through: row.through,
      label: "CRM",
    });
  const latest = () => api.request("threads/latest", { mailbox: "*" });
  const start = await latest();
  for (const box of [a, b])
    await deliver(origin, box, "The same ID", "<p>Same text</p>");
  assert.notDeepEqual(await latest(), start);
  const { items } = await list();
  assert.equal(items.length, 2);
  const left = items.find((i) => i.mailbox === a),
    right = items.find((i) => i.mailbox === b);
  assert.equal(left.count, 1);
  assert.equal(right.count, 1);
  assert.equal(left.taskCount, 1);
  assert.equal(left.ownerName, "Support");
  assert.equal(right.ownerName, "Sales");
  assert.equal(
    (await reader.tasks({ mailbox: a, view: "mine" })).items[0].id,
    left.id,
  );
  await assert.rejects(reader.tasks({ mailbox: b }), { status: 403 });
  const route = "tasks/" + left.id + "?mailbox=" + a;
  const task = (await api.request(route)).task;
  await post(
    route,
    { action: "assign", owner: second.id, revision: task.revision },
    409,
  );
  await post(route, {
    action: "assign",
    owner: next.id,
    revision: task.revision,
  });
  assert.equal((await api.request(route)).task.owner, next.id);
  const assigned = await list({ q: "Dispatch" });
  assert.deepEqual(
    assigned.items.map((i) => [i.id, i.ownerName]),
    [[left.id, "Dispatch"]],
  );
  assert.equal((await api.tasks({ mailbox: b })).items[0].owner, second.id);
  await mark(a, left, "label");
  await mark(a, left, "star");
  await mark(a, left, "read");
  await mark(a, left, "archive");
  assert.deepEqual(
    (await list()).items.map((i) => i.id),
    [right.id],
  );
  assert.deepEqual(
    (await list({ folder: "unread" })).items.map((i) => i.id),
    [right.id],
  );
  for (const q of [
    { folder: "archive" },
    { folder: "starred" },
    { folder: "all", label: "CRM" },
    { folder: "all", q: a },
  ]) {
    const result = await list(q);
    assert.deepEqual(
      result.items.map((i) => i.id),
      [left.id],
    );
    assert.deepEqual(result.labels, ["CRM"]);
  }
  await post("threads/" + left.id + "?mailbox=*", { action: "star" }, 400);
  await post("threads/" + left.id + "?mailbox=" + b, { action: "star" }, 404);
  await run("owner", a, { agent: null });
  await db.batch(
    Array.from({ length: 27 }, (_, i) =>
      db
        .prepare(
          `INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation)
    VALUES(?,?,'x@y.z','bulk',100,'','','bulk-'||?)`,
        )
        .bind((i + 1).toString(16).padStart(64, "0"), i % 2 ? a : b, i),
    ),
  );
  const page = await list();
  assert.equal(page.items.length, 25);
  const more = await list({ before: page.next });
  assert.equal(more.items.length, 3);
  assert.equal(
    new Set([...page.items, ...more.items].map((m) => m.id)).size,
    28,
  );
  assert.equal(more.next, null);
  await db
    .prepare("UPDATE agents SET expires=1 WHERE id=?")
    .bind(second.id)
    .run();
  await run("owner", b, { agent: second.id }, 409);
  await deliver(origin, b, "After expiration", "<p>New mail</p>");
  const open = await api.tasks({ mailbox: b, view: "open" });
  assert.equal(open.items.length, 2);
  assert.ok(open.items.every((task) => task.owner === null));
  const inbox = await list({ q: b });
  assert.ok(inbox.items.every((row) => row.ownerName === null));
});
