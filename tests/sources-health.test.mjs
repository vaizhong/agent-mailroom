import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fixture } from "./helpers/sources.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const path = "admin/sources/diagnostics";
const box = "primary+qa@example.test";
const credentials = {
  internalDomain: "example.test",
  provider: "gmail",
  verifier: "v".repeat(64),
  code: "local-test-code",
  days: 0,
};

test("preflight reports setup per provider without secrets or external requests", async (t) => {
  let remote = 0;
  const key = randomBytes(32).toString("hex");
  const { api, run } = await fixture(t, {
    sourceBindings: {
      MAILROOM_SOURCE_KEY: key,
      GOOGLE_CLIENT_ID: "app-public",
      MICROSOFT_CLIENT_ID: "ms-public",
      MICROSOFT_CLIENT_SECRET: "private-credential",
      CONSOLE_ORIGIN: "https://inbox.example.test/",
    },
    outboundService: () => {
      remote++;
      return new Response(null, { status: 500 });
    },
  });
  const health = await api.sourceDiagnostics();
  assert.equal(health.key, "ready");
  assert.equal(health.callback, "https://inbox.example.test/oauth");
  assert.deepEqual(health.providers.gmail, {
    ready: false,
    missing: ["GOOGLE_CLIENT_SECRET"],
  });
  for (const p of ["outlook", "qq", "163"])
    assert.deepEqual(health.providers[p], { ready: true, missing: [] });
  assert.deepEqual(health.scheduler, {
    lastTick: null,
    pending: 0,
    overdue: 0,
  });
  assert.deepEqual(health.invalidOwners, []);
  assert.ok(!JSON.stringify(health).includes(key));
  assert.doesNotMatch(
    JSON.stringify(health),
    /private-credential|app-public|ms-public/,
  );
  await run("connect", box, credentials, 503);
  assert.equal(remote, 0);
});

test("invalid key and nonlocal HTTP origin are not reported as ready", async (t) => {
  const { api } = await fixture(t, {
    sourceBindings: {
      MAILROOM_SOURCE_KEY: "too-short",
      CONSOLE_ORIGIN: "http://inbox.example.test",
    },
  });
  const health = await api.request(path);
  assert.equal(health.key, "invalid");
  assert.equal(health.callback, null);
  assert.ok(Object.values(health.providers).every((p) => !p.ready));
});

test("account probe rotates the refresh token but leaves a deferred mailbox, receipts and tasks untouched", async (t) => {
  let rotation = 0,
    checks = 0,
    history = 0,
    malformed = false,
    denied = false;
  const { api, origin, db, grant, post, run, settle } = await fixture(t, {
    outboundService: async (req) => {
      const { pathname, searchParams } = new URL(req.url);
      if (pathname === "/token") {
        const body = new URLSearchParams(await req.text());
        if (body.has("refresh_token"))
          assert.equal(body.get("refresh_token"), "key-" + rotation);
        return Response.json({
          access_token: "access",
          refresh_token: "key-" + ++rotation,
        });
      }
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: box, historyId: "400" });
      if (pathname.endsWith("/messages")) {
        checks++;
        assert.equal(searchParams.get("fields"), "resultSizeEstimate");
        assert.equal(searchParams.get("maxResults"), "1");
        if (malformed)
          return Response.json({ resultSizeEstimate: "unavailable" });
        return denied
          ? new Response(null, { status: 403 })
          : Response.json({ resultSizeEstimate: 4 });
      }
      assert.ok(pathname.endsWith("/history"));
      history++;
      return Response.json({ historyId: "401", history: [] });
    },
  });
  denied = true;
  await run("connect", box, credentials, 424);
  assert.deepEqual(await api.mailboxes(), []);
  denied = false;
  await run("connect", box, { ...credentials, defer: true });
  const agent = await grant(box);
  await run("owner", box, { agent: agent.id });
  const client = new Mailroom(origin, agent.key);
  await assert.rejects(client.request(path), (err) => err.status === 403);
  await post("admin/sources/check", { mailbox: box }, 403, agent.key);
  const state = () =>
    db
      .prepare(
        "SELECT cursor,synced,attempted,due,paused,lease,failures FROM mail_sources",
      )
      .first();
  const before = await state();
  const result = await api.checkSource(box);
  assert.ok(result.ok && result.checkedAt);
  assert.deepEqual(await state(), before);
  assert.equal(checks, 3);
  malformed = true;
  assert.deepEqual(await api.checkSource(box), {
    ok: false,
    error: "protocol",
  });
  malformed = false;
  denied = true;
  assert.deepEqual(await api.checkSource(box), {
    ok: false,
    error: "credentials",
  });
  denied = false;
  assert.deepEqual(await state(), before);
  assert.equal(history, 0);
  assert.equal((await api.list({ mailbox: box })).items.length, 0);
  assert.equal((await api.tasks({ mailbox: box })).items.length, 0);
  await run("connect", box, {
    ...credentials,
    existing: true,
    reconnect: true,
  });
  assert.ok((await settle(box)).paused);
  await run("resume", box);
  const completed = await settle(box);
  assert.equal(completed.error, null);
  assert.ok(completed.synced && completed.attempted);
  assert.equal(history, 1);
  await db
    .prepare("UPDATE agents SET expires=1 WHERE id=?")
    .bind(agent.id)
    .run();
  assert.deepEqual((await api.request(path)).invalidOwners, [box]);
  denied = true;
  assert.deepEqual(await run("check", box), {
    ok: false,
    error: "credentials",
  });
  assert.ok((await settle(box)).paused);
  assert.equal(history, 1);
});

