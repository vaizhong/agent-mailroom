import { googleMcpUrl } from "../packages/core/google.ts";

// Public discovery only. Never send a bearer token or read a user's mailbox.
const tools = {
  search_threads: ["query", "pageSize", "view"],
  get_thread: ["threadId", "messageFormat"],
  list_drafts: ["view", "pageSize", "pageToken"],
  create_draft: ["replyToMessageId", "to", "subject", "body"],
};
const response = await fetch(googleMcpUrl, {
  method: "POST",
  redirect: "error",
  signal: AbortSignal.timeout(15000),
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  },
  body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
});
if (!response.ok)
  throw Error("Google MCP discovery failed. HTTP " + response.status);
const payload = await response.json();
for (const [name, fields] of Object.entries(tools)) {
  const tool = payload.result?.tools?.find((item) => item.name === name);
  if (
    !tool ||
    fields.some((key) => !Object.hasOwn(tool.inputSchema.properties, key))
  )
    throw Error("Check Google tool schema for " + name);
  console.log("OK", name);
}
console.log(
  "Public tool discovery only. OAuth and mailbox permissions are untested.",
);
