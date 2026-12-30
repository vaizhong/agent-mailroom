import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { fixture, mime } from "./helpers/sources.mjs";

async function tick(origin, minute) {
  const params = new URLSearchParams({
    cron: "* * * * *",
    time: String(Date.UTC(2026, 1, 1, 0, minute)),
  });
  const res = await fetch(origin + "/cdn-cgi/handler/scheduled?" + params);
  assert.equal(res.status, 200, await res.text());
}

test("oldest due sources share two lanes, recover expired leases and isolate a rejected account", async (t) => {
  const boxes = Array.from(
    { length: 6 },
    (_, i) => "queue" + i + "@example.test",
  );
  let active = 0,
    max = 0;
  const seen = [];
  const { api, db, origin, run, grant } = await fixture(t, {
    outboundService: async (req) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/token") {
        const p = new URLSearchParams(await req.text());
        const token = p.get("refresh_token") ?? p.get("code");
        return Response.json({ access_token: token, refresh_token: token });
      }
      const i = Number(req.headers.get("authorization").slice(-1));
      if (pathname.endsWith("/profile"))
        return Response.json({ emailAddress: boxes[i], historyId: "100" });
      if (pathname.endsWith("/messages"))
        return Response.json({ resultSizeEstimate: 0 });
      if (pathname.endsWith("/history")) {
        seen.push(i);
        max = Math.max(max, ++active);
        await delay(70);
        active--;
        if (i === 1) return new Response(null, { status: 401 });
        return Response.json({
          historyId: "110",
          history: [
            {
              messagesAdded: Array.from({ length: 6 }, (_, j) => ({
                message: { id: "mail" + j },
              })),
            },
          ],
        });
      }
      const id = pathname.split("/").at(-1);
      return Response.json({
        raw: mime(boxes[i], id).toString("base64url"),
        labelIds: ["INBOX"],
        internalDate: String(Date.now()),
      });
    },
  });
  for (const [i, mailbox] of boxes.entries()) {
    await run("connect", mailbox, {
      provider: "gmail",
      internalDomain: "example.test",
      code: "test-" + i,
      days: 0,
      verifier: "a".repeat(64),
      defer: true,
    });
    const agent = await grant(mailbox);
    await run("owner", mailbox, { agent: agent.id });
    await db
      .prepare(
        "UPDATE mail_sources SET paused=0,due=?,lease='previous',lease_until=? WHERE mailbox=?",
      )
      .bind(i, i === 0 ? Date.now() + 60000 : 1, mailbox)
      .run();
  }
  const health = () => api.request("admin/sources/diagnostics");
  const overview = async () => (await api.request("admin/sources")).sources;
  assert.equal((await health()).scheduler.overdue, 5);
  await tick(origin, 1);
  const state = await overview();
  assert.equal(max, 2);
  assert.deepEqual(seen.sort(), [1, 2, 3, 4]);
  assert.ok(state[0].syncing && state[1].paused);
  assert.equal(state[1].error, "credentials");
  assert.deepEqual(
    state.filter((s) => !s.googleInternal).map((s) => s.mailbox),
    [boxes[1]],
  );
  assert.deepEqual(
    state.map((s) => s.imported),
    [0, 0, 5, 5, 5, 0],
  );
  assert.equal((await health()).scheduler.overdue, 1);
  assert.ok((await health()).scheduler.lastTick);
  await tick(origin, 2);
  assert.deepEqual(
    (await overview()).map((s) => s.imported),
    [0, 0, 6, 6, 6, 5],
  );
  assert.deepEqual(seen, [1, 2, 3, 4, 5]); // Continuations did not re-list history.
  assert.equal(
    await db
      .prepare("SELECT COUNT(*) n FROM tasks WHERE owner IS NOT NULL")
      .first("n"),
    23,
  );
  assert.equal((await health()).scheduler.overdue, 0);
});

test("one-minute inbox ticks preserve five-minute task transitions", async (t) => {
  const { post, db, origin } = await fixture(t);
  const mailbox = "timer@example.test";
  await post("admin/mailboxes", { address: mailbox });
  await db.batch([
    db
      .prepare(
        `INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation)
      VALUES('m',?,'sender@example.test','Order',5,'Mail','Mail','thread')`,
      )
      .bind(mailbox),
    db
      .prepare(
        "INSERT INTO tasks(message,mailbox,category,updated,revision) VALUES('m',?,'Order',7,'1')",
      )
      .bind(mailbox),
    db
      .prepare(
        `INSERT INTO automation_runs(id,mailbox,message,rule,created,starred,due,flow)
      VALUES('run',?,'m','Order',5,0,10,'waiting')`,
      )
      .bind(mailbox),
  ]);
  const flow = () =>
    db.prepare("SELECT flow FROM automation_runs").first("flow");
  await tick(origin, 4);
  assert.equal(await flow(), "waiting");
  await tick(origin, 5);
  assert.equal(await flow(), "reminded");
});
