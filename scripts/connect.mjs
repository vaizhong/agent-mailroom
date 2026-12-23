import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Mailroom } from "../dist/sdk.mjs";

async function credentials() {
  let url = process.env.MAILROOM_URL;
  let key = process.env.MAILROOM_KEY;
  if (url && key) return { url, key };
  if (!process.stdin.isTTY)
    throw new Error("Set MAILROOM_URL and MAILROOM_KEY");
  let hidden = false;
  const out = new Writable({
    write(chunk, _, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const input = createInterface({
    input: process.stdin,
    output: out,
    terminal: true,
    historySize: 0,
  });
  try {
    if (!url) {
      url =
        (
          await input.question("Mailroom URL [http://127.0.0.1:8797]: ")
        ).trim() || "http://127.0.0.1:8797";
    }
    console.log("Connecting to " + new URL(url).origin);
    if (!key) {
      hidden = true;
      process.stdout.write("Agent key (hidden, saved in .mailroom/profiles): ");
      key = (await input.question("")).trim();
      console.log();
    }
    return { url, key };
  } finally {
    input.close();
  }
}
async function connect() {
  const { url, key } = await credentials();
  if (!/^am_[a-f0-9]{64}$/.test(key))
    throw new Error("Use the one-time agent key, never ADMIN_TOKEN.");
  const api = new Mailroom(url, key);
  const { id, scope } = await api.me();
  if (!/^[a-f0-9-]{36}$/.test(id) || !["headers", "read"].includes(scope))
    throw new Error("Invalid agent identity");
  const dir = resolve(".mailroom/profiles");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = resolve(dir, id + ".json");
  const data = JSON.stringify({ url: new URL(url).origin, key });
  try {
    await writeFile(file, data, { mode: 0o600, flag: "wx" });
  } catch (err) {
    if (err.code !== "EEXIST" || (await readFile(file, "utf8")) !== data)
      throw err;
  }
  const server = {
    command: process.execPath,
    args: [
      fileURLToPath(new URL("../dist/mcp.mjs", import.meta.url)),
      "--profile",
      file,
    ],
  };
  console.log(JSON.stringify({ mcpServers: { mailroom: server } }, null, 2));
}
connect().catch((err) => {
  console.error(
    err.code === "EEXIST"
      ? "This agent already has a local profile."
      : "Cannot configure Mailroom. Check the URL, agent key and connectivity.",
  );
  process.exitCode = 1;
});
