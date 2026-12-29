import {
  automationConfig,
  type AutomationSettings,
  type AutomationRun,
  type RunPage,
} from "../../../packages/core/automation";
import { addressOf, input, Problem, recipientOf, type Env } from "../auth";
import { effective } from "../drafts";
import { autoReplyMode } from "../resend";
import { eligible } from "../task-writes";

// A pending handoff changes the meaning of task_complete. Invalidate any copy
// read before cancellation in the same batch, so a stale agent cannot close it.
function cancelWaiting(
  db: D1Database,
  mailbox: string,
  now: number,
  filter: string,
  ...params: string[]
) {
  const where = "mailbox=?2 AND flow='waiting' AND " + filter;
  const args = [now, mailbox, ...params];
  return [
    db
      .prepare(
        `UPDATE tasks SET revision=?${args.length + 1},updated=?1
      WHERE mailbox=?2 AND message IN (SELECT message FROM automation_runs WHERE ${where})`,
      )
      .bind(...args, crypto.randomUUID()),
    db
      .prepare(
        `UPDATE automation_runs SET finished=?1,flow='cancelled' WHERE ${where}`,
      )
      .bind(...args),
  ];
}

async function settings(
  env: Env,
  mailbox: string,
): Promise<AutomationSettings> {
  const row = await env.DB.prepare(
    `SELECT s.enabled, s.rules, s.revision,
       (SELECT count(*) FROM automation_runs WHERE mailbox=b.address AND flow='waiting') waiting
     FROM mailboxes b LEFT JOIN automation_settings s ON s.mailbox=b.address
     WHERE b.address=?`,
  )
    .bind(mailbox)
    .first<{
      enabled: number | null;
      rules: string | null;
      revision: string | null;
      waiting: number;
    }>();
  if (!row) throw new Problem(404, "Unknown mailbox");
  return {
    enabled: !!row.enabled,
    revision: row.revision,
    rules: JSON.parse(row.rules ?? "[]"),
    mode: autoReplyMode(env, mailbox),
    waiting: row.waiting,
  };
}

