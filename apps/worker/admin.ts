import { manageSources } from "./sources/manage";
import { google } from "./google";
import { settings } from "./settings";
import { automation } from "./automation/settings";
import {
  type Env,
  input,
  addressOf,
  audit,
  digest,
  Problem,
  type Actor,
} from "./auth";
import type { Agent } from "../../packages/core/contracts";

function nameOf(value: unknown, max = 60) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Problem(400, "Invalid name");
  return value.trim();
}

export async function manage(
  env: Env,
  actor: Actor,
  request: Request,
  path: string,
  ctx: ExecutionContext,
) {
  if (actor.scope !== "admin") throw new Problem(403, "Admin access required");
  const db = env.DB;
  if (path.startsWith("/admin/google/")) return google(env, request, path);
  if (path === "/admin/sources" || path.startsWith("/admin/sources/"))
    return manageSources(env, request, path, ctx);
  if (path === "/admin/automation" || path.startsWith("/admin/automation/"))
    return automation(env, request, path);
  const route = request.method + " " + path;
  if (route === "GET /admin/inbound")
    return settings(
      env,
      actor,
      { mailbox: new URL(request.url).searchParams.get("mailbox") },
      false,
    );
  if (route === "POST /admin/inbound")
    return settings(env, actor, await input(request), true);
  if (route === "GET /admin/agents") {
    const { results } = await db
      .prepare(
        `SELECT a.id,a.name,a.scope,a.tasks,a.attachments,a.outbound,a.created,a.expires,a.revoked,
      json_group_array(g.mailbox) FILTER(WHERE g.mailbox IS NOT NULL) mailboxes FROM agents a LEFT JOIN grants g ON g.agent=a.id GROUP BY a.id ORDER BY a.created DESC`,
      )
      .all<
        Omit<Agent, "mailboxes" | "attachments" | "tasks"> & {
          tasks: number;
          mailboxes: string;
          attachments: number;
        }
      >();
    return results.map((a) => ({
      ...a,
      tasks: Boolean(a.tasks),
      attachments: Boolean(a.attachments),
      mailboxes: JSON.parse(a.mailboxes),
    }));
  }
  if (route === "GET /admin/audit") {
    return (
      await db
        .prepare(
          "SELECT actor,action,mailbox,target,at FROM audit ORDER BY seq DESC LIMIT 100",
        )
        .all()
    ).results;
  }
  if (route === "POST /admin/mailboxes") {
    const body = await input(request);
    const address = addressOf(body.address);
    const label = body.label ? nameOf(body.label) : address.split("@")[0];
    const created = await db
      .prepare(
        "INSERT INTO mailboxes VALUES(?,?,?) ON CONFLICT(address) DO NOTHING RETURNING address",
      )
      .bind(address, label, Date.now())
      .first();
    if (!created) throw new Problem(409, "Mailbox already exists");
    await audit(db, actor, "mailbox.create", address).run();
    return created;
  }
  if (route === "POST /admin/agents") {
    const {
      name,
      scope,
      mailboxes,
      days,
      attachments = false,
      tasks = false,
      outbound = "none",
    } = await input(request);
    if (
      outbound !== "none" &&
      (scope !== "read" || (outbound !== "reply" && outbound !== "compose"))
    )
      throw new Problem(
        400,
        "Outbound drafts require read access and a valid permission",
      );
    if (typeof tasks !== "boolean" || (tasks && scope !== "read"))
      throw new Problem(400, "Tasks require read permission");
    if (typeof attachments !== "boolean" || (attachments && scope !== "read"))
      throw new Problem(400, "Attachment access requires read permission");
    if (!Array.isArray(mailboxes) || !mailboxes.length || mailboxes.length > 32)
      throw new Problem(400, "Select 1–32 mailboxes");
    if (scope !== "read" && scope !== "headers")
      throw new Problem(400, "Invalid scope");
    if (
      typeof days !== "number" ||
      !Number.isInteger(days) ||
      days < 1 ||
      days > 365
    )
      throw new Problem(400, "Invalid key lifetime");
    const boxes = Array.from(new Set(mailboxes.map(addressOf)));
    const known = await db
      .prepare(
        "SELECT count(*) n FROM mailboxes WHERE address IN (SELECT value FROM json_each(?)) AND address NOT IN (SELECT mailbox FROM manual_google)",
      )
      .bind(JSON.stringify(boxes))
      .first<number>("n");
    if (known !== boxes.length)
      throw new Problem(400, "Unknown or restricted mailbox");
    const id = crypto.randomUUID();
    const key =
      "am_" +
      crypto.randomUUID().replaceAll("-", "") +
      crypto.randomUUID().replaceAll("-", "");
    const now = Date.now();
    await db.batch([
      db
        .prepare(
          "INSERT INTO agents(id,name,key_hash,scope,created,expires,attachments,outbound,tasks) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          nameOf(name),
          await digest(key),
          scope,
          now,
          now + days * 86400000,
          Number(attachments),
          outbound,
          Number(tasks),
        ),
      ...boxes.map((box) =>
        db.prepare("INSERT INTO grants VALUES(?,?)").bind(id, box),
      ),
      audit(db, actor, "agent.issue", null, id),
    ]);
    return { id, key };
  }
  const revoke = path.match(/^\/admin\/agents\/([a-f0-9-]{36})$/);
  if (request.method === "DELETE" && revoke) {
    const changed = await db
      .prepare(
        "UPDATE agents SET revoked=? WHERE id=? AND revoked IS NULL RETURNING id",
      )
      .bind(Date.now(), revoke[1])
      .first();
    if (!changed) throw new Problem(404, "Active agent not found");
    await audit(db, actor, "agent.revoke", null, revoke[1]).run();
    return { revoked: true };
  }
  throw new Problem(404, "Unknown admin operation");
}
