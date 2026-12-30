import { test } from "node:test";
import assert from "node:assert/strict";
import { Mailroom } from "../dist/sdk.mjs";
import { fixture, mime } from "./helpers/sources.mjs";

const mailbox = "team@example.test",
  other = "other@example.test";
const config = {
  provider: "gmail",
  existing: true,
  days: 7,
  verifier: "x".repeat(64),
  code: "consent",
};
const internal = { ...config, internalDomain: "example.test" };
async function setup(t) {
  let refused = false;
  const rt = await fixture(t, {
    demo: false,
    mockSender: mailbox,
    outboundService: async (req) => {
      const { hostname, pathname, searchParams } = new URL(req.url);
      if (hostname === "oauth2.googleapis.com")
        return refused
          ? Response.json({ error: "invalid_grant" }, { status: 400 })
          : Response.json({ access_token: "token", refresh_token: "refresh" });
      assert.equal(hostname, "gmail.googleapis.com");
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: mailbox, historyId: "100" });
      if (pathname.endsWith("/messages"))
        return searchParams.get("maxResults") === "1"
          ? Response.json({ resultSizeEstimate: 3 })
          : Response.json({ messages: ["G", "A", "B"].map((id) => ({ id })) });
      if (pathname.endsWith("/history"))
        return Response.json({ historyId: "101", history: [] });
      const id = pathname.split("/").at(-1);
      return Response.json({
        labelIds: ["INBOX"],
        internalDate: String(Date.now()),
        raw: mime(mailbox, id, id).toString("base64url"),
      });
    },
  });
  const { api, post, run, origin } = rt;
  for (const address of [mailbox, other])
    await post("admin/mailboxes", { address });
  const agent = await post("admin/agents", {
    name: "Tester",
    scope: "read",
    mailboxes: [mailbox, other],
    days: 3,
    tasks: true,
    outbound: "reply",
  });
  const client = new Mailroom(origin, agent.key);
  await run("owner", mailbox, { agent: agent.id });
  async function native(name, box = mailbox) {
    const r = await fetch(
      origin +
        "/cdn-cgi/handler/email?" +
        new URLSearchParams({ from: "ticket@example.test", to: box }),
      {
        method: "POST",
        body: mime(box, name, name),
      },
    );
    assert.ok(r.ok, await r.text());
    return (await api.list({ mailbox: box })).items.find(
      (m) => m.subject === name,
    ).id;
  }
  return {
    ...rt,
    agent,
    client,
    native,
    refuse: () => {
      refused = true;
    },
  };
}
test("REST sync is manual by default including grants from before a Gmail import", async (t) => {
  const { api, run, client, native, post, settle, agent } = await setup(t);
  await run(
    "connect",
    "personal@gmail.com",
    { ...config, internalDomain: "gmail.com" },
    400,
  );
  await run(
    "connect",
    mailbox,
    { ...config, internalDomain: "wrong.org" },
    400,
  );
  const id = await native("Existing");
  const draft = await client.reply({
    mailbox,
    replyToId: id,
    text: "Previous",
    requestId: "old",
  });
  await run("connect", mailbox, config);
  const source = await settle(mailbox);
  assert.equal(source.googleInternal, false);
  assert.equal(source.imported, 3);
  assert.equal((await api.tasks({ mailbox })).items.length, 1);
  assert.equal(
    (await api.mailboxes()).find((b) => b.address === mailbox).agentRestricted,
    true,
  );
  assert.deepEqual(
    (await client.mailboxes()).map((b) => b.address),
    [other],
  );
  await assert.rejects(client.list({ mailbox }), { status: 403 });
  await assert.rejects(client.read({ mailbox, id }), { status: 403 });
  await assert.rejects(client.tasks({ mailbox }), { status: 403 });
  await assert.rejects(client.thread({ mailbox, id }), { status: 404 });
  await assert.rejects(client.draft(draft.id), { status: 404 });
  assert.equal((await client.outbox()).items.length, 0);
  await post(
    "admin/outbox/" + draft.id + "/approve",
    { revision: draft.revision, mode: draft.mode },
    409,
  );
  await post(
    "admin/agents",
    { name: "Denied", scope: "read", days: 1, mailboxes: [mailbox] },
    400,
  );
  await run("owner", mailbox, { agent: agent.id }, 409);
});

