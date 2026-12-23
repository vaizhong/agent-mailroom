import { readFile } from "node:fs/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Mailroom } from "../sdk/index";
import { createServer } from "./server";

async function start() {
  const { key, url } =
    process.argv[2] === "--profile"
      ? (JSON.parse(await readFile(process.argv[3], "utf8")) as {
          key: string;
          url: string;
        })
      : {
          key: process.env.MAILROOM_KEY ?? "",
          url: process.env.MAILROOM_URL ?? "",
        };
  if (!key.startsWith("am_"))
    throw new Error("Supply an agent key via MAILROOM_KEY");
  const api = new Mailroom(url, key);
  const actor = await api.me();
  if (actor.scope === "admin")
    throw new Error("Cannot run MCP as administrator");
  await createServer(
    api,
    actor.scope === "read",
    actor.attachments,
    actor.outbound,
    actor.tasks,
  ).connect(new StdioServerTransport());
}
start().catch(() => {
  console.error(
    "Cannot start Agent Mailroom. Check MAILROOM_URL, MAILROOM_KEY and connectivity.",
  );
  process.exitCode = 1;
});
