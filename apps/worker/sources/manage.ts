import { addressOf, input, Problem, type Env } from "../auth";
import { eligible } from "../task-writes";
import {
  providers,
  type Provider,
  type MailSource,
  type SourceOverview,
} from "../../../packages/core/sources";
import { clients, exchange, gmailProfile, outlookAddress } from "./oauth";
import { withImap } from "./imap";
import { SyncFailure, type Cursor } from "./protocol";
import { configured, seal } from "./vault";
import { acquire, sync } from "./sync";

async function overview(env: Env): Promise<SourceOverview> {
  const [sources, owners] = await env.DB.batch([
    env.DB.prepare(
      `SELECT s.mailbox,s.provider,s.connected,s.synced,s.paused,s.lease_until>? syncing,s.error,
      json_extract(s.cursor,'$.more') more,
      (SELECT count(DISTINCT message) FROM source_receipts r WHERE r.mailbox=s.mailbox AND r.provider=s.provider) imported,
      (SELECT count(*) FROM source_receipts r WHERE r.mailbox=s.mailbox AND r.provider=s.provider AND skipped IS NOT NULL) skipped
      FROM mail_sources s ORDER BY s.mailbox`,
    ).bind(Date.now()),
    env.DB.prepare("SELECT mailbox,agent FROM mailbox_owners"),
  ]);
  return {
    enabled: configured(env),
    demo: env.MAILROOM_DEMO === "1",
    oauth: clients(env),
    sources: (sources.results as unknown as MailSource[]).map((r) => ({
      ...r,
      paused: !!r.paused,
      syncing: !!r.syncing,
      more: !!r.more,
    })),
    owners: Object.fromEntries(
      (owners.results as { mailbox: string; agent: string }[]).map((r) => [
        r.mailbox,
        r.agent,
      ]),
    ),
  };
}

// The audit record belongs to the winning mutation, never a stale update.
async function change(
  db: D1Database,
  writes: D1PreparedStatement[],
  mailbox: string,
  action: string,
  target: string | null = null,
) {
  const results = await db.batch([
    ...writes,
    db
      .prepare(
        `INSERT INTO audit(actor,action,mailbox,target,at)
    SELECT 'admin',?,?,?,? WHERE changes()>0`,
      )
      .bind("source." + action, mailbox, target, Date.now()),
  ]);
  if (!results[writes.length - 1].meta.changes)
    throw new Problem(409, "Mailbox or connection changed");
}

async function verify(
  env: Env,
  mailbox: string,
  provider: Provider,
  data: Record<string, unknown>,
  origin: string,
) {
  const { days, code, verifier } = data;
  if (days !== 0 && days !== 7 && days !== 30)
    throw new Problem(400, "Invalid import window");
  if (typeof code !== "string" || !code || code.length > 4096)
    throw new Problem(400, "Invalid credential");
  const cursor: Cursor = { since: Date.now() - days * 86400000 };
  if (provider === "qq" || provider === "163") {
    const domain = mailbox.split("@")[1];
    const domains =
      provider === "qq" ? ["qq.com", "foxmail.com", "vip.qq.com"] : ["163.com"];
    if (!domains.includes(domain) || !/^[!-~]{6,128}$/.test(code))
      throw new Problem(400, "Invalid mailbox or authorization code");
    await withImap(provider, mailbox, code, async ({ validity, next }) => {
      cursor.imap = { validity, next: days === 0 ? next : 1 };
    });
    return { cursor, credential: code };
  }
  if (
    typeof verifier !== "string" ||
    !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier)
  )
    throw new Problem(400, "Invalid PKCE verifier");
  const token = await exchange(env, provider, { origin, code, verifier });
  let address: string;
  if (provider === "gmail") {
    const profile = await gmailProfile(token.access);
    address = profile.emailAddress;
    cursor.gmail = { history: profile.historyId, initial: days !== 0 };
  } else address = await outlookAddress(token.access);
  if (address?.toLowerCase() !== mailbox)
    throw new Problem(422, "Sign in with the requested primary mailbox");
  return { cursor, credential: token.refresh };
}

