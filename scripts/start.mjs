import "./build.mjs";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { localRuntime, deliver } from "./runtime.mjs";

const demo = process.argv.includes("--demo");
const preview = demo && process.argv.includes("--preview");
const trustedDemo = demo && process.argv.includes("--trusted");
const unifiedDemo = trustedDemo || (demo && process.argv.includes("--unified"));
const automationDemo =
  unifiedDemo || (demo && process.argv.includes("--automation"));
const mailboxDemo =
  automationDemo || (demo && process.argv.includes("--mailbox"));
const collaboration =
  mailboxDemo || (demo && process.argv.includes("--collaboration"));
function profile() {
  if (trustedDemo) return { directory: "preview-v26", port: 8826 };
  if (unifiedDemo) return { directory: "preview-v24", port: 8804 };
  if (automationDemo) return { directory: "preview-v23", port: 8803 };
  if (mailboxDemo) return { directory: "preview-v22", port: 8802 };
  if (collaboration) return { directory: "preview-v21", port: 8801 };
  if (preview) return { directory: "preview-v2", port: 8800 };
  return { directory: demo ? "demo" : "local", port: 8797 };
}
const local = profile();
const port = Number(process.env.PORT || local.port);
const storage = resolve(".mailroom", local.directory);
await mkdir(storage, { recursive: true, mode: 0o700 });
const secret = storage + "/admin-token";
if (!existsSync(secret))
  await writeFile(secret, randomBytes(32).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
const { mf, origin, db, token } = await localRuntime({
  demo,
  persist: storage + "/data",
  ...(!demo
    ? {
        sourceBindings: {
          CONSOLE_ORIGIN: "http://127.0.0.1:" + port,
          ...Object.fromEntries(
            [
              "MAILROOM_SOURCE_KEY",
              "GOOGLE_CLIENT_ID",
              "GOOGLE_CLIENT_SECRET",
              "GOOGLE_MCP_CLIENT_ID",
              "GOOGLE_MCP_CLIENT_SECRET",
              "MICROSOFT_CLIENT_ID",
              "MICROSOFT_CLIENT_SECRET",
            ]
              .filter((k) => process.env[k])
              .map((k) => [k, process.env[k]]),
          ),
        },
        webhookUrl: process.env.WEBHOOK_URL,
        webhookSecret: process.env.WEBHOOK_SECRET,
      }
    : {}),
  token: (await readFile(secret, "utf8")).trim(),
});
setInterval(async () => {
  try {
    const response = await fetch(
      origin +
        "/cdn-cgi/handler/scheduled?cron=" +
        encodeURIComponent("* * * * *"),
    );
    if (!response.ok) console.error("Scheduled work failed", response.status);
  } catch {
    console.error("Local scheduler unavailable");
  }
}, 60000).unref();
if (demo) {
  const seed = [
    [
      "support",
      "Customer support",
      "Question about delivery",
      "<h2>Shipping estimate</h2><p>Can the studio ship two sample kits by Friday?</p><p>Thank you,<br>Will</p>",
      "will@example.test",
    ],
    [
      "finance",
      "Finance",
      "December statement",
      "<h2>Studio plan</h2><p>Thank you for your subscription.</p><ul><li>Plan: Studio</li><li>Seats: 4</li></ul>",
      "billing@example.test",
    ],
    [
      "support",
      "Customer support",
      "Design feedback",
      "<h2>Workspace notes</h2><p>We love the new <strong>shared inbox</strong>. Is a weekly summary on the roadmap?</p>",
      "lily@example.test",
    ],
  ];
  for (const [local, label, subject, html, from] of seed) {
    const box = local + "@example.test";
    await db
      .prepare("INSERT OR IGNORE INTO mailboxes VALUES(?,?,?)")
      .bind(box, label, Date.now())
      .run();
    await deliver(origin, box, subject, html, from);
  }
  // The extra sample only belongs to the synthetic inbox in demo mode.
  const sample = "support@example.test";
  const created = await db
    .prepare(
      "INSERT INTO inbound_settings(mailbox,attachments) VALUES(?,1) ON CONFLICT(mailbox) DO NOTHING RETURNING mailbox",
    )
    .bind(sample)
    .first();
  if (created) {
    await deliver(
      origin,
      sample,
      "Feedback notes",
      "<p>Here are the comments from our team.</p>",
      "team@example.test",
      sample,
      "Please add weekly summaries and keyboard shortcuts.",
    );
    await db
      .prepare("UPDATE inbound_settings SET attachments=0 WHERE mailbox=?")
      .bind(sample)
      .run();
  }
  const { seedDrafts } = await import("./demo-outbox.mjs");
  await seedDrafts({ db, origin, token }, sample);
  // Preserve existing demo data and rules when upgrading an older local instance.
  const freshDemo = !preview && !collaboration && !!created;
  if (collaboration || freshDemo) {
    const { seedTasks } = await import("./demo-tasks.mjs");
    await seedTasks({ origin, token }, sample);
    if (mailboxDemo || freshDemo) {
      const { seedMailbox } = await import("./demo-mailbox.mjs");
      await seedMailbox({ origin, token, db }, sample);
      if (automationDemo || freshDemo) {
        const { seedAutomation } = await import("./demo-automation.mjs");
        await seedAutomation({ origin, token }, sample);
        if (unifiedDemo && created) {
          const { seedUnified } = await import("./demo-unified.mjs");
          await seedUnified({ origin, token }, sample);
          if (trustedDemo) {
            const { seedTrusted } = await import("./demo-trusted.mjs");
            await seedTrusted({ origin, token });
          }
        }
      }
    }
  }
}
const assets = new Map();
for (const [path, file, type] of [
  ["/", "index.html", "text/html"],
  ["/app.js", "app.js", "text/javascript"],
  ["/app.css", "app.css", "text/css"],
  ["/assets/fonts/manrope.woff2", "assets/fonts/manrope.woff2", "font/woff2"],
  [
    "/assets/fonts/manrope-OFL.txt",
    "assets/fonts/manrope-OFL.txt",
    "text/plain",
  ],
  ["/assets/mark.svg", "assets/mark.svg", "image/svg+xml"],
  ["/assets/sky.webp", "assets/sky.webp", "image/webp"],
  ["/oauth", "oauth.html", "text/html"],
  ["/oauth.js", "oauth.js", "text/javascript"],
]) {
  assets.set(path, { type, content: await readFile("dist/web/" + file) });
}
const headers = Object.fromEntries(
  (await readFile("dist/web/_headers", "utf8"))
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const i = line.indexOf(":");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
);
const host = process.env.MAILROOM_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1";
const app = createServer(async (req, res) => {
  try {
    const page = assets.get(req.url.split("?")[0]);
    if (page) {
      res.writeHead(200, {
        ...headers,
        "Content-Type": page.type.startsWith("text/")
          ? page.type + "; charset=utf-8"
          : page.type,
      });
      res.end(page.content);
      return;
    }
    const url = new URL(req.url, origin);
    if (url.origin !== origin || !url.pathname.startsWith("/v1/")) {
      res.writeHead(404);
      res.end();
      return;
    }
    const response = await fetch(url, {
      method: req.method,
      headers: {
        authorization: req.headers.authorization || "",
        "content-type": req.headers["content-type"] || "",
      },
      body: req.method === "POST" ? req : undefined,
      duplex: "half",
      redirect: "error",
    });
    res.writeHead(response.status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(await response.text());
  } catch {
    res.writeHead(500);
    res.end();
  }
});
app.listen(port, host, () =>
  console.log(
    "Agent Mailroom http://127.0.0.1:" + port + "\nAdmin token file: " + secret,
  ),
);
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, async () => {
    app.close();
    await mf.dispose();
  });
