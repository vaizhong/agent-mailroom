import { addressOf, input, audit, Problem, type Actor } from "./auth";
import { label, rules } from "./classification";
import type { Task, TaskPage, TaskEvent } from "../../packages/core/tasks";
import { effective } from "./drafts";
import { record, eligible, enqueue } from "./task-writes";
import { noReview } from "./review-lock";

// Retain the attribution of completed work. An expired owner's unfinished tasks
// become available immediately, without a cron job or a write on every read.
const available = `(t.owner IS NULL OR t.owner NOT IN (${eligible}))`;
const queue = `WITH queue AS (
  SELECT t.seq,t.message id,t.mailbox,t.category,t.updated,t.revision,
  CASE WHEN t.completed IS NOT NULL THEN 'done' WHEN ${available} THEN 'open' ELSE 'working' END state,
  t.owner AS assigned FROM tasks t WHERE t.mailbox=?2
) SELECT q.seq,q.id,q.mailbox,q.category,q.updated,q.revision,q.state,
  a.id owner,a.name ownerName,m.subject,m.sender,m.received,
  r.flow,CASE WHEN r.flow='waiting' THEN r.due END due,
  CASE WHEN r.flow='waiting' THEN next.name END nextOwner,
  coalesce((SELECT note FROM task_events WHERE message=q.id AND note<>'' ORDER BY seq DESC LIMIT 1),'') note
  FROM queue q JOIN messages m ON m.id=q.id LEFT JOIN agents a ON a.id=q.assigned AND q.state!='open'
  LEFT JOIN automation_runs r ON r.message=q.id LEFT JOIN agents next ON next.id=r.next_owner`;

async function list(
  db: D1Database,
  actor: Actor,
  mailbox: string,
  params: URLSearchParams,
): Promise<TaskPage> {
  const view = params.get("view") ?? "all",
    category = params.get("category"),
    before = params.get("before");
  const where = ["1=1"],
    values: (string | number)[] = [Date.now(), mailbox];
  if (view === "mine" && actor.scope !== "admin") {
    where.push("q.state='working' AND q.assigned=?");
    values.push(actor.id);
  } else if (view === "reminded") {
    where.push("r.flow='reminded' AND q.state!='done'");
  } else if (view === "open" || view === "working" || view === "done") {
    where.push("q.state=?");
    values.push(view);
  } else if (view !== "all") throw new Problem(400, "Invalid task view");
  if (category) {
    where.push("q.category=?");
    values.push(label(category));
  }
  if (before !== null) {
    if (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(+before))
      throw new Problem(400, "Invalid cursor");
    where.push("q.seq<?");
    values.push(+before);
  }
  const { results } = await db
    .prepare(
      queue + " WHERE " + where.join(" AND ") + " ORDER BY q.seq DESC LIMIT 26",
    )
    .bind(...values)
    .all<Task>();
  return {
    items: results.slice(0, 25),
    next: results.length > 25 ? results[24].seq : null,
  };
}

