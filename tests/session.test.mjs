import test from "node:test";
import assert from "node:assert/strict";
import { localRuntime } from "../scripts/runtime.mjs";

test("optional console session is origin-bound, expires, and is revocable", async (t) => {
  const rt = await localRuntime();
  t.after(() => rt.mf.dispose());
  const origin = "https://mailroom.example.test";
  const call = (path, method, headers) =>
    rt.mf.dispatchFetch(origin + "/v1/" + path, { method, headers });
  const consoleHeader = { "X-Mailroom-Console": "1" };
  const login = {
    ...consoleHeader,
    origin,
    authorization: "Bearer " + rt.token,
  };
  assert.equal(
    (
      await call("session", "POST", {
        ...login,
        origin: "https://other.example.test",
      })
    ).status,
    403,
  );
  const post = async (path, data) =>
    rt.mf.dispatchFetch(origin + "/v1/" + path, {
      method: "POST",
      headers: { ...login, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const address = "qa@example.test";
  assert.equal((await post("admin/mailboxes", { address })).status, 200);
  const agent = await (
    await post("admin/agents", {
      name: "Support",
      scope: "read",
      mailboxes: [address],
      days: 1,
    })
  ).json();
  assert.equal(
    (
      await call("session", "POST", {
        ...login,
        authorization: "Bearer " + agent.key,
      })
    ).status,
    403,
  );
  const session = await call("session", "POST", login);
  assert.equal(session.status, 200, await session.text());
  const raw = session.headers.get("set-cookie");
  for (const attribute of [
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    "Path=/",
    "Max-Age=28800",
  ])
    assert.ok(raw.includes(attribute));
  const cookie = raw.split(";")[0];
  assert.ok(!cookie.includes(rt.token));
  const headers = { cookie, ...consoleHeader };
  assert.equal((await call("me", "GET", { cookie })).status, 401);
  assert.equal((await call("me", "GET", headers)).status, 200);
  assert.equal((await call("admin/mailboxes", "POST", headers)).status, 403);
  assert.equal(
    (
      await call("me", "GET", {
        ...headers,
        origin: "https://other.example.test",
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("session", "DELETE", { ...headers, origin })).status,
    200,
  );
  assert.equal((await call("me", "GET", headers)).status, 401);
  const fresh = await call("session", "POST", login);
  const second = {
    ...headers,
    cookie: fresh.headers.get("set-cookie").split(";")[0],
  };
  assert.equal((await call("me", "GET", second)).status, 200);
  await rt.db.prepare("UPDATE console_sessions SET expires=0").run();
  assert.equal((await call("me", "GET", second)).status, 401);
});