test("retry streak, throttle deadline, reauthorization and recovery survive new requests", async (t) => {
  let mode = "normal",
    calls = 0;
  const until = Math.floor(Date.now() / 1000) * 1000 + 12 * 60000;
  const { api, db, run, settle } = await fixture(t, {
    outboundService: async (req) => {
      const { pathname } = new URL(req.url);
      calls++;
      if (pathname === "/token") {
        if (mode === "client")
          return Response.json({ error: "invalid_client" }, { status: 401 });
        return Response.json({
          access_token: "access",
          refresh_token: "refresh",
        });
      }
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: box, historyId: "100" });
      if (pathname.endsWith("/messages"))
        return Response.json({ resultSizeEstimate: 0 });
      if (mode === "offline") return new Response(null, { status: 503 });
      if (mode === "quota")
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": new Date(until).toUTCString() },
        });
      return Response.json({ historyId: "110" });
    },
  });
  mode = "offline";
  await run("connect", box, credentials);
  const first = await settle(box);
  assert.equal(first.failures, 1);
  assert.equal(first.error, "unavailable");
  assert.ok(first.due >= first.attempted + 60000);
  assert.equal(first.retryAfter, null);
  mode = "client";
  await run("sync", box);
  const second = await settle(box);
  assert.equal(second.failures, 2);
  assert.equal(second.error, "config");
  assert.ok(!second.paused && second.due >= second.attempted + 120000);
  mode = "quota";
  await run("sync", box);
  const limited = await settle(box);
  assert.equal(limited.error, "throttled");
  assert.equal(limited.retryAfter, until);
  assert.equal(limited.due, until);
  const count = calls;
  for (const action of ["check", "sync"]) await run(action, box, {}, 429);
  await run(
    "connect",
    box,
    { ...credentials, existing: true, reconnect: true },
    429,
  );
  await run("pause", box);
  await run("resume", box);
  assert.equal(calls, count);
  await db
    .prepare(
      "UPDATE mail_sources SET blocked_until=0,failures=10,lease='interrupted',lease_until=1",
    )
    .run();
  mode = "offline";
  await run("sync", box);
  const late = await settle(box);
  assert.ok(
    late.due >= late.attempted + 30 * 60000 &&
      late.due <= Date.now() + 30 * 60000,
  );
  mode = "normal";
  await run("sync", box);
  const recovered = await settle(box);
  assert.equal(recovered.error, null);
  assert.equal(recovered.failures, 0);
  assert.equal(recovered.retryAfter, null);
  assert.ok(recovered.synced);
  assert.deepEqual((await api.request(path)).invalidOwners, []);
});