test("a manual Gmail mailbox suspends outstanding automation timers and ignores new triggers", async (t) => {
  const { api, run, origin, db, native, settle } = await setup(t);
  await api.configureAutomation(mailbox, {
    revision: null,
    enabled: true,
    rules: [
      {
        name: "Follow up",
        enabled: true,
        match: { sender: "ticket@example.test" },
        task: { category: "Follow up", next: { on: "timeout", minutes: 5 } },
      },
    ],
  });
  const prior = await native("Reminder");
  await db
    .prepare("UPDATE automation_runs SET due=1 WHERE message=?")
    .bind(prior)
    .run();
  await run("connect", mailbox, config);
  await settle(mailbox);
  await native("After connecting");
  const tick = await fetch(origin + "/cdn-cgi/handler/scheduled");
  assert.ok(tick.ok, await tick.text());
  assert.deepEqual(
    (await db.prepare("SELECT message,flow FROM automation_runs").all())
      .results,
    [{ message: prior, flow: "waiting" }],
  );
  assert.equal((await api.tasks({ mailbox })).items.length, 1);
});

test("revoked credentials block internal keys and require explicit reauthorization", async (t) => {
  const { run, client, settle, refuse } = await setup(t);
  await run("connect", mailbox, internal);
  assert.equal((await settle(mailbox)).googleInternal, true);
  assert.equal((await client.list({ mailbox })).items.length, 3);
  refuse();
  await run("sync", mailbox);
  const source = await settle(mailbox);
  assert.equal(source.error, "credentials");
  assert.equal(source.googleInternal, false);
  await assert.rejects(client.list({ mailbox }), { status: 403 });
  await run("resume", mailbox, {}, 409);
});

test("confirmed removal is atomic and preserves independent native mail, copies and unrelated grants", async (t) => {
  const { api, post, run, db, client, settle, native } = await setup(t);
  const a = await native("A");
  const otherId = await native("Unrelated", other);
  await run("connect", mailbox, internal);
  await settle(mailbox);
  const b = await native("B");
  const g = (await api.list({ mailbox })).items.find(
    (m) => m.subject === "G",
  ).id;
  const draft = await client.reply({
    mailbox,
    replyToId: g,
    text: "before",
    requestId: "draft",
  });
  const route = "admin/outbox/" + draft.id;
  const { context } = await api.request(route);
  const revised = await post(route + "/revise", {
    revision: draft.revision,
    text: "after",
    reason: "edited",
    latest: g,
    receipt: 0,
    taskRevision: context.taskRevision,
    through: context.through,
  });
  const key = "threads/" + g + "?mailbox=" + encodeURIComponent(mailbox);
  await post(key, {
    action: "answered",
    through: (await api.request(key)).through,
  });
  await post(key, { action: "star" });
  await post(key, { action: "label", label: "Test" });
  assert.equal(revised.versions.length, 1);
  await run("remove-google", mailbox, {}, 400);
  const consent = { confirm: mailbox, legacy: 0 };
  await db
    .prepare("UPDATE mail_sources SET lease_until=?")
    .bind(Date.now() + 60000)
    .run();
  await run("remove-google", mailbox, consent, 409);
  await db.prepare("UPDATE mail_sources SET lease_until=0").run();
  await db
    .prepare("UPDATE messages SET google_copy=2 WHERE id=?")
    .bind(g)
    .run();
  await run("remove-google", mailbox, consent, 409);
  assert.equal((await api.list({ mailbox })).items.length, 3);
  assert.equal((await api.request(route)).versions.length, 1);
  await run("remove-google", mailbox, { ...consent, legacy: 1 });
  assert.deepEqual(
    (await api.list({ mailbox })).items.map((m) => m.id).sort(),
    [a, b].sort(),
  );
  await assert.rejects(client.read({ mailbox, id: a }), { status: 403 });
  assert.equal(
    (await client.read({ mailbox: other, id: otherId })).subject,
    "Unrelated",
  );
  for (const table of [
    "source_receipts",
    "mail_sources",
    "draft_versions",
    "outbox",
    "reply_receipts",
    "mail_flags",
    "mail_labels",
    "mailbox_owners",
  ]) {
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM " + table).first()).n,
      0,
      table,
    );
  }
  assert.equal(
    (
      await db
        .prepare("SELECT count(*) n FROM tasks WHERE message=?")
        .bind(g)
        .first()
    ).n,
    0,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT count(*) n FROM audit WHERE action='source.google.remove'",
        )
        .first()
    ).n,
    1,
  );
  assert.deepEqual(
    (await db.prepare("PRAGMA foreign_key_check").all()).results,
    [],
  );
});