async function connectSource(
  env: Env,
  mailbox: string,
  data: Record<string, unknown>,
  origin: string,
) {
  if (
    typeof data.provider !== "string" ||
    !Object.hasOwn(providers, data.provider)
  )
    throw new Problem(400, "Unknown provider");
  const provider = data.provider as Provider;
  const defer = data.defer === true;
  const db = env.DB;
  const existing = await db
    .prepare(
      `SELECT s.provider,s.lease_until FROM mailboxes b
    LEFT JOIN mail_sources s ON b.address=s.mailbox WHERE b.address=?`,
    )
    .bind(mailbox)
    .first<{ provider: Provider | null; lease_until: number | null }>();
  if (
    (existing && data.existing !== true) ||
    (existing?.provider &&
      (existing.provider !== provider ||
        data.reconnect !== true ||
        (existing.lease_until ?? 0) > Date.now()))
  )
    throw new Problem(409, "Check existing mailbox before connecting");
  const verified = await verify(env, mailbox, provider, data, origin).catch(
    (error) => {
      if (error instanceof Problem) throw error;
      if (error instanceof SyncFailure) {
        if (error.reason === "config")
          throw new Problem(503, "Provider is not configured");
        if (error.reason === "credentials")
          throw new Problem(424, "Provider refused access");
        if (error.reason === "throttled")
          throw new Problem(429, "Provider rate limit");
      }
      throw new Problem(502, "Cannot open the remote inbox");
    },
  );
  const secret = await seal(env, { mailbox, provider }, verified.credential);
  const now = Date.now();
  const writes = [];
  if (!existing)
    writes.push(
      db
        .prepare("INSERT INTO mailboxes(address,label,created) VALUES(?,?,?)")
        .bind(mailbox, mailbox.split("@")[0], now),
    );
  if (existing?.provider) {
    writes.push(
      db
        .prepare(
          `UPDATE mail_sources SET secret=?,paused=0,error=NULL,due=?,lease=NULL,lease_until=0
      WHERE mailbox=? AND provider=? AND lease_until<=?`,
        )
        .bind(secret, now, mailbox, provider, now),
    );
  } else
    writes.push(
      db
        .prepare(
          `INSERT INTO mail_sources(mailbox,provider,secret,cursor,connected,due,paused)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(mailbox) DO NOTHING`,
        )
        .bind(
          mailbox,
          provider,
          secret,
          JSON.stringify(verified.cursor),
          now,
          now,
          Number(defer),
        ),
    );
  await change(
    db,
    writes,
    mailbox,
    existing?.provider ? "reconnect" : "connect",
    provider,
  );
  return !existing?.provider && defer;
}

export async function manageSources(
  env: Env,
  request: Request,
  path: string,
  ctx: ExecutionContext,
) {
  if (request.method === "GET" && path === "/admin/sources")
    return overview(env);
  if (request.method !== "POST") throw new Problem(405, "Use POST");
  const data = await input(request);
  const mailbox = addressOf(data.mailbox);
  const db = env.DB;
  const command = path.slice("/admin/sources/".length);
  if (command === "owner") {
    const agent = data.agent;
    if (agent !== null && typeof agent !== "string")
      throw new Problem(400, "Invalid Agent");
    const write =
      agent === null
        ? db.prepare("DELETE FROM mailbox_owners WHERE mailbox=?").bind(mailbox)
        : db
            .prepare(
              `INSERT INTO mailbox_owners(mailbox,agent) SELECT ?2,?3 WHERE ?3 IN (${eligible})
          ON CONFLICT(mailbox) DO UPDATE SET agent=excluded.agent`,
            )
            .bind(Date.now(), mailbox, agent);
    await change(db, [write], mailbox, "owner", agent);
    return { ok: true };
  }
  if (command === "disconnect" || command === "pause") {
    const sql =
      command === "pause"
        ? "UPDATE mail_sources SET paused=1"
        : "DELETE FROM mail_sources";
    await change(
      db,
      [
        db
          .prepare(sql + " WHERE mailbox=? AND lease_until<=?")
          .bind(mailbox, Date.now()),
      ],
      mailbox,
      command,
    );
    return { ok: true };
  }
  if (!configured(env))
    throw new Problem(503, "Mailbox connectors are not configured");
  if (command === "connect") {
    const deferred = await connectSource(
      env,
      mailbox,
      data,
      env.CONSOLE_ORIGIN ?? new URL(request.url).origin,
    );
    if (deferred) return { ok: true };
  } else if (command === "resume") {
    await change(
      db,
      [
        db
          .prepare(
            `UPDATE mail_sources SET paused=0,due=0 WHERE mailbox=? AND paused=1
      AND coalesce(error,'')!='credentials'`,
          )
          .bind(mailbox),
      ],
      mailbox,
      "resume",
    );
  } else if (command !== "sync")
    throw new Problem(404, "Unknown source operation");
  const source = await acquire(db, mailbox);
  if (!source && command === "sync")
    throw new Problem(409, "Source unavailable or busy");
  if (source) ctx.waitUntil(sync(env, source));
  return { ok: true };
}
