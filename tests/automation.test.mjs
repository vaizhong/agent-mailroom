import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";
import { dueAt } from "../packages/core/schedule.ts";

const box = (n) => "desk" + n + "@example.test";
const sender = "sam@example.test";
const calls = [];
const template = {
  subject: "Request received",
  text: "We will check your request.",
  mode: "resend",
};
let rt, admin, one, two, legacy;
async function post(path, data, key = rt.token, method = "POST") {
  const r = await fetch(rt.origin + "/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await r.json();
  assert.equal(r.status, 200, JSON.stringify(result));
  return result;
}
async function grant(name, mailboxes, tasks = true) {
  const row = await post("admin/agents", {
    name,
    mailboxes,
    scope: "read",
    tasks,
    outbound: "reply",
    days: 2,
  });
  return { ...row, api: new Mailroom(rt.origin, row.key) };
}
const rule = (changes = {}) => ({
  name: "Shipping",
  enabled: true,
  match: { subject: "shipping" },
  label: "Logistics",
  ...changes,
});
async function configure(mailbox, rules, options = {}) {
  const { revision } = await admin.automation(mailbox);
  return admin.configureAutomation(
    mailbox,
    { enabled: true, revision, rules, ...options },
    "resend",
  );
}
async function send(
  mailbox,
  subject,
  extra = [],
  from = sender,
  envelope = from,
  body = "Order #1042",
  mid = subject.replaceAll(" ", "-"),
) {
  const raw = [
    "From: " + from,
    "To: " + mailbox,
    "Subject: " + subject,
    "Message-ID: <" + mid + "@example.test>",
    ...extra,
    "",
    body,
  ].join("\r\n");
  const response = await fetch(
    rt.origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ to: mailbox, from: envelope }),
    { method: "POST", body: raw },
  );
  assert.ok(response.ok, await response.text());
  return (await admin.list({ mailbox, q: subject })).items[0].id;
}
async function runs(mailbox, view = "all") {
  return (await admin.automationRuns({ mailbox, view })).items;
}
async function tick() {
  const response = await fetch(rt.origin + "/cdn-cgi/handler/scheduled");
  assert.ok(response.ok, await response.text());
}
async function expire(mailbox) {
  await rt.db
    .prepare(
      "UPDATE automation_runs SET due=1 WHERE mailbox=? AND due IS NOT NULL AND flow='waiting'",
    )
    .bind(mailbox)
    .run();
}
const transition = (api, t, action = "complete", note = "") =>
  api.changeTask({
    mailbox: t.mailbox,
    id: t.id,
    revision: t.revision,
    action,
    note,
  });

before(async () => {
  const boxes = Array.from({ length: 13 }, (_, i) => box(i));
  rt = await localRuntime({
    mockSender: boxes.filter((m) => m !== box(9)).join(","),
    mockAutoReply: true,
    outboundService: async (req) => {
      const payload = await req.json();
      calls.push({ payload, key: req.headers.get("Idempotency-Key") });
      return Response.json(
        { id: "provider-id" },
        { status: payload.to[0] === "uncertain@example.test" ? 503 : 200 },
      );
    },
  });
  admin = new Mailroom(rt.origin, rt.token);
  for (const address of boxes) await post("admin/mailboxes", { address });
  one = await grant(
    "Triage",
    boxes.filter((m) => m !== box(9)),
  );
  two = await grant(
    "Specialist",
    boxes.filter((m) => m !== box(9)),
  );
  legacy = await grant("Read only", boxes, false);
});
after(async () => {
  await rt?.mf.dispose();
});

