import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fixture } from "./helpers/sources.mjs";
import {
  googleMcpUrl,
  googleReadScope,
  googleDraftScope,
} from "../packages/core/google.ts";

const mailbox = "person@example.test",
  sender = "shop@example.test";
const search = { type: "search", query: "subject:Order" };
const thread = { type: "thread", threadId: "123" };
const draft = {
  type: "draft",
  threadId: "123",
  messageId: "57",
  text: "Please confirm.",
  subject: "Order",
  confirmedTo: sender,
};
const calls = [];
let api,
  post,
  db,
  grant,
  mode = "read",
  last;
const open = (drafts = false, expected = 200) =>
  post(
    "admin/google/session",
    {
      code: drafts ? "compose" : "readonly",
      mailbox,
      drafts,
      verifier: "a".repeat(43),
    },
    expected,
  );
function run(s, op, status = 200, answer) {
  return post(
    "admin/google/call",
    { mailbox, session: s.session, operation: op, answer },
    status,
  );
}
function confirm(ticket, allow = true) {
  return { ticket, allow };
}
function prompt(id, name) {
  return Response.json({
    jsonrpc: "2.0",
    id,
    result: {
      resultType: "input_required",
      requestState: "opaque-" + name,
      inputRequests: {
        approval_choice: {
          method: "elicitation/create",
          params: {
            mode: "form",
            message: "Review **" + name + "**",
            requestedSchema: {
              properties: {
                approval_choice: {
                  title: "Approve?",
                  enum: ["ALLOW_ONCE", "DENY_ONCE", "ALLOW_TOOL_ALWAYS"],
                  enumNames: ["Allow once", "Deny", "Always"],
                },
              },
            },
          },
        },
      },
    },
  });
}
async function remote(req) {
  const url = new URL(req.url);
  if (req.url === "https://oauth2.googleapis.com/token") {
    const data = new URLSearchParams(await req.text());
    assert.equal(data.get("client_id"), "mcp-client");
    assert.equal(data.get("grant_type"), "authorization_code");
    assert.equal(data.get("code_verifier"), "a".repeat(43));
    const scope = [googleReadScope];
    if (data.get("code") === "compose" && mode !== "missing-scope")
      scope.push(googleDraftScope);
    return Response.json({
      scope: scope.join(" "),
      access_token: "ephemeral-value",
      expires_in: 3600,
    });
  }
  assert.equal(req.headers.get("Authorization"), "Bearer ephemeral-value");
  if (url.hostname === "openidconnect.googleapis.com") {
    return Response.json({
      email: mode === "wrong-user" ? sender : mailbox,
      email_verified: true,
    });
  }
  assert.equal(req.url, googleMcpUrl);
  const { method, params, id } = await req.json();
  assert.equal(method, "tools/call");
  assert.equal(req.headers.get("Mcp-Method"), method);
  assert.equal(req.headers.get("Mcp-Name"), params.name);
  assert.equal(
    req.headers.get("MCP-Protocol-Version"),
    params._meta["io.modelcontextprotocol/protocolVersion"],
  );
  assert.equal(req.headers.get("MCP-Protocol-Version"), "2026-07-28");
  assert.deepEqual(params._meta["io.modelcontextprotocol/clientCapabilities"], {
    elicitation: { form: {} },
  });
  const { name } = params;
  calls.push(params);
  assert.ok(
    ["search_threads", "get_thread", "list_drafts", "create_draft"].includes(
      name,
    ),
  );
  if (mode === "throttle") return new Response("", { status: 429 });
  if (mode === "denied") return new Response("", { status: 403 });
  if (mode === "expired") return new Response("", { status: 401 });
  if (
    mode === "challenge" ||
    (mode === "paged-challenge" && name === "list_drafts")
  ) {
    if (!params.requestState) return prompt(id, name);
    assert.equal(params.requestState, "opaque-" + name);
    const choice =
      params.inputResponses.approval_choice.content.approval_choice;
    if (choice === "DENY_ONCE")
      return Response.json({ id, result: { isError: true } });
    assert.equal(choice, "ALLOW_ONCE");
  }
  if (name === "list_drafts") {
    const { pageSize, pageToken, view } = params.arguments;
    assert.equal(pageSize, 50);
    assert.equal(view, "DRAFT_VIEW_METADATA_ONLY");
    let structuredContent = {};
    if (mode === "draft-failure") return new Response("", { status: 503 });
    if (mode === "filtered")
      structuredContent = {
        omittedContent: { omittedReasonCounts: { policy: 1 } },
      };
    if (mode === "limit") structuredContent = { nextPageToken: "extra" };
    if (mode === "paged-challenge" || mode === "already-drafted")
      structuredContent = pageToken
        ? { drafts: [{ threadId: "123" }] }
        : { drafts: [{ threadId: "other" }], nextPageToken: "next" };
    return Response.json({ id, result: { structuredContent } });
  }
  const msg = {
    id: "57",
    sender,
    subject: "Order",
    labelIds: ["INBOX"],
    plaintextBody: "Ship by tomorrow.",
  };
  const messages = [msg];
  if (mode === "changed")
    messages.push({ ...msg, id: "58", plaintextBody: "Cancel it." });
  if (mode === "sent")
    messages.push({ ...msg, id: "59", sender: mailbox, labelIds: ["SENT"] });
  if (mode === "pending")
    messages.unshift({ ...msg, id: "60", labelIds: ["DRAFT"] });
  if (mode === "conflict") msg.htmlBody = "<p>Cancel it.</p>";
  const item = { id: "123", messages, messageCount: messages.length };
  if (name === "create_draft") last = params.arguments;
  const structuredContent =
    name === "search_threads"
      ? { threads: [item] }
      : name === "get_thread"
        ? item
        : { id: "draft-id", threadId: "123", raw: "not returned" };
  return Response.json({ jsonrpc: "2.0", id, result: { structuredContent } });
}
before(async (t) => {
  ({ api, post, db, grant } = await fixture(t, {
    sourceBindings: {
      MAILROOM_SOURCE_KEY: randomBytes(32).toString("hex"),
      GOOGLE_MCP_CLIENT_ID: "mcp-client",
      GOOGLE_MCP_CLIENT_SECRET: "mcp-secret",
    },
    outboundService: remote,
  }));
});

