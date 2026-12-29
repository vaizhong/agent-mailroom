import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime, deliver } from "../scripts/runtime.mjs";
import { Mailroom, verifyWebhook } from "../dist/sdk.mjs";

test("the same incoming message triggers one signed event, one acknowledgement and a scoped MCP handoff", async (t) => {
  const mailbox = "team@example.test",
    sender = "partner@example.test";
  const webhookUrl = "https://events.example.test/incoming";
  const webhookSecret = "synthetic-webhook-secret-for-testing";
  const notifications = [],
    replies = [];
  const rt = await localRuntime({
    webhookSecret,
    webhookUrl,
    mockSender: mailbox,
    mockAutoReply: true,
    outboundService: async (request) => {
      if (request.url === webhookUrl) {
        notifications.push({
          body: await request.text(),
          headers: request.headers,
        });
        return new Response(null, { status: 204 });
      }
      replies.push(await request.json());
      return Response.json({ id: "mock-accepted" });
    },
  });
  t.after(() => rt.mf.dispose());
  const admin = new Mailroom(rt.origin, rt.token);
  async function create(path, data) {
    const res = await fetch(rt.origin + "/v1/admin/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + rt.token,
      },
      body: JSON.stringify(data),
    });
    const value = await res.json();
    assert.equal(res.status, 200, JSON.stringify(value));
    return value;
  }
  await create("mailboxes", { address: mailbox });
  const { destination } = await admin.request("admin/inbound", { mailbox });
  await create("inbound", {
    mailbox,
    attachments: true,
    notify: true,
    destination,
  });
  const grant = (name) =>
    create("agents", {
      name,
      days: 7,
      scope: "read",
      mailboxes: [mailbox],
      tasks: true,
    });
  const first = await grant("First"),
    second = await grant("Second");
  await admin.configureAutomation(
    mailbox,
    {
      enabled: true,
      revision: null,
      rules: [
        {
          name: "Transfer",
          enabled: true,
          match: { sender, subject: "Return" },
          task: {
            category: "Sales",
            owner: first.id,
            next: { on: "complete", agent: second.id },
          },
          reply: {
            mode: "resend",
            subject: "Received",
            text: "We will follow up.",
          },
        },
      ],
    },
    "resend",
  );
  for (let i = 0; i < 2; i++)
    await deliver(
      rt.origin,
      mailbox,
      "Return kit",
      "<p>Private details</p>",
      sender,
      mailbox,
      "Synthetic attachment",
    );
  const [run] = (await admin.automationRuns({ mailbox })).items;
  assert.equal(run.reply, "sent");
  assert.equal(notifications.length, 1);
  assert.equal(replies.length, 1);
  const { body, headers } = notifications[0];
  const verified = await verifyWebhook(body, headers, webhookSecret);
  assert.equal(verified.id, run.message);
  assert.equal(verified.mailbox, mailbox);
  assert.equal(body.includes("Private details"), false);
  assert.equal(
    (await admin.read({ mailbox, id: run.message })).attachments.length,
    1,
  );
  const client = new Client({ name: "workflow-check", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["dist/mcp.mjs"],
        env: { MAILROOM_URL: rt.origin, MAILROOM_KEY: first.key },
      }),
    );
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(!names.some((n) => /automation|approve|message_reply/.test(n)));
    const call = async (name, args) =>
      (await client.callTool({ name, arguments: args })).structuredContent
        .result;
    const [job] = (await call("task_list", { mailbox, view: "mine" })).items;
    assert.equal(job.nextOwner, "Second");
    assert.equal(job.id, run.message);
    const advanced = await call("task_complete", {
      mailbox,
      id: job.id,
      revision: job.revision,
      note: "Checked the order.",
    });
    assert.equal(advanced.owner, second.id);
    assert.equal(advanced.state, "working");
    assert.deepEqual(
      (await call("task_list", { mailbox, view: "reminded" })).items,
      [],
    );
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["dist/cli.mjs", "tasks", mailbox, "mine"],
      {
        env: {
          ...process.env,
          MAILROOM_URL: rt.origin,
          MAILROOM_KEY: second.key,
        },
      },
    );
    const [received] = JSON.parse(stdout).items;
    assert.equal(received.id, job.id);
    assert.equal(received.note, "Checked the order.");
    assert.equal(replies.length, 1);
  } finally {
    await client.close();
  }
});