async function save(env: Env, mailbox: string, request: Request) {
  const { confirmMode, ...data } = await input(request);
  const parsed = automationConfig.safeParse(data);
  if (!parsed.success) throw new Problem(400, "Invalid automation config");
  const { enabled, rules, revision } = parsed.data;
  const current = await settings(env, mailbox);
  if (revision !== current.revision)
    throw new Problem(409, "Automation changed");

  const agents = new Set<string>();
  for (const r of rules) {
    if (r.match.sender) {
      const address = recipientOf(r.match.sender);
      if (!address || (r.reply && address.toLowerCase() === mailbox))
        throw new Problem(400, "Invalid automation sender");
      r.match.sender = address;
    }
    if (!enabled || !r.enabled) continue;
    if (
      r.reply &&
      (confirmMode !== current.mode || r.reply.mode !== current.mode)
    )
      throw new Problem(412, "Confirm the current automatic delivery mode");
    if (r.task?.owner) agents.add(r.task.owner);
    if (r.task?.next?.agent) agents.add(r.task.next.agent);
  }
  const db = env.DB;
  const now = Date.now();
  if (agents.size) {
    const { results } = await db
      .prepare(eligible + " AND a.id IN (SELECT value FROM json_each(?3))")
      .bind(now, mailbox, JSON.stringify([...agents]))
      .all();
    if (results.length !== agents.size)
      throw new Problem(422, "Unavailable workflow agent");
  }

  // Paused or changed rules must not leave a hidden timer or an old handoff active.
  const retained = enabled
    ? rules
        .filter(
          (r) =>
            r.enabled &&
            current.rules.some(
              (old) =>
                old.name === r.name &&
                JSON.stringify(old) === JSON.stringify(r),
            ),
        )
        .map((r) => r.name)
    : [];
  const next = crypto.randomUUID();
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO automation_settings(mailbox,enabled,rules,revision) VALUES(?,?,?,?)
       ON CONFLICT(mailbox) DO UPDATE SET enabled=excluded.enabled,rules=excluded.rules,revision=excluded.revision
       WHERE automation_settings.revision=?`,
      )
      .bind(mailbox, Number(enabled), JSON.stringify(rules), next, revision),
    ...cancelWaiting(
      db,
      mailbox,
      now,
      `rule NOT IN (SELECT value FROM json_each(?3))
       AND EXISTS(SELECT 1 FROM automation_settings WHERE mailbox=?2 AND revision=?4)`,
      JSON.stringify(retained),
      next,
    ),
    db
      .prepare(
        `INSERT INTO audit(actor,action,mailbox,target,at)
       SELECT 'admin',?,mailbox,revision,? FROM automation_settings WHERE mailbox=? AND revision=?`,
      )
      .bind(
        enabled ? "automation.save" : "automation.pause",
        now,
        mailbox,
        next,
      ),
  ]);
  if (!saved.meta.changes) throw new Problem(409, "Automation changed");
  return settings(env, mailbox);
}

async function runs(
  db: D1Database,
  mailbox: string,
  query: URLSearchParams,
): Promise<RunPage> {
  const before = query.get("before");
  const view = query.get("view") ?? "all";
  if (view !== "waiting" && view !== "all")
    throw new Problem(400, "Invalid view");
  const waiting = view === "waiting";
  if (
    before !== null &&
    (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(+before))
  )
    throw new Problem(400, "Invalid cursor");
  const { results } = await db
    .prepare(
      `SELECT r.seq,r.id,r.message,r.rule,m.subject,r.created,r.label,r.starred,r.category,
      first.name firstOwner,r.assigned,second.name nextOwner,r.due,r.flow,r.finished,r.skipped,
      ${effective} reply
     FROM automation_runs r JOIN messages m ON m.id=r.message
     LEFT JOIN agents first ON first.id=r.first_owner LEFT JOIN agents second ON second.id=r.next_owner
     LEFT JOIN outbox o ON o.id=r.id LEFT JOIN agents a ON a.id=o.agent
     WHERE r.mailbox=?2 AND r.seq<?3 ${waiting ? "AND r.flow='waiting'" : ""}
     ORDER BY r.seq DESC LIMIT 26`,
    )
    .bind(
      Date.now(),
      mailbox,
      before ? Number(before) : Number.MAX_SAFE_INTEGER,
    )
    .all<AutomationRun>();
  return {
    items: results
      .slice(0, 25)
      .map((r) => ({ ...r, assigned: !!r.assigned, starred: !!r.starred })),
    next: results.length > 25 ? results[24].seq : null,
  };
}

async function cancel(db: D1Database, mailbox: string, id: string) {
  const now = Date.now();
  const [, updated] = await db.batch([
    ...cancelWaiting(db, mailbox, now, "id=?3", id),
    db
      .prepare(
        `INSERT INTO audit(actor,action,mailbox,target,at)
      SELECT 'admin','automation.cancel',?,?,? WHERE changes()>0`,
      )
      .bind(mailbox, id, now),
  ]);
  if (!updated.meta.changes) throw new Problem(409, "No pending transition");
  return { cancelled: true };
}

export async function automation(env: Env, request: Request, path: string) {
  const query = new URL(request.url).searchParams;
  const mailbox = addressOf(query.get("mailbox"));
  if (path === "/admin/automation") {
    if (request.method === "GET") return settings(env, mailbox);
    if (request.method === "POST") return save(env, mailbox, request);
  }
  if (path === "/admin/automation/runs" && request.method === "GET")
    return runs(env.DB, mailbox, query);
  const id = path.match(
    /^\/admin\/automation\/runs\/([a-f0-9-]{36})\/cancel$/,
  )?.[1];
  if (id && request.method === "POST") return cancel(env.DB, mailbox, id);
  throw new Problem(404, "Unknown automation operation");
}
