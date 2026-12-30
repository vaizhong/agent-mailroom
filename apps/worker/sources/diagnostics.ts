import type { Env } from "../auth";
import { eligibleFor } from "../task-writes";
import type {
  SourceCheck,
  SourceDiagnostics,
} from "../../../packages/core/sources";
import { accessToken, failConnection, release } from "./connection";
import { withImap } from "./imap";
import { inspectInbox, googleClient } from "./oauth";
import { SyncFailure, type Connection } from "./protocol";
import { configured, keyStatus, unseal } from "./vault";

export function consoleOrigin(env: Env, request: Request) {
  const url = URL.parse(env.CONSOLE_ORIGIN ?? request.url);
  if (
    !url ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      ))
  )
    return null;
  return url.origin;
}

export async function diagnostics(
  env: Env,
  request: Request,
): Promise<SourceDiagnostics> {
  const now = Date.now();
  const [scheduler, owners] = await env.DB.batch([
    env.DB.prepare(
      `SELECT
        (SELECT last_tick FROM source_scheduler WHERE id=1) lastTick,
        count(*) pending, count(CASE WHEN due<=?2 THEN 1 END) overdue
      FROM mail_sources WHERE paused=0 AND lease_until<=?1 AND due<=?1`,
    ).bind(now, now - 3 * 60000),
    env.DB.prepare(
      `SELECT m.mailbox FROM mailbox_owners m
      WHERE m.agent NOT IN (${eligibleFor("m.mailbox")}) ORDER BY m.mailbox`,
    ).bind(now),
  ]);
  const origin = consoleOrigin(env, request);
  const enabled = configured(env);
  const cloud = (names: (keyof Env)[]) => {
    const missing = names.filter((name) => !env[name]);
    return { ready: enabled && !!origin && missing.length === 0, missing };
  };
  return {
    demo: env.MAILROOM_DEMO === "1",
    googleMcpReady: enabled && !!origin && !!googleClient(env),
    key: keyStatus(env),
    callback: origin && origin + "/oauth",
    providers: {
      gmail: cloud(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]),
      outlook: cloud(["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]),
      qq: { ready: enabled, missing: [] },
      "163": { ready: enabled, missing: [] },
    },
    scheduler: scheduler.results[0] as SourceDiagnostics["scheduler"],
    invalidOwners: (owners.results as { mailbox: string }[]).map(
      (row) => row.mailbox,
    ),
  };
}

// No cursor advancement, body downloads, local mail writes or task creation.
// Only refresh-token rotation and provider-enforced restrictions are persisted.
export async function probe(
  env: Env,
  source: Connection,
): Promise<SourceCheck> {
  try {
    const { provider, mailbox } = source;
    const secret = await unseal(env, source);
    if (provider === "qq" || provider === "163") {
      await withImap(provider, mailbox, secret, async () => {});
    } else {
      const access = await accessToken(env, source, provider, secret);
      const { address } = await inspectInbox(provider, access);
      if (address.toLowerCase() !== mailbox)
        throw new SyncFailure("credentials");
    }
    await release(env.DB, source);
    return { ok: true, checkedAt: Date.now() };
  } catch (error) {
    return {
      ok: false,
      error: await failConnection(env.DB, source, error, true),
    };
  }
}
