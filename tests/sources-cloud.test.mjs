import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, mime } from "./helpers/sources.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const verifier = "v".repeat(64);
const oauth = { code: "test-authorization-code", verifier, days: 7 };
const raw = (mailbox, id, received) =>
  Response.json({
    internalDate: String(received),
    labelIds: ["INBOX"],
    raw: mime(mailbox, id).toString("base64url"),
  });

test("Gmail imports a bounded snapshot, increments, never sends, and honors grants and reauthorization", async (t) => {
  const box = "support@example.test";
  const received = Date.now() - 24 * 3600000;
  let history = 100,
    refused = false,
    expired = false,
    reads = 0,
    historyCalls = 0,
    limited = false;
  const calls = [];
  const { api, origin, db, post, run, grant, settle } = await fixture(t, {
    mockSender: box,
    mockAutoReply: true,
    webhookUrl: "https://events.example.test/mail",
    webhookSecret: "synthetic-webhook-secret-for-source-testing",
    outboundService: async (req) => {
      const { hostname, pathname, searchParams: q } = new URL(req.url);
      calls.push([hostname, pathname, req.method]);
      if (hostname === "oauth2.googleapis.com") {
        const body = new URLSearchParams(await req.text());
        assert.equal(body.get("client_id"), "google-client");
        if (body.get("grant_type") === "authorization_code") {
          assert.equal(body.get("code_verifier"), verifier);
          assert.equal(body.get("redirect_uri"), origin + "/oauth");
          return Response.json({
            access_token: "google-access",
            refresh_token: "google-refresh",
          });
        }
        assert.equal(body.get("refresh_token"), "google-refresh");
        return refused
          ? Response.json({ error: "invalid_grant" }, { status: 400 })
          : Response.json({ access_token: "google-access" });
      }
      assert.equal(hostname, "gmail.googleapis.com");
      assert.equal(req.headers.get("authorization"), "Bearer google-access");
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: box, historyId: String(history) });
      if (pathname.endsWith("/messages")) {
        assert.equal(q.get("labelIds"), "INBOX");
        if (q.get("maxResults") === "1")
          return Response.json({ resultSizeEstimate: 1 });
        assert.match(q.get("q"), /^after:\d+$/);
        if (q.has("pageToken"))
          return Response.json({ messages: [{ id: "one" }] });
        return Response.json({
          messages: [{ id: "one" }, { id: "gone" }],
          nextPageToken: "page2",
        });
      }
      if (pathname.endsWith("/history")) {
        if (limited)
          return Response.json(
            { error: { errors: [{ reason: "userRateLimitExceeded" }] } },
            { status: 403 },
          );
        historyCalls++;
        assert.equal(
          q.get("startHistoryId"),
          historyCalls === 1 ? "100" : "101",
        );
        if (expired) return new Response(null, { status: 404 });
        return Response.json({
          historyId: String(++history),
          history: [
            {
              messagesAdded: [
                { message: { id: "two" } },
                { message: { id: "one" } },
              ],
              labelsAdded: [{ message: { id: "two" }, labelIds: ["INBOX"] }],
            },
          ],
        });
      }
      assert.equal(q.get("format"), "raw");
      if (pathname.endsWith("/gone"))
        return new Response(null, { status: 404 });
      reads++;
      return raw(box, pathname.split("/").at(-1), received + reads);
    },
  });
  await run(
    "connect",
    "wrong@example.test",
    { provider: "gmail", ...oauth },
    422,
  );
  assert.deepEqual(await api.mailboxes(), []);
  await post("admin/mailboxes", { address: box });
  const assignee = await grant(box),
    next = await grant(box, "Next");
  await run("owner", box, { agent: next.id });
  const { destination } = await api.request("admin/inbound", { mailbox: box });
  await post("admin/inbound", {
    mailbox: box,
    destination,
    notify: true,
    attachments: false,
  });
  await api.configureAutomation(
    box,
    {
      enabled: true,
      revision: null,
      rules: [
        {
          name: "Route",
          enabled: true,
          match: { sender: "ticket@example.test", subject: "support" },
          label: "CRM",
          task: {
            category: "Support",
            owner: assignee.id,
            next: { on: "complete", agent: next.id },
          },
          reply: {
            mode: "resend",
            subject: "Received",
            text: "Should not send.",
          },
        },
      ],
    },
    "resend",
  );
  await run("connect", box, { provider: "gmail", ...oauth }, 409);
  const config = {
    provider: "gmail",
    internalDomain: "example.test",
    existing: true,
    ...oauth,
  };
  const importStarted = Date.now();
  await run("connect", box, config);
  const initial = await settle(box);
  assert.equal(initial.error, null);
  assert.equal(initial.imported, 1);
  assert.equal(
    (await api.request("threads", { mailbox: "*" })).items[0].at,
    received + 1,
  );
  const [importRun] = (await api.automationRuns({ mailbox: box })).items;
  assert.equal(importRun.skipped, "imported");
  assert.ok(importRun.created >= importStarted);
  const agent = new Mailroom(origin, assignee.key);
  const [task] = (await agent.tasks({ mailbox: box, view: "mine" })).items;
  assert.equal(task.owner, assignee.id);
  assert.equal(task.received, received + 1);
  await agent.changeTask({
    mailbox: box,
    id: task.id,
    action: "complete",
    revision: task.revision,
  });
  assert.equal((await api.tasks({ mailbox: box })).items[0].owner, next.id);
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM outbox").first()).n,
    0,
  );
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM deliveries").first()).n,
    0,
  );
  const state = async () => db.prepare("SELECT * FROM mail_sources").first();
  assert.doesNotMatch(
    JSON.stringify(await state()),
    /google-refresh|google-access|test-authorization-code/,
  );
  for (const path of ["admin/sources", "admin/audit", "mailboxes"])
    assert.doesNotMatch(
      JSON.stringify(await api.request(path)),
      /google-refresh|google-test|google-access|test-authorization-code|secret|cursor/,
    );
  await run("sync", box);
  assert.equal((await settle(box)).imported, 1);
  assert.equal(historyCalls, 0);
  limited = true;
  await run("sync", box);
  const quota = await settle(box);
  assert.equal(quota.error, "throttled");
  assert.equal(quota.paused, false);
  limited = false;
  await run("sync", box, {}, 429);
  await run("check", box, {}, 429);
  await db.prepare("UPDATE mail_sources SET blocked_until=0").run();
  await run("sync", box);
  assert.equal((await settle(box)).imported, 2);
  assert.equal(reads, 2);
  assert.equal((await api.tasks({ mailbox: box })).items.length, 2);
  assert.equal(
    (await api.request("threads", { mailbox: "*", label: "CRM" })).items.length,
    2,
  );
  assert.ok(
    calls.every(
      ([h, , method]) =>
        h === "oauth2.googleapis.com" ||
        (method === "GET" && h === "gmail.googleapis.com"),
    ),
  );
  await run("pause", box);
  await run("sync", box, {}, 409);
  refused = true;
  await run("resume", box);
  const invalid = await settle(box);
  assert.equal(invalid.error, "credentials");
  assert.equal(invalid.paused, true);
  refused = false;
  expired = true;
  history = 105;
  await run("connect", box, { ...config, reconnect: true });
  const recovered = await settle(box);
  assert.equal(recovered.imported, 2);
  assert.equal(recovered.error, null);
  assert.equal(JSON.parse((await state()).cursor).gmail.history, "105");
  await run("disconnect", box, {}, 409);
  await run("remove-google", box, { confirm: box, legacy: 0 });
  assert.equal(await state(), null);
  assert.equal((await api.list({ mailbox: box })).items.length, 0);
  assert.equal((await api.tasks({ mailbox: box })).items.length, 0);
  await assert.rejects(agent.list({ mailbox: box }), { status: 403 });
});

