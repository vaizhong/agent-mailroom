import { addressOf, input, Problem, type Env } from "../auth";
import { eligible } from "../task-writes";
import {
  providers,
  workspaceDomain,
  imapDomains,
  type Provider,
  type MailSource,
  type SourceOverview,
} from "../../../packages/core/sources";
import { removeGoogle } from "../google/purge";
import { clients, exchange, inspectInbox, googleClient } from "./oauth";
import { withImap } from "./imap";
import { SyncFailure, type Cursor } from "./protocol";
import { configured, seal } from "./vault";
import { acquire } from "./connection";
import { consoleOrigin, diagnostics, probe } from "./diagnostics";
import { sync } from "./sync";

async function overview(env: Env, request: Request): Promise<SourceOverview> {
  const [sources, owners] = await env.DB.batch([
    env.DB.prepare(
      `SELECT s.mailbox,s.provider,s.google_internal googleInternal,s.connected,s.synced,s.paused,s.lease_until>?1 syncing,s.error,s.attempted,s.failures,s.due,
      CASE WHEN s.blocked_until>?1 THEN s.blocked_until END retryAfter,
      json_extract(s.cursor,'$.more') more,
      (SELECT count(DISTINCT message) FROM source_receipts r WHERE r.mailbox=s.mailbox AND r.provider=s.provider) imported,
      (SELECT count(*) FROM source_receipts r WHERE r.mailbox=s.mailbox AND r.provider=s.provider AND skipped IS NOT NULL) skipped
      FROM mail_sources s ORDER BY s.mailbox`,
    ).bind(Date.now()),
    env.DB.prepare("SELECT mailbox,agent FROM mailbox_owners"),
  ]);
  const origin = consoleOrigin(env, request);
  return {
    callback: origin && origin + "/oauth",
    enabled: configured(env),
    demo: env.MAILROOM_DEMO === "1",
    oauth: clients(env),
    googleMcp: googleClient(env),
    sources: (sources.results as unknown as MailSource[]).map((r) => ({
      ...r,
      googleInternal: r.provider === "gmail" ? !!r.googleInternal : undefined,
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
  origin: string | null,
) {
  const { days, code, verifier } = data;
  if (days !== 0 && days !== 7 && days !== 30)
    throw new Problem(400, "Invalid import window");
  if (typeof code !== "string" || !code || code.length > 4096)
    throw new Problem(400, "Invalid credential");
  const cursor: Cursor = { since: Date.now() - days * 86400000 };
  if (provider === "qq" || provider === "163") {
    const domain = mailbox.split("@")[1];
    const domains = imapDomains[provider];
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
  if (!origin) throw new SyncFailure("config");
  const token = await exchange(env, provider, { origin, code, verifier });
  const { address, history } = await inspectInbox(provider, token.access);
  if (history) cursor.gmail = { history, initial: days !== 0 };
  if (address.toLowerCase() !== mailbox)
    throw new Problem(422, "Sign in with the requested primary mailbox");
  return { cursor, credential: token.refresh };
}

async function connectSource(
  env: Env,
  mailbox: string,
  data: Record<string, unknown>,
  origin: string | null,
) {
  if (
    typeof data.provider !== "string" ||
    !Object.hasOwn(providers, data.provider)
  )
    throw new Problem(400, "Unknown provider");
  const provider = data.provider as Provider;
  const internal = data.internalDomain !== undefined;
  if (
    internal &&
    (provider !== "gmail" || data.internalDomain !== workspaceDomain(mailbox))
  )
    throw new Problem(
      400,
      "An eligible Workspace domain and admin attestation are required",
    );
  const db = env.DB;
  const existing = await db
    .prepare(
      `SELECT s.provider,s.lease_until,s.paused,s.error,s.blocked_until FROM mailboxes b
    LEFT JOIN mail_sources s ON b.address=s.mailbox WHERE b.address=?`,
    )
    .bind(mailbox)
    .first<{
      provider: Provider | null;
      lease_until: number | null;
      paused: number | null;
      error: string | null;
      blocked_until: number | null;
    }>();
  const defer =
    data.defer === true ||
    (!!existing?.paused && existing.error !== "credentials");
  if (
    (existing && data.existing !== true) ||
    (existing?.provider &&
      (existing.provider !== provider ||
        data.reconnect !== true ||
        (existing.lease_until ?? 0) > Date.now()))
  )
    throw new Problem(409, "Check existing mailbox before connecting");
  if ((existing?.blocked_until ?? 0) > Date.now())
    throw new Problem(429, "Wait for the provider retry window");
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
          `UPDATE mail_sources SET secret=?,paused=?,google_internal=?,error=NULL,failures=0,blocked_until=NULL,due=?,lease=NULL,lease_until=0
      WHERE mailbox=? AND provider=? AND lease_until<=? AND coalesce(blocked_until,0)<=?`,
        )
        .bind(
          secret,
          Number(defer),
          Number(internal),
          now,
          mailbox,
          provider,
          now,
          now,
        ),
    );
  } else
    writes.push(
      db
        .prepare(
          `INSERT INTO mail_sources(mailbox,provider,secret,cursor,connected,due,paused,google_internal)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(mailbox) DO NOTHING`,
        )
        .bind(
          mailbox,
          provider,
          secret,
          JSON.stringify(verified.cursor),
          now,
          now,
          Number(defer),
          Number(internal),
        ),
    );
  await change(
    db,
    writes,
    mailbox,
    existing?.provider ? "reconnect" : "connect",
    internal ? "gmail.internal" : provider,
  );
  return defer;
}

export async function manageSources(
  env: Env,
  request: Request,
  path: string,
  ctx: ExecutionContext,
) {
  if (request.method === "GET" && path === "/admin/sources")
    return overview(env, request);
  if (request.method === "GET" && path === "/admin/sources/diagnostics")
    return diagnostics(env, request);
  if (request.method !== "POST") throw new Problem(405, "Use POST");
  const data = await input(request);
  const mailbox = addressOf(data.mailbox);
  const db = env.DB;
  const command = path.slice("/admin/sources/".length);
  if (command === "remove-google") return removeGoogle(db, mailbox, data);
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
          .prepare(
            sql +
              " WHERE mailbox=? AND lease_until<=?" +
              (command === "disconnect" ? " AND provider<>'gmail'" : ""),
          )
          .bind(mailbox, Date.now()),
      ],
      mailbox,
      command,
    );
    return { ok: true };
  }
  if (!configured(env))
    throw new Problem(503, "Mailbox connectors are not configured");
  if (command === "check") {
    const source = await acquire(db, mailbox, "check");
    return probe(env, source!);
  }
  if (command === "connect") {
    const deferred = await connectSource(
      env,
      mailbox,
      data,
      consoleOrigin(env, request),
    );
    if (deferred) return { ok: true, deferred };
  } else if (command === "resume") {
    await change(
      db,
      [
        db
          .prepare(
            `UPDATE mail_sources SET paused=0,due=MAX(?1,coalesce(blocked_until,0)) WHERE mailbox=?2 AND paused=1
      AND lease_until<=?1 AND coalesce(error,'')!='credentials'`,
          )
          .bind(Date.now(), mailbox),
      ],
      mailbox,
      "resume",
    );
  } else if (command !== "sync")
    throw new Problem(404, "Unknown source operation");
  const source = await acquire(
    db,
    mailbox,
    command === "sync" ? "sync" : "scheduled",
  );
  if (source) ctx.waitUntil(sync(env, source));
  return { ok: true };
}
