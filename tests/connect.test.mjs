import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { localRuntime } from "../scripts/runtime.mjs";

test("connection wizard writes a reusable private profile and the generated MCP command works", async (t) => {
  const runtime = await localRuntime();
  t.after(() => runtime.mf.dispose());
  const cwd = await mkdtemp(join(tmpdir(), "mailroom-profile-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const mailbox = "triage@example.test";
  const create = async (resource, data) => {
    const res = await fetch(runtime.origin + "/v1/admin/" + resource, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + runtime.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    assert.ok(res.ok);
    return res.json();
  };
  await create("mailboxes", { address: mailbox });
  const { key } = await create("agents", {
    name: "QA",
    days: 1,
    scope: "headers",
    mailboxes: [mailbox],
  });
  const run = () =>
    promisify(execFile)(process.execPath, [resolve("scripts/connect.mjs")], {
      cwd,
      env: { ...process.env, MAILROOM_URL: runtime.origin, MAILROOM_KEY: key },
    });
  const { stdout, stderr } = await run();
  assert.ok(!(stdout + stderr).includes(key));
  assert.ok((await run()).stdout === stdout);
  const setup = JSON.parse(stdout).mcpServers.mailroom;
  const client = new Client({ name: "wizard-test", version: "1.0" });
  await client.connect(new StdioClientTransport(setup));
  t.after(() => client.close());
  const result = await client.callTool({ name: "mailbox_list", arguments: {} });
  assert.equal(result.structuredContent.result[0].address, mailbox);
});