test("Outlook imports MIME, follows opaque Graph pages, rotates the token, and resumes after failure", async (t) => {
  const mailbox = "finance@example.test";
  const base = "https://graph.microsoft.com/v1.0/me";
  const url = base + "/mailFolders/inbox/messages/delta";
  const next = url + "?$skiptoken=opaque%2Bpage";
  const delta = url + "?$deltatoken=opaque%2Bdelta";
  const received = new Date(Date.now() - 10000).toISOString();
  let rotation = 0,
    failed = true,
    badLink = false,
    reset = false,
    followed = 0;
  const requests = [];
  const { db, api, run, settle, origin } = await fixture(t, {
    outboundService: async (req) => {
      requests.push(req.url);
      if (req.url.includes("login.microsoftonline.com")) {
        const body = new URLSearchParams(await req.text());
        if (body.has("refresh_token"))
          assert.equal(body.get("refresh_token"), "rotate-" + rotation);
        return Response.json({
          access_token: "access",
          refresh_token: "rotate-" + ++rotation,
        });
      }
      assert.equal(new URL(req.url).hostname, "graph.microsoft.com");
      assert.equal(req.headers.get("authorization"), "Bearer access");
      assert.match(req.headers.get("prefer"), /ImmutableId/);
      if (req.url.startsWith(base + "?"))
        return Response.json({ mail: mailbox });
      if (req.url === base + "/mailFolders/inbox?$select=id")
        return Response.json({ id: "inbox" });
      if (req.url === next) {
        followed++;
        return Response.json({
          value: [
            { id: "removed", "@removed": {} },
            { id: "draft", isDraft: true },
            { id: "old", receivedDateTime: "2000-01-01T00:00:00Z" },
            { id: "b", receivedDateTime: received },
          ],
          "@odata.deltaLink": delta,
        });
      }
      if (req.url === delta) {
        if (reset) return new Response(null, { status: 410 });
        return Response.json({
          value: [],
          "@odata.deltaLink": badLink
            ? "https://other.example.test/delta"
            : delta,
        });
      }
      if (req.url.startsWith(url + "?")) {
        assert.ok(
          new URL(req.url).searchParams
            .get("$filter")
            .startsWith("receivedDateTime ge "),
        );
        return Response.json({
          value: [{ id: "a", receivedDateTime: received }],
          "@odata.nextLink": next,
        });
      }
      if (req.url.endsWith("/b/$value") && failed)
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "1800" },
        });
      const id = req.url.endsWith("/a/$value") ? "a" : "b";
      return new Response(mime(mailbox, id));
    },
  });
  await run("connect", mailbox, { ...oauth, provider: "outlook" });
  assert.equal((await settle(mailbox)).imported, 1);
  await run("sync", mailbox);
  const throttled = await settle(mailbox);
  assert.equal(throttled.error, "throttled");
  const due = await db.prepare("SELECT due FROM mail_sources").first("due");
  assert.ok(due > Date.now() + 29 * 60000);
  assert.equal(throttled.imported, 1);
  failed = false;
  await run("sync", mailbox, {}, 429);
  await run("pause", mailbox);
  await run("resume", mailbox);
  assert.equal((await settle(mailbox)).retryAfter, due);
  await db.prepare("UPDATE mail_sources SET blocked_until=0").run();
  await run("sync", mailbox);
  assert.equal((await settle(mailbox)).imported, 2);
  assert.equal(followed, 2);
  assert.ok(!requests.some((r) => r.endsWith("/old/$value")));
  await run("sync", mailbox);
  assert.equal((await settle(mailbox)).error, null);
  badLink = true;
  await run("sync", mailbox);
  assert.equal((await settle(mailbox)).error, "protocol");
  assert.ok(!requests.some((url) => url.includes("other.example.test")));
  reset = true;
  await db.prepare("UPDATE mail_sources SET due=0").run();
  const scheduled = await fetch(origin + "/cdn-cgi/handler/scheduled");
  assert.equal(scheduled.status, 200);
  assert.equal((await settle(mailbox)).error, null);
  assert.equal((await api.list({ mailbox })).items.length, 2);
  assert.equal(requests.filter((r) => r.endsWith("/a/$value")).length, 1);
  assert.ok(rotation >= 6);
});

