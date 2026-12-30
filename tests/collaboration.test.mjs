import { test, before } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/sources.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const mailbox = "team@example.test",
  sender = "client@example.test";
const calls = [];
let api, post, origin, token, db, one, two;
const path = (d) => "admin/outbox/" + d.id;
const review = (d) => api.request(path(d));
const thread = (id) =>
  "threads/" + id + "?mailbox=" + encodeURIComponent(mailbox);
const decision = (d, status = 200, extra = {}) =>
  post(
    path(d) + "/approve",
    { revision: d.revision, mode: d.mode, ...extra },
    status,
  );
const update = (d, text, reason, status = 200, extra = {}) =>
  post(
    path(d) + "/revise",
    {
      revision: d.revision,
      text,
      reason,
      latest: d.context?.latest,
      receipt: d.context?.receipt,
      taskRevision: d.context?.taskRevision,
      through: d.context?.through,
      ...extra,
    },
    status,
  );
const reply = (author, replyToId, requestId, text = "Ready to ship") =>
  author.api.reply({ mailbox, requestId, replyToId, text });

before(async (t) => {
  ({ api, post, origin, token, db } = await fixture(t, {
    mockSender: mailbox,
    mockAutoReply: true,
    outboundService: async (req) => {
      const payload = await req.json();
      calls.push(payload);
      return Response.json(
        { id: "accepted" },
        { status: payload.text === "uncertain" ? 503 : 200 },
      );
    },
  }));
  await post("admin/mailboxes", { address: mailbox });
  async function issue(name) {
    const a = await post("admin/agents", {
      name,
      scope: "read",
      outbound: "compose",
      mailboxes: [mailbox],
      tasks: true,
      days: 2,
    });
    return { ...a, api: new Mailroom(origin, a.key) };
  }
  one = await issue("First");
  two = await issue("Second");
});

async function inbound(
  id,
  body = "Ship order 57",
  parent = "",
  from = sender,
  mime = "Content-Type: text/plain; charset=UTF-8",
) {
  const raw = [
    "From: " + from,
    "To: " + mailbox,
    "Subject: Order 57",
    "Message-ID: <" + id + "@example.test>",
    ...(parent ? ["In-Reply-To: <" + parent + "@example.test>"] : []),
    mime,
    "",
    body,
  ].join("\r\n");
  const result = await fetch(
    origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ to: mailbox, from }),
    { method: "POST", body: raw },
  );
  assert.ok(result.ok, await result.text());
  return (await api.list({ mailbox, limit: 1 })).items[0].id;
}

test("new arrival invalidates approval and revision snapshots, never the sibling subject", async () => {
  const original = await inbound("ship");
  const d = await review(await reply(one, original, "outdated"));
  await inbound("same-title");
  await post(thread(original), { action: "star" });
  assert.equal((await review(d)).context.stale, false);
  await inbound("cancel", "Cancel this order", "ship");
  await decision(d, 409);
  await update(d, "OK", "Not current", 409);
  const stale = await review(d);
  assert.equal(stale.context.stale, true);
  await update(stale, d.text, " ", 409);
  const latest = await inbound(
    "address",
    "Hold this order",
    "cancel",
    "buyer@example.test",
  );
  await update(stale, "OK", "Not current", 409);
  const current = await review(d);
  assert.equal(current.context.latest, latest);
  const saved = await update(
    current,
    "We will hold your order",
    "Read the follow-up",
  );
  assert.equal(saved.confirmRecipient, true);
  assert.equal(saved.to, sender);
  assert.equal(saved.context.stale, false);
  assert.equal(saved.versions[0].reviewedMessage, latest);
  assert.equal(saved.versions[0].body, d.text);
  assert.equal(saved.versions[0].previous, d.revision);
  assert.equal(
    (await reply(one, original, "outdated")).revision,
    saved.revision,
  );
  await assert.rejects(reply(one, original, "outdated", saved.text), {
    status: 409,
  });
  await decision(d, 409);
  await decision(saved, 409);
  assert.equal(calls.length, 0);
  const result = await decision(saved, 200, { confirmedTo: sender });
  assert.equal(result.approvedRevision, saved.revision);
  assert.equal(result.state, "sent");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, saved.text);
  assert.deepEqual(calls[0].to, [sender]);
  assert.equal(calls[0].headers["In-Reply-To"], "<ship@example.test>");
});