test("admin-only, off by default, scoped agents, explicit mode and revision", async () => {
  const mailbox = box(0);
  const initial = await admin.automation(mailbox);
  assert.deepEqual(initial, {
    enabled: false,
    revision: null,
    rules: [],
    mode: "resend",
    waiting: 0,
  });
  await assert.rejects(one.api.automation(mailbox), { status: 403 });
  await assert.rejects(one.api.configureAutomation(mailbox, initial), {
    status: 403,
  });
  await assert.rejects(one.api.automationRuns({ mailbox }), { status: 403 });
  await assert.rejects(admin.automation("absent@example.test"), {
    status: 404,
  });
  const good = rule({ match: { sender }, reply: template });
  const cfg = { ...initial, enabled: true, rules: [good] };
  await assert.rejects(admin.configureAutomation(mailbox, cfg), {
    status: 412,
  });
  await assert.rejects(admin.configureAutomation(mailbox, cfg, "demo"), {
    status: 412,
  });
  await assert.rejects(configure(box(9), [good]), { status: 412 });
  await assert.rejects(
    configure(box(9), [rule({ task: { category: "A", owner: one.id } })]),
    { status: 422 },
  );
  await assert.rejects(
    configure(mailbox, [rule({ task: { category: "A", owner: legacy.id } })]),
    { status: 422 },
  );
  for (const invalid of [
    { match: {} },
    { match: { sender: "*@example.test" } },
    { reply: template },
    { match: { sender }, reply: { ...template, to: "someone@example.test" } },
    { match: { sender }, reply: { ...template, subject: "Hi\nFrom: mail" } },
    { match: { sender: mailbox }, reply: template },
    { label: "" },
    { enabled: "yes" },
    { label: undefined },
    { task: { category: "A", next: { on: "timeout", minutes: 1 } } },
    {
      task: {
        category: "A",
        owner: one.id,
        next: { on: "complete", agent: one.id },
      },
    },
    {
      task: {
        category: "A",
        next: { on: "schedule", time: "24:60", weekdays: false, utcOffset: 0 },
      },
    },
    {
      task: {
        category: "A",
        next: { on: "schedule", time: "09:00", weekdays: true, utcOffset: 900 },
      },
    },
  ])
    await assert.rejects(configure(mailbox, [rule(invalid)]), { status: 400 });
  await assert.rejects(configure(mailbox, [good, good]), { status: 400 });
  await send(mailbox, "Shipping old");
  const saved = await admin.configureAutomation(mailbox, cfg, "resend");
  assert.ok(saved.revision);
  await assert.rejects(admin.configureAutomation(mailbox, cfg, "resend"), {
    status: 409,
  });
  assert.deepEqual(await runs(mailbox), []);
  assert.equal(calls.length, 0);
});

test("first matching rule, multi-field literals, scoped task, flags, atomic reply and duplicate", async () => {
  const mailbox = box(1);
  await post("tasks/rules?mailbox=" + mailbox, {
    enabled: true,
    revision: null,
    rules: [],
  });
  const first = rule({
    match: { sender, subject: "SHIPPING", body: "Order #" },
    task: { category: "Orders", owner: one.id },
    star: true,
    reply: template,
  });
  await configure(mailbox, [
    rule({ name: "Paused", enabled: false }),
    first,
    rule({ name: "Second", label: "Other" }),
  ]);
  const [id] = await Promise.all([
    send(mailbox, "Shipping 1042"),
    send(mailbox, "Shipping 1042"),
  ]);
  const [run] = await runs(mailbox);
  assert.equal((await runs(mailbox)).length, 1);
  assert.equal(run.rule, "Shipping");
  assert.equal(run.reply, "sent");
  assert.equal(run.assigned, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, "mailroom/" + run.id);
  assert.deepEqual(calls[0].payload, {
    from: mailbox,
    to: [sender],
    subject: template.subject,
    text: template.text,
    headers: {
      "Auto-Submitted": "auto-replied",
      "X-Auto-Response-Suppress": "All",
      "In-Reply-To": "<Shipping-1042@example.test>",
      References: "<Shipping-1042@example.test>",
    },
  });
  const thread = await admin.request("threads/" + id, { mailbox });
  assert.deepEqual(thread.labels, ["Logistics"]);
  assert.equal(thread.starred, true);
  assert.equal(thread.unread, true);
  assert.equal(thread.items.length, 2);
  assert.equal(
    (await admin.request("threads", { mailbox, folder: "sent" })).items[0].id,
    run.id,
  );
  const out = await admin.request("admin/outbox/" + run.id);
  assert.equal(out.automation, first.name);
  assert.equal(out.agent, null);
  assert.equal(out.retryable, false);
  assert.equal(out.approved, null);
  await assert.rejects(one.api.draft(run.id), { status: 404 });
  assert.equal((await one.api.thread({ mailbox, id })).items.length, 1);
  const { task, events } = await one.api.task(mailbox, id);
  assert.equal(task.owner, one.id);
  assert.equal(task.category, "Orders");
  assert.deepEqual(
    events.map((e) => e.action),
    ["automate"],
  );
  const again = await send(
    mailbox,
    "Shipping another",
    [],
    sender,
    sender,
    "Other",
  );
  assert.equal((await runs(mailbox))[0].rule, "Second");
  assert.equal((await admin.task(mailbox, again)).task.category, "未分类");
  assert.equal((await runs(box(9))).length, 0);
  const counts = await admin.request("admin/audit");
  assert.equal(
    counts.filter((e) => e.target === run.id && e.action === "outbox.automatic")
      .length,
    1,
  );
});