test("an interrupted import retries only uncommitted items and enqueues each message once", async (t) => {
  const mailbox = "batch@example.test";
  const ids = ["A", "B", "C", "D", "E", "F", "G"];
  const requests = [];
  const { api, db, run, post, grant, settle } = await fixture(t, {
    outboundService: async (req) => {
      const { pathname, searchParams } = new URL(req.url);
      if (pathname === "/token")
        return Response.json({
          access_token: "access",
          refresh_token: "refresh",
        });
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: mailbox, historyId: "10" });
      if (pathname.endsWith("/messages"))
        return Response.json({ resultSizeEstimate: 1 });
      if (pathname.endsWith("/history")) {
        assert.equal(searchParams.get("startHistoryId"), "10");
        return Response.json({
          historyId: "20",
          history: [{ messagesAdded: ids.map((id) => ({ message: { id } })) }],
        });
      }
      const id = pathname.split("/").at(-1);
      requests.push(id);
      return raw(mailbox, id === "G" ? "F" : id, Date.now());
    },
  });
  await post("admin/mailboxes", { address: mailbox });
  const agent = await grant(mailbox);
  await run("owner", mailbox, { agent: agent.id });
  await db
    .prepare(
      `CREATE TRIGGER fail_second BEFORE INSERT ON source_receipts WHEN NEW.remote='B'
    BEGIN SELECT RAISE(ABORT,'test transaction failure'); END`,
    )
    .run();
  const cursor = async () =>
    JSON.parse(
      (await db.prepare("SELECT cursor FROM mail_sources").first()).cursor,
    );
  await run("connect", mailbox, {
    ...oauth,
    provider: "gmail",
    internalDomain: "example.test",
    days: 0,
    existing: true,
  });
  const partial = await settle(mailbox);
  assert.equal(partial.error, "storage");
  assert.equal(partial.imported, 1);
  assert.equal((await cursor()).gmail.history, "10");
  assert.equal((await api.tasks({ mailbox })).items.length, 1);
  await db.prepare("DROP TRIGGER fail_second").run();
  await run("sync", mailbox);
  const retry = await settle(mailbox);
  assert.equal(retry.error, null);
  assert.equal(retry.imported, 5);
  assert.deepEqual((await cursor()).pending.items, [{ id: "F" }, { id: "G" }]);
  ids.shift(); // The original provider page is no longer stable.
  await run("sync", mailbox);
  const complete = await settle(mailbox);
  assert.equal(complete.error, null);
  assert.equal(complete.imported, 6);
  assert.equal((await cursor()).gmail.history, "20");
  assert.deepEqual(requests, ["A", "B", "B", "C", "D", "E", "F", "G"]);
  assert.equal((await api.list({ mailbox })).items.length, 6);
  const tasks = (await api.tasks({ mailbox, view: "working" })).items;
  assert.equal(tasks.length, 6);
  assert.ok(tasks.every((row) => row.owner === agent.id));
  assert.equal(
    await db.prepare("SELECT count(*) n FROM task_events").first("n"),
    6,
  );
});

for (const [mode, options] of [
  ["demo", { demo: true }],
  ["unconfigured", { sourceBindings: {} }],
]) {
  test(mode + " servers refuse real credentials", async (t) => {
    const { run, api } = await fixture(t, options);
    await run(
      "connect",
      "team@qq.com",
      { provider: "qq", days: 0, code: "fixture-password" },
      503,
    );
    assert.equal((await api.request("admin/sources")).enabled, false);
    assert.deepEqual(await api.mailboxes(), []);
  });
}
