import { statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18))
  throw new Error("Install Node.js 22.18+ and npm first");
const mode = process.argv[2] ?? "demo";
const modes = [
  "demo",
  "demo:automation",
  "demo:unified",
  "demo:trusted",
  "dev",
  "deploy",
  "deploy:check",
  "connect",
  "doctor",
  "doctor:google",
];
if (!modes.includes(mode)) throw new Error("Use one of " + modes.join(", "));
// Do not reinstall a running local demo's native dependencies when connecting.
const installed = statSync("node_modules/.package-lock.json", {
  throwIfNoEntry: false,
});
const commands = [];
if (!installed || installed.mtimeMs < statSync("package-lock.json").mtimeMs)
  commands.push(["ci", "--no-fund", "--no-audit", "--prefer-offline"]);
commands.push(["run", mode === "deploy" ? "deploy:isolated" : mode]);
for (const args of commands) {
  const result = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    args,
    {
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