test("no auto-responders, lists, bounces, multi-address redirects or reply loops", async () => {
  const mailbox = box(2);
  const before = calls.length;
  await configure(mailbox, [rule({ match: { sender }, reply: template })]);
  for (const [header, reason] of [
    ["Auto-Submitted: auto-replied", "automatic"],
    [
      "Auto-Submitted: auto-generated; owner-email=it@example.test",
      "automatic",
    ],
    ["X-Auto-Response-Suppress: All", "automatic"],
    ["List-ID: projects.example.test", "automatic"],
    ["Precedence: bulk", "automatic"],
    ["Content-Type: multipart/report; boundary=fail", "automatic"],
    ["Reply-To: someone@example.test", "address"],
    ["Reply-To: sam@example.test, attacker@example.test", "address"],
    ["From: sam@example.test", "address"],
    ["To: another@example.test", "address"],
    ["Cc: team@example.test", "address"],
    ["Message-ID: <duplicate@example.test>", "thread"],
    ["References: <first@example.test>", "thread"],
    ["In-Reply-To: <first@example.test>", "thread"],
  ]) {
    const subject = "Guard " + (await runs(mailbox)).length;
    await send(mailbox, subject, [header]);
    const [r] = await runs(mailbox);
    assert.equal(r.subject, subject);
    assert.equal(r.skipped, reason, header);
    assert.equal(r.reply, null);
  }
  await send(mailbox, "Envelope mismatch", [], sender, "bounce@example.test");
  assert.equal((await runs(mailbox))[0].skipped, "address");
  assert.equal(calls.length, before);
  await send(mailbox, "Normal", ["Auto-Submitted: no"]);
  await send(mailbox, "New bytes", [], sender, sender, "Body", "Normal");
  assert.equal((await runs(mailbox))[0].skipped, "thread");
  await send(mailbox, "Another message");
  assert.equal((await runs(mailbox))[0].skipped, "cooldown");
  assert.equal(calls.length, before + 1);
});

test("concurrent distinct messages share the recipient window, uncertain provider results never auto-retry", async () => {
  const mailbox = box(3);
  const who = "uncertain@example.test";
  const count = calls.length;
  await configure(mailbox, [rule({ match: { sender: who }, reply: template })]);
  await Promise.all(["A", "B"].map((sub) => send(mailbox, sub, [], who)));
  const list = await runs(mailbox);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((r) => r.skipped ?? r.reply).sort(), [
    "cooldown",
    "unknown",
  ]);
  const record = await admin.request(
    "admin/outbox/" + list.find((r) => r.reply).id,
  );
  assert.equal(record.reason, "HTTP 503");
  assert.equal(record.retryable, false);
  await tick();
  assert.equal(calls.length, count + 1);
});