test("admin-only, exact account and distinct online scopes", async () => {
  await post("admin/mailboxes", { address: mailbox });
  const a = await grant(mailbox);
  await post("admin/google/session", { mailbox }, 403, a.key);
  assert.equal((await api.sources()).googleMcp, "mcp-client");
  mode = "wrong-user";
  await open(false, 422);
  mode = "missing-scope";
  await open(true, 424);
  mode = "read";
  const s = await open();
  assert.equal(
    googleDraftScope,
    "https://www.googleapis.com/auth/gmail.drafts.create",
  );
  assert.ok(s.expires <= Date.now() + 900000);
  assert.ok(!JSON.stringify(s).includes("ephemeral-value"));
  await post(
    "admin/google/call",
    { session: s.session, mailbox: sender, operation: search },
    410,
  );
  await run(s, { type: "send_message" }, 400);
  await run(s, draft, 424);
  assert.equal(calls.length, 0);
  assert.equal((await run(s, search)).items[0].threadId, "123");
  const result = await run(s, thread);
  assert.equal(result.items[0].text, "Ship by tomorrow.");
  assert.equal(result.replyTo, sender);
});

test("Google decisions are one-shot choices bound to the operation, session and arguments", async () => {
  mode = "challenge";
  const s = await open();
  const p = await run(s, search);
  assert.equal(p.type, "prompt");
  assert.equal(p.allow, "Allow once");
  assert.ok(!JSON.stringify(p).includes("opaque-"));
  const count = calls.length;
  await run(s, { ...search, query: "other" }, 409, confirm(p.ticket));
  await run(await open(), search, 409, confirm(p.ticket));
  assert.equal(calls.length, count);
  assert.equal(
    (await run(s, search, 200, confirm(p.ticket, false))).type,
    "denied",
  );
  const next = await run(s, search);
  assert.equal(
    (await run(s, search, 200, confirm(next.ticket))).type,
    "search",
  );
});

test("re-read before drafting, reject recipient and conversation changes, never auto-retry", async () => {
  mode = "read";
  const s = await open(true);
  await run(s, { ...draft, confirmedTo: "someone@example.test" }, 409);
  await run(s, { ...draft, subject: "Another order" }, 409);
  await run(s, { ...draft, cc: [sender] }, 400);
  for (mode of ["changed", "sent", "pending", "conflict"])
    await run(s, draft, 409);
  assert.equal(last, undefined);
  for (const [state, status] of [
    ["denied", 424],
    ["throttle", 429],
    ["expired", 410],
  ]) {
    mode = state;
    const before = calls.length;
    await run(s, draft, status);
    assert.equal(calls.length, before + 1);
  }
});

test("Gmail omits drafts on get_thread so incomplete or matching draft lists stop creation", async () => {
  const s = await open(true);
  for (mode of ["filtered", "limit", "already-drafted"])
    await run(s, draft, 412);
  mode = "draft-failure";
  await run(s, draft, 502);
  mode = "paged-challenge";
  const first = await run(s, draft);
  const second = await run(s, draft, 200, confirm(first.ticket));
  assert.equal(second.type, "prompt");
  assert.equal(calls.at(-1).arguments.pageToken, "next");
  assert.equal(calls.at(-1).requestState, undefined);
  await run(s, draft, 412, confirm(second.ticket));
  assert.equal(calls.at(-1).arguments.pageToken, "next");
  assert.equal(last, undefined);
});

test("separate read and create approvals write only a Gmail reply draft, no local mail copy", async () => {
  mode = "challenge";
  const s = await open(true);
  const read = await run(s, draft);
  const check = await run(s, draft, 200, confirm(read.ticket));
  assert.match(check.message, /list_drafts/);
  const write = await run(s, draft, 200, confirm(check.ticket));
  assert.equal(write.type, "prompt");
  assert.match(write.message, /create_draft/);
  await run(s, { ...draft, text: "tampered" }, 409, confirm(write.ticket));
  assert.equal(last, undefined);
  const result = await run(s, draft, 200, confirm(write.ticket));
  assert.deepEqual(result, { type: "draft", id: "draft-id", threadId: "123" });
  assert.deepEqual(last, {
    to: [sender],
    subject: "Order",
    replyToMessageId: "57",
    body: draft.text,
    includeSignature: false,
  });
  for (const table of [
    "messages",
    "mail_sources",
    "source_receipts",
    "outbox",
    "tasks",
    "attachments",
  ])
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM " + table).first()).n,
      0,
    );
  assert.equal(calls.filter((p) => p.name === "send_message").length, 0);
});
