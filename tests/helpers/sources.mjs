import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { localRuntime } from "../../scripts/runtime.mjs";
import { Mailroom } from "../../dist/sdk.mjs";

export async function fixture(t, options = {}) {
  const rt = await localRuntime({
    sourceBindings: {
      MAILROOM_SOURCE_KEY: randomBytes(32).toString("hex"),
      GOOGLE_CLIENT_ID: "google-client",
      GOOGLE_CLIENT_SECRET: "google-test",
      MICROSOFT_CLIENT_ID: "azure-client",
      MICROSOFT_CLIENT_SECRET: "azure-test",
    },
    ...options,
  });
  t.after(() => rt.mf.dispose());
  const api = new Mailroom(rt.origin, rt.token);
  const post = async (path, data, status = 200, key = rt.token) => {
    const res = await fetch(rt.origin + "/v1/" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    const body = await res.json();
    assert.equal(res.status, status, JSON.stringify(body));
    return body;
  };
  const grant = (mailbox, name = "Test") =>
    post("admin/agents", {
      name,
      scope: "read",
      mailboxes: [mailbox],
      tasks: true,
      days: 5,
    });
  const run = (command, mailbox, data = {}, status = 200) =>
    post("admin/sources/" + command, { mailbox, ...data }, status);
  const settle = async (mailbox) => {
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      const data = await api.request("admin/sources");
      const source = data.sources.find((s) => s.mailbox === mailbox);
      assert.ok(source);
      if (!source.syncing) return source;
      await delay(50);
    }
    assert.fail("Sync did not complete");
  };
  return { ...rt, api, post, grant, run, settle };
}

export function mime(box, id, subject = "Customer support") {
  return Buffer.from(
    [
      "From: ticket@example.test",
      "To: " + box,
      "Message-ID: <" + id + "@example.test>",
      "Subject: " + subject,
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Order 1042",
      "",
    ].join("\r\n"),
  );
}
