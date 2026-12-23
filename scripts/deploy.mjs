import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import "./build.mjs";

const base = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const preview = process.argv.includes("--dry-run");
function run(config, ...args) {
  const result = spawnSync(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", ...args, "--config", config],
    {
      stdio: "inherit",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (preview) {
  const config = "dist/preview.json";
  const d1 = { ...base.d1_databases[0], migrations_dir: "../migrations" };
  writeFileSync(
    config,
    JSON.stringify({
      ...base,
      main: "worker.mjs",
      assets: { ...base.assets, directory: "web" },
      d1_databases: [d1],
    }),
  );
  run(
    config,
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--persist-to",
    "dist/preview-data",
  );
  run(config, "deploy", "--dry-run", "--outdir", "dist/preview");
} else if (!process.argv.includes("--isolated")) {
  if (
    !base.d1_databases[0].database_id ||
    base.d1_databases[0].database_id === "00000000-0000-0000-0000-000000000000"
  )
    throw new Error(
      "Select a new D1 in the Cloudflare setup form or run node setup.mjs deploy for isolated deployment",
    );
  // Deploy-to-Cloudflare provisions the binding and secret in its setup form.
  run("wrangler.jsonc", "d1", "migrations", "apply", "DB", "--remote");
  run("wrangler.jsonc", "deploy");
} else {
  mkdirSync(".mailroom", { recursive: true, mode: 0o700 });
  const config = ".mailroom/cloud.json";
  const secrets = ".mailroom/production.secrets.json";
  if (!existsSync(config)) {
    const name = "agent-mailroom-" + randomBytes(5).toString("hex");
    writeFileSync(
      config,
      JSON.stringify(
        {
          name,
          main: "../dist/worker.mjs",
          compatibility_date: base.compatibility_date,
          workers_dev: true,
          assets: { ...base.assets, directory: "../dist/web" },
        },
        null,
        2,
      ),
      { flag: "wx" },
    );
  }
  const readConfig = () => JSON.parse(readFileSync(config, "utf8"));
  const initial = readConfig();
  if (
    !/^agent-mailroom-[a-f0-9]{10}$/.test(initial.name) ||
    initial.routes ||
    initial.route
  )
    throw new Error("Not an isolated Agent Mailroom configuration");
  if (!initial.d1_databases?.length) {
    run(
      config,
      "d1",
      "create",
      initial.name + "-db",
      "--binding",
      "DB",
      "--update-config",
    );
  }
  const bound = readConfig();
  const db = bound.d1_databases?.[0];
  if (
    db?.binding !== "DB" ||
    db.database_name !== initial.name + "-db" ||
    !db.database_id
  )
    throw new Error("Missing generated DB binding");
  db.migrations_dir = "../migrations";
  bound.triggers = base.triggers;
  bound.compatibility_flags = [
    ...new Set([...(bound.compatibility_flags ?? []), ...base.compatibility_flags]),
  ];
  writeFileSync(config, JSON.stringify(bound, null, 2));
  if (!existsSync(secrets)) {
    writeFileSync(
      secrets,
      JSON.stringify({ ADMIN_TOKEN: randomBytes(32).toString("hex") }),
      { flag: "wx", mode: 0o600 },
    );
  }
  run(config, "d1", "migrations", "apply", "DB", "--remote");
  run(config, "deploy", "--secrets-file", secrets);
  console.log("Keep .mailroom/ private. Admin token: " + secrets);
  console.log(
    "Create a mailbox in the console, then route exactly that address to " +
      bound.name +
      " in Cloudflare Email Routing.",
  );
}
