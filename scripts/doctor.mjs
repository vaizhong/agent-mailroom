import { readFile } from "node:fs/promises";
import { Mailroom } from "../dist/sdk.mjs";

async function doctor() {
  const target = process.argv[2];
  const remote = process.env.MAILROOM_URL;
  const token = remote
    ? process.env.MAILROOM_ADMIN_TOKEN
    : (await readFile(".mailroom/local/admin-token", "utf8")).trim();
  if (!token) {
    console.error("Set MAILROOM_ADMIN_TOKEN for the specified MAILROOM_URL.");
    return false;
  }
  const api = new Mailroom(remote ?? "http://127.0.0.1:8797", token);
  const health = await api.sourceDiagnostics();
  const { demo, key, callback, providers, scheduler, invalidOwners } = health;
  if (target && !Object.hasOwn(providers, target)) {
    console.error("Choose gmail, outlook, qq or 163.");
    return false;
  }
  console.log("Mailbox connectors", demo ? "demo (disabled)" : "live");
  console.log("MAILROOM_SOURCE_KEY", key);
  console.log("OAuth redirect", callback ?? "invalid console origin");
  for (const p of ["gmail", "outlook", "qq", "163"]) {
    if (target && p !== target) continue;
    const { ready, missing } = providers[p];
    console.log(p, ready ? "server-ready" : "incomplete", missing.join(", "));
  }
  const { lastTick, overdue, pending } = scheduler;
  console.log(
    "Scheduler",
    lastTick ? new Date(lastTick).toISOString() : "awaiting first tick",
    { pending, overdue },
  );
  console.log("Ineligible default owners", invalidOwners.length);
  const { sources } = await api.sources();
  const selected = sources.filter((s) => !target || target === s.provider);
  const failing = selected.filter((s) => s.error);
  console.log(
    "Connections",
    selected.length,
    "paused",
    selected.filter((s) => s.paused).length,
    "errors",
    failing.map((s) => s.error).join(", ") || "none",
  );
  const configured = target
    ? providers[target].ready
    : Object.values(providers).some((p) => p.ready);
  return (
    configured &&
    !invalidOwners.length &&
    !overdue &&
    !failing.length &&
    (lastTick
      ? Date.now() - lastTick < 180000
      : !selected.some((s) => !s.paused))
  );
}

try {
  if (!(await doctor())) process.exitCode = 1;
} catch (error) {
  console.error(
    error.status
      ? "Check failed (HTTP " +
          error.status +
          "). Verify the instance version and administrator access."
      : "Cannot reach Mailroom. Start the local dev instance or set MAILROOM_URL and MAILROOM_ADMIN_TOKEN.",
  );
  process.exitCode = 1;
}
