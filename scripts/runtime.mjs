import { Miniflare } from "miniflare";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

// Local runtime uses only generated data and a local D1 emulator.
export async function localRuntime({
  persist,
  scriptPath = resolve("dist/worker.mjs"),
  webhookUrl,
  webhookSecret,
  outboundService,
  sourceBindings = {},
  demo = false,
  mockSender,
  mockAutoReply = false,
  token = randomBytes(32).toString("hex"),
} = {}) {
  const mf = new Miniflare({
    modules: true,
    unsafeTriggerHandlers: true,
    scriptPath,
    modulesRoot: resolve("dist"),
    compatibilityDate: "2026-05-15",
    host: "127.0.0.1",
    port: 0,
    bindings: {
      ...sourceBindings,
      ADMIN_TOKEN: token,
      ...(demo ? { MAILROOM_DEMO: "1" } : {}),
      ...(outboundService && mockSender
        ? { RESEND_API_KEY: "synthetic-test-only", OUTBOUND_FROM: mockSender }
        : {}),
      ...(mockAutoReply && outboundService && mockSender
        ? { AUTO_REPLY_FROM: mockSender }
        : {}),
      ...(webhookUrl && webhookSecret
        ? { WEBHOOK_URL: webhookUrl, WEBHOOK_SECRET: webhookSecret }
        : {}),
    },
    outboundService,
    d1Databases: ["DB"],
    d1Persist: persist ?? false,
  });
  try {
    const db = await mf.getD1Database("DB");
    await db
      .prepare(
        "CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY)",
      )
      .run();
    for (const name of (await readdir("migrations"))
      .filter((s) => s.endsWith(".sql"))
      .sort()) {
      if (
        await db
          .prepare("SELECT 1 FROM local_migrations WHERE name=?")
          .bind(name)
          .first()
      )
        continue;
      const sql = await readFile("migrations/" + name, "utf8");
      await db.batch([
        ...sql
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => db.prepare(s)),
        db.prepare("INSERT INTO local_migrations VALUES(?)").bind(name),
      ]);
    }
    const origin = (await mf.ready).origin;
    return { mf, origin, db, token };
  } catch (err) {
    await mf.dispose();
    throw err;
  }
}

export async function deliver(
  origin,
  to,
  subject,
  html,
  from = "team@example.test",
  visible = to,
  attachment,
) {
  const htmlPart = [
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html).toString("base64"),
  ];
  const raw = [
    "From: " + from,
    "To: " + visible,
    "Subject: " + subject,
    "Message-ID: <local-" +
      Buffer.from(subject).toString("hex") +
      "@example.test>",
    "MIME-Version: 1.0",
    ...(attachment
      ? [
          'Content-Type: multipart/mixed; boundary="mailroom-example"',
          "",
          "--mailroom-example",
          ...htmlPart,
          "--mailroom-example",
          "Content-Type: text/plain; charset=utf-8",
          'Content-Disposition: attachment; filename="feedback.txt"',
          "Content-Transfer-Encoding: base64",
          "",
          Buffer.from(attachment).toString("base64"),
          "--mailroom-example--",
        ]
      : htmlPart),
    "",
  ].join("\r\n");
  const response = await fetch(
    origin + "/cdn-cgi/handler/email?" + new URLSearchParams({ from, to }),
    { method: "POST", body: raw },
  );
  if (!response.ok)
    throw new Error("Local email failed: " + (await response.text()));
  return response.text();
}
