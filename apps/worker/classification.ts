import { Problem, type Actor, input } from "./auth";
import type { TaskRule, TaskSettings } from "../../packages/core/tasks";

export function label(value: unknown, max = 32) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x1f]/.test(value)
  )
    throw new Problem(400, "Invalid task label or keyword");
  return value.trim();
}

export function classify(
  rules: TaskRule[],
  mail: { sender: string; subject: string },
) {
  const fields = {
    subject: mail.subject.toLowerCase(),
    sender: mail.sender.toLowerCase(),
  };
  return (
    rules.find((r) => fields[r.field].includes(r.contains.toLowerCase()))
      ?.category ?? "未分类"
  );
}

export async function rules(
  db: D1Database,
  actor: Actor,
  mailbox: string,
  request: Request,
): Promise<TaskSettings> {
  if (actor.scope !== "admin") throw new Problem(403, "Administrator required");
  const current = await db
    .prepare(
      "SELECT r.enabled,r.rules,r.revision FROM mailboxes b LEFT JOIN task_rules r ON r.mailbox=b.address WHERE b.address=?",
    )
    .bind(mailbox)
    .first<{
      enabled: number | null;
      rules: string | null;
      revision: string | null;
    }>();
  if (!current) throw new Problem(404, "Unknown mailbox");
  if (request.method === "GET")
    return {
      enabled: !!current.enabled,
      rules: JSON.parse(current.rules ?? "[]"),
      revision: current.revision,
    };
  if (request.method !== "POST")
    throw new Problem(405, "Unsupported operation");
  const data = await input(request);
  const { enabled } = data;
  if (
    typeof enabled !== "boolean" ||
    !Array.isArray(data.rules) ||
    data.rules.length > 20
  )
    throw new Problem(400, "Expected up to 20 rules");
  const rules = data.rules.map((r): TaskRule => {
    if (r?.field !== "subject" && r?.field !== "sender")
      throw new Problem(400, "Invalid field");
    return {
      field: r.field,
      contains: label(r.contains, 100),
      category: label(r.category),
    };
  });
  if (data.revision !== current.revision)
    throw new Problem(409, "Rules changed");
  const revision = crypto.randomUUID();
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO task_rules(mailbox,enabled,rules,revision) VALUES(?,?,?,?)
      ON CONFLICT(mailbox) DO UPDATE SET enabled=excluded.enabled,rules=excluded.rules,revision=excluded.revision
      WHERE task_rules.revision=?`,
      )
      .bind(
        mailbox,
        Number(enabled),
        JSON.stringify(rules),
        revision,
        current.revision,
      ),
    db
      .prepare(
        "INSERT INTO audit(actor,action,mailbox,target,at) SELECT 'admin','task.rules',mailbox,revision,? FROM task_rules WHERE mailbox=? AND revision=?",
      )
      .bind(Date.now(), mailbox, revision),
  ]);
  if (!saved.meta.changes) throw new Problem(409, "Rules changed");
  return { enabled, rules, revision };
}
