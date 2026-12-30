import { files, download } from "./attachments";
import type { Summary, Message, Page } from "../../packages/core/contracts";
import { addressOf, audit, type Actor, Problem } from "./auth";

const columns = "id,mailbox,sender,subject,received";
function integer(
  value: string | null,
  defaultValue: number,
  min: number,
  max: number,
) {
  if (value === null) return defaultValue;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max)
    throw new Problem(400, "Invalid integer parameter");
  return n;
}

async function list(
  db: D1Database,
  actor: Actor,
  mailbox: string,
  params: URLSearchParams,
): Promise<Page> {
  const limit = integer(params.get("limit"), 20, 1, 50);
  const q = params.get("q")?.trim() ?? "";
  if (q.length > 150) throw new Problem(400, "Search query too long");
  const after = params.get("after"),
    before = params.get("before");
  if (before && after) throw new Problem(400, "Use only one cursor");
  const cursor = after || before;
  const args: (string | number)[] = [mailbox];
  let where = "mailbox=?";
  if (cursor) {
    const row = await db
      .prepare("SELECT seq FROM messages WHERE mailbox=? AND id=?")
      .bind(mailbox, cursor)
      .first<{ seq: number }>();
    if (!row) throw new Problem(400, "Unknown cursor");
    where += after ? " AND seq>?" : " AND seq<?";
    args.push(row.seq);
  }
  if (q) {
    where +=
      " AND (instr(lower(subject),lower(?)) OR instr(lower(sender),lower(?))";
    args.push(q, q);
    if (actor.scope !== "headers") {
      where += " OR instr(lower(plain),lower(?))";
      args.push(q);
    }
    where += ")";
  }
  const order = after ? "ASC" : "DESC";
  const { results } = await db
    .prepare(
      "SELECT " +
        columns +
        " FROM messages WHERE " +
        where +
        " ORDER BY seq " +
        order +
        " LIMIT ?",
    )
    .bind(...args, limit + 1)
    .all<Summary>();
  const items = results.slice(0, limit);
  return {
    items,
    next: results.length > limit ? items[items.length - 1].id : null,
  };
}

async function detail(
  db: D1Database,
  mailbox: string,
  id: string,
  attachments: boolean,
  params: URLSearchParams,
): Promise<Message> {
  const format = params.get("format") ?? "markdown";
  if (format !== "markdown" && format !== "text")
    throw new Problem(400, "Unknown format");
  const column = format === "text" ? "plain" : "markdown";
  const offset = integer(params.get("offset"), 0, 0, 1500000);
  const limit = integer(params.get("limit"), 12000, 1, 50000);
  const row = await db
    .prepare(
      `SELECT ${columns},body_conflict,(reply_address IS NOT NULL AND internet_id IS NOT NULL) replyable,substr(${column},?,?) content,length(${column}) total
    FROM messages WHERE mailbox=? AND id=?`,
    )
    .bind(offset + 1, limit, mailbox, id)
    .first<
      Summary & {
        replyable: number;
        body_conflict: number;
        content: string;
        total: number;
      }
    >();
  if (!row) throw new Problem(404, "Message not found");
  const { total, replyable, body_conflict, ...data } = row;
  return {
    ...data,
    bodyConflict: !!body_conflict,
    canReply: Boolean(replyable),
    ...(attachments ? { attachments: await files(db, id) } : {}),
    format,
    untrusted: true,
    nextOffset: offset + limit < total ? offset + limit : null,
  };
}

export async function inbox(
  db: D1Database,
  actor: Actor,
  path: string,
  params: URLSearchParams,
) {
  if (path === "/mailboxes") {
    const where =
      actor.scope === "admin"
        ? ""
        : " WHERE b.address IN (SELECT mailbox FROM agent_grants WHERE agent=?)";
    const query = db.prepare(
      `SELECT b.address,b.label,
      EXISTS(SELECT 1 FROM manual_google mg WHERE mg.mailbox=b.address) restricted,
      (SELECT count(*) FROM messages WHERE mailbox=b.address AND google_copy=2) legacy,
      (SELECT count(*) FROM messages WHERE mailbox=b.address) count,
      (SELECT max(received) FROM messages WHERE mailbox=b.address) latest
      FROM mailboxes b` +
        where +
        " ORDER BY b.address",
    );
    const rows = await (
      actor.scope === "admin" ? query : query.bind(actor.id)
    ).all();
    return rows.results.map(({ restricted, legacy, ...box }) => ({
      ...box,
      ...(restricted ? { agentRestricted: true } : {}),
      ...(legacy && actor.scope === "admin" ? { legacyGoogle: legacy } : {}),
    }));
  }
  const match = path.match(
    /^\/messages(?:\/([a-f0-9]{64})(?:\/attachments\/([1-9]\d?))?)?$/,
  );
  if (!match) throw new Problem(404, "Unknown resource");
  const mailbox = addressOf(params.get("mailbox"));
  const id = match[1],
    part = match[2];
  if (actor.scope !== "admin") {
    const grant = await db
      .prepare("SELECT 1 FROM agent_grants WHERE mailbox=? AND agent=?")
      .bind(mailbox, actor.id)
      .first();
    if (
      !grant ||
      (id && actor.scope === "headers") ||
      (part && !actor.attachments)
    ) {
      await audit(db, actor, "access.denied", null).run();
      throw new Problem(403, "Not authorized for this operation");
    }
  }
  const result = part
    ? await download(db, mailbox, id, Number(part))
    : id
      ? await detail(db, mailbox, id, actor.attachments, params)
      : await list(db, actor, mailbox, params);
  if (actor.scope !== "admin" || part)
    await audit(
      db,
      actor,
      part
        ? "attachment.read"
        : id
          ? "message.read"
          : params.has("q")
            ? "message.search"
            : "message.list",
      mailbox,
      part ? id + "/" + part : id,
    ).run();
  return result;
}