test("history backfill invalidates a review without replacing a newer customer message", async () => {
  const latest = await inbound("newest");
  const d = await review(await reply(one, latest, "newest"));
  const old = await inbound("backfill", "Older message", "newest");
  await db.prepare("UPDATE messages SET received=1 WHERE id=?").bind(old).run();
  const current = await review(d);
  assert.equal(current.context.latest, latest);
  assert.equal(current.context.stale, true);
  await decision(d, 409);
  await update(d, "Old snapshot", "Read", 409);
  const flags = await post(thread(old), {
    action: "answered",
    through: current.context.through,
  });
  assert.equal(flags.latest, latest);
  assert.equal((await review(d)).context.result, "external");
  const historical = await review(await reply(two, old, "backfill"));
  assert.equal(historical.context.latest, latest);
  await decision(historical, 409);
});

test("one pending draft per unqueued message and one send per concurrent review", async () => {
  const message = await inbound("race");
  const attempts = await Promise.allSettled([
    reply(one, message, "race"),
    reply(two, message, "race"),
  ]);
  assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    attempts.find((x) => x.status === "rejected").reason.status,
    409,
  );
  const draft = await review(
    attempts.find((x) => x.status === "fulfilled").value,
  );
  const before = calls.length;
  const retry = () =>
    fetch(origin + "/v1/" + path(draft) + "/approve", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ revision: draft.revision, mode: draft.mode }),
    });
  assert.deepEqual(
    (await Promise.all([retry(), retry()])).map((r) => r.status).sort(),
    [200, 409],
  );
  assert.equal(calls.length, before + 1);
  const duplicate = await review(await reply(two, message, "again"));
  assert.equal(duplicate.context.stale, true);
  assert.equal(duplicate.context.result, "sent");
  assert.equal(duplicate.context.responder, draft.name);
  await decision(duplicate, 409);
  assert.equal(calls.length, before + 1);
});

test("two live drafts in one thread cannot both approve the same context", async () => {
  const root = await inbound("double");
  const earlier = await reply(one, root, "double-a");
  const next = await inbound("double-2", "Ship both", "double");
  const later = await reply(two, next, "double-b");
  const checked = await update(
    await review(earlier),
    "Both",
    "Read both messages",
  );
  const start = calls.length;
  await decision(later);
  await decision(checked, 409);
  const context = await review(checked);
  assert.equal(context.context.responder, "Second");
  assert.equal(calls.length, start + 1);
  const followup = await update(
    context,
    "Tracking number",
    "Separate shipping notice",
  );
  await decision(followup);
  assert.equal(calls.length, start + 2);
});

test("external response applies only to displayed mail and blocks older approvals", async () => {
  const root = await inbound("external");
  const first = await api.request(thread(root));
  const id = await inbound("external2", "Update", "external");
  const draft = await reply(one, id, "external");
  const route = thread(root),
    now = await api.request(route);
  await post(route, { action: "answered", through: first.through }, 409);
  await post(route, { action: "answered", through: now.through }, 403, one.key);
  const stamp = async (box) =>
    (await api.request("threads/latest", { mailbox: box })).latest;
  const single = await stamp(mailbox),
    unified = await stamp("*");
  const flag = await post(route, { action: "answered", through: now.through });
  assert.notEqual(await stamp(mailbox), single);
  assert.notEqual(await stamp("*"), unified);
  assert.equal(flag.latest, id);
  assert.ok(flag.answered);
  await post(route, { action: "answered", through: now.through }, 409);
  await decision(draft, 409);
  const refreshed = await review(draft);
  assert.equal(refreshed.context.result, "external");
  const newer = await inbound("external3", "Another question", "external2");
  assert.equal((await api.request(route)).answered, null);
  const candidate = await review(await reply(two, newer, "new-question"));
  assert.equal(candidate.context.stale, false);
});

test("reviewers can change only text and the winning version is auditable", async () => {
  const d = await one.api.compose({
    mailbox,
    to: sender,
    subject: "Status",
    text: "old",
    requestId: "edit",
  });
  await post(
    path(d) + "/revise",
    { revision: d.revision, text: "changed", reason: "" },
    403,
    one.key,
  );
  await update(d, "new", "fix", 400, { to: mailbox });
  await update(d, "new", "fix", 400, { subject: "Oops" });
  await update(d, " ", "fix", 400);
  const pre = calls.length;
  const edited = await update(d, "new", "fix");
  await update(d, "newer", "concurrent", 409);
  await decision(d, 409);
  assert.equal(calls.length, pre);
  assert.equal(edited.to, sender);
  assert.equal(edited.subject, d.subject);
  assert.equal(edited.versions[0].reason, "fix");
  assert.equal((await one.api.draft(d.id)).versions, undefined);
  const result = await decision(edited);
  assert.equal(calls.at(-1).text, "new");
  assert.equal(result.approvedRevision, edited.versions[0].revision);
  assert.equal(
    (
      await db
        .prepare(
          "SELECT count(*) n FROM audit WHERE action='outbox.revise' AND target=?",
        )
        .bind(d.id)
        .first()
    ).n,
    1,
  );
});