async function change(
  db: D1Database,
  actor: Actor,
  mailbox: string,
  id: string,
  data: Record<string, unknown>,
) {
  const admin = actor.scope === "admin";
  const { action, revision, note = "" } = data;
  if (
    typeof action !== "string" ||
    !(
      admin
        ? ["assign", "release", "complete", "reopen", "create"]
        : ["claim", "release", "complete"]
    ).includes(action)
  )
    throw new Problem(403, "Task operation not permitted");
  if (typeof note !== "string" || note.length > 500)
    throw new Problem(400, "Invalid note");
  const now = Date.now();
  if (action === "create") {
    const [created] = await db.batch(
      enqueue(db, mailbox, id, label(data.category), now, "admin"),
    );
    if (!created.meta.changes)
      throw new Problem(
        409,
        "Message unavailable, already queued or under review",
      );
    return;
  }
  if (typeof revision !== "string") throw new Problem(400, "Revision required");
  const next = crypto.randomUUID();
  const args: (number | string)[] = [now, mailbox, id, revision, next];
  const where = [
    "t.mailbox=?2",
    "t.message=?3",
    "t.revision=?4",
    action === "reopen" ? "t.completed IS NOT NULL" : "t.completed IS NULL",
    noReview("?3", "?1"),
  ];
  if (!admin) {
    args.push(actor.id);
    where.push(
      `?6 IN (${eligible})`,
      action === "claim" ? available : "t.owner=?6",
    );
  }
  const handoff =
    !admin && action === "complete"
      ? await db
          .prepare(
            `SELECT next_owner FROM automation_runs WHERE mailbox=? AND message=? AND flow='waiting'
     AND due IS NULL AND next_owner!=?`,
          )
          .bind(mailbox, id, actor.id)
          .first<string>("next_owner")
      : null;
  let owner = "NULL";
  if (handoff) {
    args.push(handoff);
    where.push(
      `?7 IN (${eligible})`,
      `EXISTS(SELECT 1 FROM automation_runs
      WHERE message=?3 AND next_owner=?7 AND flow='waiting' AND due IS NULL)`,
    );
    owner = "?7";
  } else if (action === "assign") {
    if (typeof data.owner !== "string")
      throw new Problem(400, "Select an agent");
    args.push(data.owner);
    where.push(`?6 IN (${eligible})`, "t.owner IS NOT ?6");
    owner = "?6";
  } else if (action === "claim") {
    // A reserved second agent cannot take the first step of a two-agent handoff.
    where.push(`NOT EXISTS(SELECT 1 FROM automation_runs
      WHERE message=?3 AND flow='waiting' AND due IS NULL AND next_owner=?6)`);
    owner = "?6";
  } else if (action === "complete")
    owner = admin
      ? `CASE WHEN ${available} THEN NULL ELSE t.owner END`
      : "t.owner";
  else if (action === "release") where.push("t.owner IS NOT NULL");
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE tasks AS t SET owner=${owner},completed=${action === "complete" && !handoff ? "?1" : "NULL"},updated=?1,revision=?5 WHERE ${where.join(" AND ")}`,
      )
      .bind(...args),
    ...record(
      db,
      id,
      next,
      actor.id,
      handoff ? "handoff" : action,
      note.trim(),
    ),
    ...(action === "claim"
      ? []
      : [
          db
            .prepare(
              `UPDATE automation_runs SET flow=?,finished=? WHERE message=? AND flow='waiting'
        AND EXISTS(SELECT 1 FROM tasks WHERE message=? AND revision=?)`,
            )
            .bind(handoff ? "handed_off" : "cancelled", now, id, id, next),
        ]),
  ]);
  if (!changed.meta.changes)
    throw new Problem(
      409,
      action === "claim"
        ? "Task unavailable for claim or agent reserved for the next step"
        : "Task changed, draft in review or agent unavailable",
    );
}

export async function tasks(
  db: D1Database,
  actor: Actor,
  request: Request,
  path: string,
) {
  const params = new URL(request.url).searchParams;
  const mailbox = addressOf(params.get("mailbox"));
  if (
    !actor.tasks ||
    (actor.scope !== "admin" &&
      !(await db
        .prepare("SELECT 1 FROM agent_grants WHERE agent=? AND mailbox=?")
        .bind(actor.id, mailbox)
        .first()))
  )
    throw new Problem(403, "Task access denied");
  if (path === "/tasks/rules") return rules(db, actor, mailbox, request);
  if (path === "/tasks" && request.method === "GET") {
    const page = await list(db, actor, mailbox, params);
    if (actor.scope !== "admin")
      await audit(db, actor, "task.list", mailbox).run();
    return page;
  }
  const id = path.match(/^\/tasks\/([a-f0-9]{64})$/)?.[1];
  if (!id) throw new Problem(404, "Unknown task");
  if (request.method === "POST")
    await change(db, actor, mailbox, id, await input(request));
  else if (request.method !== "GET")
    throw new Problem(405, "Unsupported operation");
  const task = await db
    .prepare(queue + " WHERE q.id=?3")
    .bind(Date.now(), mailbox, id)
    .first<Task>();
  if (!task) throw new Problem(404, "Unknown task");
  if (request.method === "POST") return task;
  const { results } = await db
    .prepare(
      `SELECT coalesce(a.name,e.actor) actor,e.action,b.name owner,e.note,e.at
    FROM task_events e LEFT JOIN agents a ON a.id=e.actor LEFT JOIN agents b ON b.id=e.owner
    WHERE e.message=? ORDER BY e.seq DESC LIMIT 30`,
    )
    .bind(id)
    .all<TaskEvent>();
  if (actor.scope !== "admin")
    await audit(db, actor, "task.read", mailbox, id).run();
  const pending =
    actor.scope === "admin"
      ? await db
          .prepare(
            `SELECT o.id FROM outbox o JOIN agents a ON a.id=o.agent WHERE o.mailbox=?2 AND o.parent=?3 AND ${effective}='pending' ORDER BY o.seq DESC LIMIT 1`,
          )
          .bind(Date.now(), mailbox, id)
          .first<string>("id")
      : undefined;
  return { task, events: results, pending };
}