test("a completed step hands off exactly once, keeps notes and honors human review", async () => {
  const mailbox = box(4);
  const flow = {
    category: "Returns",
    owner: one.id,
    next: { on: "complete", agent: two.id },
  };
  await configure(mailbox, [rule({ task: flow })]);
  const id = await send(mailbox, "Shipping return");
  const [first] = (await one.api.tasks({ mailbox, view: "mine" })).items;
  assert.equal(first.nextOwner, "Specialist");
  assert.equal(first.due, null);
  const pending = await one.api.reply({
    mailbox,
    replyToId: id,
    requestId: "returns",
    text: "Needs approval",
  });
  assert.equal(pending.state, "pending");
  await assert.rejects(transition(one.api, first), { status: 409 });
  assert.equal((await runs(mailbox))[0].flow, "waiting");
  await one.api.cancel(pending.id, pending.revision);
  const race = await Promise.allSettled([
    transition(one.api, first, "complete", "Check the tracking number"),
    transition(one.api, first, "complete", "Check the tracking number"),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(race.find((r) => r.status === "rejected").reason.status, 409);
  const [second] = (await two.api.tasks({ mailbox, view: "mine" })).items;
  assert.equal(second.state, "working");
  assert.equal(second.note, "Check the tracking number");
  assert.equal(second.flow, "handed_off");
  assert.equal(second.nextOwner, null);
  assert.equal((await runs(mailbox, "waiting")).length, 0);
  await assert.rejects(transition(one.api, second), { status: 409 });
  assert.equal((await transition(two.api, second)).state, "done");
  assert.deepEqual(
    (await admin.task(mailbox, id)).events.map((e) => e.action),
    ["complete", "handoff", "automate"],
  );
});

test("the next agent cannot claim the first step of a pending handoff", async () => {
  const mailbox = box(12);
  const task = { category: "Returns", next: { on: "complete", agent: two.id } };
  await configure(mailbox, [rule({ task })]);
  const id = await send(mailbox, "Shipping handoff");
  const { task: open } = await admin.task(mailbox, id);
  await assert.rejects(transition(two.api, open, "claim"), { status: 409 });
  const first = await transition(one.api, open, "claim");
  const second = await transition(one.api, first);
  assert.equal(second.owner, two.id);
  assert.equal(second.state, "working");
  assert.equal((await transition(two.api, second)).state, "done");

  const alternate = await send(mailbox, "Shipping after cancel");
  const [pending] = await runs(mailbox, "waiting");
  await admin.cancelTransition(mailbox, pending.id);
  const { task: cancelled } = await admin.task(mailbox, alternate);
  assert.equal((await transition(two.api, cancelled, "claim")).owner, two.id);
});

test("due timers remind and transfer once across concurrent ticks, preserving task review and manual decisions", async () => {
  const mailbox = box(5);
  const reminder = {
    category: "Follow up",
    next: { on: "timeout", minutes: 5 },
  };
  const transfer = {
    category: "Urgent",
    owner: one.id,
    next: { on: "timeout", minutes: 60, agent: two.id },
  };
  await configure(mailbox, [
    rule({ name: "Reminder", match: { subject: "follow" }, task: reminder }),
    rule({ task: transfer }),
  ]);
  const follow = await send(mailbox, "Please follow up");
  const transferId = await send(mailbox, "Shipping priority");
  const reviewing = await send(mailbox, "Shipping approval");
  const manual = await send(mailbox, "Shipping release");
  const done = await send(mailbox, "Shipping done");
  const draft = await one.api.reply({
    mailbox,
    replyToId: reviewing,
    requestId: "approval",
    text: "Review",
  });
  await transition(
    one.api,
    (await one.api.task(mailbox, manual)).task,
    "release",
  );
  await transition(one.api, (await one.api.task(mailbox, done)).task);
  await tick();
  assert.equal((await runs(mailbox, "waiting")).length, 3);
  assert.equal(
    (await admin.task(mailbox, follow)).task.due -
      (await admin.task(mailbox, follow)).task.received,
    300000,
  );
  await expire(mailbox);
  await Promise.all([tick(), tick()]);
  assert.equal((await runs(mailbox, "waiting")).length, 0);
  const alerted = (await admin.tasks({ mailbox, view: "reminded" })).items;
  assert.deepEqual(
    alerted.map((t) => t.id),
    [follow],
  );
  assert.equal(
    (await admin.request("threads/" + follow, { mailbox })).starred,
    true,
  );
  const moved = await two.api.task(mailbox, transferId);
  assert.equal(moved.task.owner, two.id);
  assert.deepEqual(
    moved.events.map((e) => e.action),
    ["handoff", "automate"],
  );
  const held = await admin.task(mailbox, reviewing);
  assert.equal(held.task.flow, "review");
  assert.equal(held.pending, draft.id);
  assert.equal(held.task.owner, one.id);
  assert.equal((await admin.task(mailbox, manual)).task.state, "open");
  assert.equal((await admin.task(mailbox, done)).task.state, "done");
  const taken = await transition(one.api, alerted[0], "claim");
  await transition(one.api, taken);
  assert.deepEqual(
    (await admin.tasks({ mailbox, view: "reminded" })).items,
    [],
  );
});

test("rule edits only cancel affected transitions and manual cancellation is mailbox-scoped", async () => {
  const mailbox = box(6);
  const task = { category: "Cases", next: { on: "timeout", minutes: 30 } };
  const a = rule({ task });
  const b = rule({ name: "Returns", match: { subject: "return" }, task });
  await configure(mailbox, [a, b]);
  const first = await send(mailbox, "Shipping change");
  await send(mailbox, "Return change");
  const untouched = await configure(mailbox, [b, a]);
  assert.equal(untouched.waiting, 2);
  assert.equal(
    (await configure(mailbox, [a, { ...b, star: true }])).waiting,
    1,
  );
  const [pending] = await runs(mailbox, "waiting");
  assert.equal(pending.message, first);
  const inProgress = await transition(
    one.api,
    (await one.api.task(mailbox, first)).task,
    "claim",
  );
  await assert.rejects(one.api.cancelTransition(mailbox, pending.id), {
    status: 403,
  });
  await assert.rejects(admin.cancelTransition(box(1), pending.id), {
    status: 409,
  });
  assert.equal(
    (await admin.cancelTransition(mailbox, pending.id)).cancelled,
    true,
  );
  await assert.rejects(transition(one.api, inProgress), { status: 409 });
  await transition(
    one.api,
    (await one.api.task(mailbox, first)).task,
    "release",
  );
  await assert.rejects(admin.cancelTransition(mailbox, pending.id), {
    status: 409,
  });
  await send(mailbox, "Shipping pause");
  await configure(mailbox, [a, b], { enabled: false });
  await send(mailbox, "Shipping paused");
  assert.equal((await runs(mailbox)).length, 3);
  assert.ok((await runs(mailbox)).every((r) => r.flow === "cancelled"));
  await expire(mailbox);
  await tick();
  assert.equal((await admin.task(mailbox, first)).task.state, "open");
});

test("agent revocation is checked again at arrival and handoff", async () => {
  const mailbox = box(7);
  const temp = await grant("Temporary", [mailbox]);
  const task = {
    category: "Sensitive",
    owner: one.id,
    next: { on: "timeout", minutes: 60, agent: temp.id },
  };
  await configure(mailbox, [
    rule({
      name: "Temp",
      match: { subject: "Temporary" },
      task: { category: "Requests", owner: temp.id },
    }),
    rule({
      name: "Review",
      match: { subject: "Review" },
      task: { ...task, next: { on: "complete", agent: temp.id } },
    }),
    rule({ task }),
  ]);
  const id = await send(mailbox, "Shipping before revocation");
  const guarded = await send(mailbox, "Review before revocation");
  await post("admin/agents/" + temp.id, undefined, rt.token, "DELETE");
  const unassigned = await send(mailbox, "Temporary unavailable");
  assert.equal((await admin.task(mailbox, unassigned)).task.state, "open");
  assert.equal((await runs(mailbox))[0].assigned, false);
  await assert.rejects(
    transition(one.api, (await admin.task(mailbox, guarded)).task),
    { status: 409 },
  );
  await expire(mailbox);
  await tick();
  const saved = (await admin.task(mailbox, id)).task;
  assert.equal(saved.owner, one.id);
  assert.equal(saved.flow, "unavailable");
  await configure(mailbox, [], { enabled: false });
  assert.equal(
    (await transition(one.api, (await admin.task(mailbox, guarded)).task))
      .state,
    "done",
  );
});

test("fixed daily and weekday schedules cross midnight, weekends and month boundaries", async () => {
  const next = {
    on: "schedule",
    time: "09:00",
    weekdays: true,
    utcOffset: 480,
  };
  const planned = (instant, step = next) =>
    new Date(dueAt(step, Date.parse(instant))).toISOString();
  assert.equal(planned("2027-01-29T00:59:59Z"), "2027-01-29T01:00:00.000Z");
  assert.equal(planned("2027-01-29T01:00:00Z"), "2027-02-01T01:00:00.000Z");
  assert.equal(planned("2027-01-30T17:30:00Z"), "2027-02-01T01:00:00.000Z");
  assert.equal(
    planned("2027-01-29T03:00:00Z", { ...next, weekdays: false }),
    "2027-01-30T01:00:00.000Z",
  );
  assert.equal(
    planned("2027-01-30T03:00:00Z", { ...next, utcOffset: -210 }),
    "2027-02-01T12:30:00.000Z",
  );
  const mailbox = box(8);
  await configure(mailbox, [rule({ task: { category: "Morning", next } })]);
  const id = await send(mailbox, "Shipping overnight");
  const { task } = await admin.task(mailbox, id);
  assert.ok(task.due > task.received);
  const scheduled = new Date(task.due);
  assert.equal(scheduled.getUTCHours(), 1);
  assert.equal(scheduled.getUTCMinutes(), 0);
  assert.ok(scheduled.getUTCDay() >= 1 && scheduled.getUTCDay() <= 5);
  await expire(mailbox);
  await tick();
  assert.equal((await admin.task(mailbox, id)).task.flow, "reminded");
});

test("the mailbox ceiling survives rule replacement and run history paginates without overlap", async () => {
  const mailbox = box(10);
  const count = calls.length;
  const route = (i) =>
    rule({
      name: "Contact " + i,
      match: { sender: "case" + i + "@example.test" },
      reply: template,
    });
  await configure(
    mailbox,
    Array.from({ length: 20 }, (_, i) => route(i)),
  );
  for (let i = 0; i < 20; i++)
    await send(mailbox, "Contact " + i, [], "case" + i + "@example.test");
  assert.equal(calls.length, count + 20);
  await configure(mailbox, [route(20)]);
  for (let i = 0; i < 6; i++)
    await send(mailbox, "Limited " + i, [], "case20@example.test");
  const page = await admin.automationRuns({ mailbox });
  assert.equal(page.items.length, 25);
  assert.ok(page.items.slice(0, 6).every((r) => r.skipped === "limit"));
  assert.equal(calls.length, count + 20);
  const last = await admin.automationRuns({ mailbox, before: page.next });
  assert.equal(last.items.length, 1);
  assert.equal(last.next, null);
  assert.equal(
    new Set([...page.items, ...last.items].map((r) => r.id)).size,
    26,
  );
  await assert.rejects(admin.automationRuns({ mailbox, before: -1 }), {
    status: 400,
  });
  await assert.rejects(admin.automationRuns({ mailbox, view: "bad" }), {
    status: 400,
  });
});

test("a stale completion cannot finish a task after a rule is paused", async () => {
  const mailbox = box(11);
  const rules = [
    rule({
      task: {
        category: "Support",
        owner: one.id,
        next: { on: "complete", agent: two.id },
      },
    }),
  ];
  await configure(mailbox, rules);
  const id = await send(mailbox, "Shipping revised");
  const old = (await one.api.task(mailbox, id)).task;
  await configure(mailbox, rules, { enabled: false });
  await assert.rejects(transition(one.api, old), { status: 409 });
  const { task } = await admin.task(mailbox, id);
  assert.equal(task.flow, "cancelled");
  assert.equal(task.owner, one.id);
  assert.notEqual(task.revision, old.revision);
  assert.equal((await transition(one.api, task)).state, "done");
});

test("real delivery requires a separate mailbox opt-in, demo configuration never upgrades to real sending", async (t) => {
  const mailbox = "isolated@example.test";
  const local = await localRuntime({
    mockSender: mailbox,
    outboundService: async () => {
      assert.fail("an unapproved template must not reach the mail provider");
    },
  });
  t.after(() => local.mf.dispose());
  await local.db
    .prepare("INSERT INTO mailboxes VALUES (?,?,?)")
    .bind(mailbox, "Disabled", 1)
    .run();
  const api = new Mailroom(local.origin, local.token);
  const initial = await api.automation(mailbox);
  assert.equal(initial.mode, "disabled");
  const rules = [rule({ match: { sender }, reply: template })];
  await assert.rejects(
    api.configureAutomation(
      mailbox,
      { ...initial, rules, enabled: true },
      "resend",
    ),
    { status: 412 },
  );
  const demoOnly = rules.map((r) => ({
    ...r,
    reply: { ...r.reply, mode: "demo" },
  }));
  await local.db
    .prepare("INSERT INTO automation_settings VALUES(?,1,?,?)")
    .bind(mailbox, JSON.stringify(demoOnly), crypto.randomUUID())
    .run();
  await deliver(local.origin, mailbox, "Shipping demo", "<p>Test</p>", sender);
  const [run] = (await api.automationRuns({ mailbox })).items;
  assert.equal(run.skipped, "mode");
  assert.equal(run.reply, null);
});
