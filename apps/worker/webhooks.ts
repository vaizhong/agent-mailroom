import { digest, type Env } from "./auth";

export async function endpoint(env: Env) {
  if (
    !env.WEBHOOK_URL ||
    !env.WEBHOOK_SECRET ||
    env.WEBHOOK_SECRET.length < 32 ||
    env.WEBHOOK_SECRET === env.ADMIN_TOKEN
  )
    return null;
  let url: URL;
  try {
    url = new URL(env.WEBHOOK_URL);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    return null;
  return {
    url,
    secret: env.WEBHOOK_SECRET,
    destination: await digest(url.href),
  };
}

type Delivery = {
  message: string;
  mailbox: string;
  received: number;
  attempts: number;
  destination: string;
};
const encoder = new TextEncoder();
async function post(
  target: NonNullable<Awaited<ReturnType<typeof endpoint>>>,
  row: Delivery,
) {
  const body = JSON.stringify({
    type: "message.received",
    id: row.message,
    mailbox: row.mailbox,
    received: row.received,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(target.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(timestamp + "." + body),
  );
  const hex = Array.from(new Uint8Array(signature), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const response = await fetch(target.url, {
    method: "POST",
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      "X-Mailroom-Timestamp": timestamp,
      "X-Mailroom-Signature": "sha256=" + hex,
      "Idempotency-Key": row.message,
    },
  });
  await response.body?.cancel().catch(() => {});
  return response.status;
}

export async function dispatch(env: Env, message?: string) {
  const target = await endpoint(env);
  if (!target) return;
  const db = env.DB;
  const now = Date.now();
  // Claim a small batch atomically. A stopped worker's lease expires after one minute.
  const filter = message ? " AND message=?" : "";
  const { results } = await db
    .prepare(
      `UPDATE deliveries SET attempts=attempts+1,due=?
    WHERE message IN (SELECT message FROM deliveries WHERE due<=? AND destination=?
    AND EXISTS(SELECT 1 FROM inbound_settings s WHERE s.mailbox=deliveries.mailbox AND s.destination=deliveries.destination)
    ${filter} ORDER BY due LIMIT 5)
    RETURNING message,mailbox,received,attempts,destination`,
    )
    .bind(now + 60000, now, target.destination, ...(message ? [message] : []))
    .all<Delivery>();
  await Promise.all(
    results.map(async (row) => {
      const status = await post(target, row).catch(() => 0);
      const success = status >= 200 && status < 300;
      const retry =
        !success &&
        row.attempts < 5 &&
        (status === 0 || status === 408 || status === 429 || status >= 500);
      const due = retry ? Date.now() + 300000 * 2 ** (row.attempts - 1) : null;
      await db
        .prepare(
          "UPDATE deliveries SET due=?,state=?,status=? WHERE message=? AND attempts=? AND state='pending'",
        )
        .bind(
          due,
          success ? "delivered" : retry ? "pending" : "failed",
          status,
          row.message,
          row.attempts,
        )
        .run();
    }),
  );
}