test("a change to the task requires fresh review, loss of ownership prevents revision", async () => {
  const id = await inbound("task");
  const target = "tasks/" + id + "?mailbox=" + encodeURIComponent(mailbox);
  const task = await post(target, { action: "create", category: "Shipping" });
  await post(target, {
    action: "assign",
    owner: one.id,
    revision: task.revision,
  });
  const draft = await review(await reply(one, id, "task"));
  assert.equal(draft.context.stale, false);
  await db
    .prepare("UPDATE tasks SET revision=? WHERE message=?")
    .bind(crypto.randomUUID(), id)
    .run();
  await decision(draft, 409);
  await update(draft, "New", "Outdated", 409);
  const changed = await review(draft);
  assert.equal(changed.context.stale, true);
  const revised = await update(
    changed,
    changed.text,
    "Checked the new task state",
  );
  assert.equal(revised.context.stale, false);
  await db
    .prepare("UPDATE tasks SET owner=?,revision=? WHERE message=?")
    .bind(two.id, crypto.randomUUID(), id)
    .run();
  await decision(revised, 409);
  await update(await review(draft), "Reassigned", "Other owner", 409);
});

test("a provider timeout never authorizes a new send or stale retry", async () => {
  const id = await inbound("uncertain");
  const before = calls.length;
  const uncertain = await decision(
    await reply(one, id, "unknown", "uncertain"),
  );
  assert.equal(uncertain.state, "unknown");
  const next = await review(await reply(two, id, "unknown-2"));
  assert.equal(next.context.result, "unknown");
  await update(next, "second attempt", "duplicate", 409);
  await decision(next, 409);
  await inbound("uncertain2", "Cancel", "uncertain");
  await post(
    path(uncertain) + "/retry",
    { mode: uncertain.mode, revision: uncertain.revision },
    409,
  );
  assert.equal((await review(uncertain)).retryable, false);
  assert.equal(calls.length, before + 1);
});

test("unanswered follows the latest customer, including read mail and uncertain results", async () => {
  const outstanding = async (id) =>
    (
      await api.request("threads", { mailbox: "*", folder: "unanswered" })
    ).items.some((m) => m.id === id);
  const root = await inbound("unanswered");
  const t = await api.request(thread(root));
  await post(thread(root), { action: "read", through: t.through });
  assert.equal(await outstanding(root), true);
  const d = await reply(one, root, "unanswered");
  assert.equal(await outstanding(root), true);
  await decision(d);
  assert.equal(await outstanding(root), false);
  const again = await inbound("unanswered2", "Still waiting", "unanswered");
  assert.equal(await outstanding(again), true);
  const search = async () =>
    (
      await api.request("threads", {
        mailbox,
        folder: "unanswered",
        q: "Ship order 57",
      })
    ).items.some((m) => m.id === root);
  assert.equal(await search(), true);
  const followup = await api.request(thread(root));
  await post(thread(root), { action: "answered", through: followup.through });
  assert.equal(await search(), false);
  assert.equal(await outstanding(again), false);
  const missing = await inbound("unanswered3");
  await decision(await reply(one, missing, "unanswered3", "uncertain"));
  assert.equal(await outstanding(missing), true);
  await post(thread(missing), {
    action: "archive",
    through: (await api.request(thread(missing))).through,
  });
  assert.equal(await outstanding(missing), false);
});

test("a new Reply-To requires address confirmation even if the sender is unchanged", async () => {
  const root = await inbound("different-target");
  const d = await reply(one, root, "different-target");
  await inbound(
    "different-target2",
    "Update",
    "different-target",
    sender,
    "Reply-To: new-address@example.test",
  );
  const fresh = await update(
    await review(d),
    "Confirming with the original sender",
    "Reviewed the new address",
  );
  assert.equal(fresh.context.replyTo, "new-address@example.test");
  assert.equal(fresh.confirmRecipient, true);
  assert.equal(fresh.to, sender);
  await decision(fresh, 409);
  await decision(fresh, 409, { confirmedTo: "new-address@example.test" });
  await decision(fresh, 200, { confirmedTo: sender });
});
