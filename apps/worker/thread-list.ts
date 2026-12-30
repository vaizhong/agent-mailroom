import { effective } from "./drafts";
import { eligibleFor } from "./task-writes";
import { Problem } from "./auth";
import type {
  Folder,
  ThreadPage,
  MailEntry,
  Conversation,
} from "../../packages/core/threads";

// Keep bodies out of the grouped result. Only fetch excerpts for visible rows.
function entries(
  detail: boolean,
  search: boolean,
  agent = false,
  visible = false,
  combined = false,
) {
  const scope = (alias: string) => {
    if (visible)
      return `(${alias}.mailbox,${alias}.conversation) IN (SELECT mailbox,conversation FROM visible)`;
    return combined ? "1" : alias + ".mailbox=?2";
  };
  const match = (fields: string[]) =>
    search
      ? fields.map((f) => "instr(lower(" + f + "),lower(?3))>0").join(" OR ")
      : "1";
  return `SELECT m.id,m.mailbox,m.conversation,m.received at,m.sender peer,m.subject,'received' state,m.seq incoming,m.body_conflict AS bodyConflict,
 EXISTS(SELECT 1 FROM tasks t WHERE t.message=m.id) task,
 EXISTS(SELECT 1 FROM attachments f WHERE f.message=m.id) files,
 (${match([
   "m.sender",
   "m.subject",
   "m.plain",
   "m.mailbox",
   `(SELECT a.name FROM tasks t JOIN agents a ON a.id=t.owner WHERE t.message=m.id
      AND t.completed IS NULL AND t.owner IN (${eligibleFor("m.mailbox")}))`,
 ])}) matched
 FROM messages m WHERE ${scope("m")} ${detail ? "AND m.conversation=?3" : ""}
 UNION ALL
 SELECT o.id,o.mailbox,o.conversation,o.updated,o.recipient,o.subject,${effective},0,0,0,0,
 (${match(["o.recipient", "o.subject", "o.body", "o.mailbox", "coalesce(a.name,o.automation)"])})
 FROM outbox o LEFT JOIN agents a ON a.id=o.agent WHERE ${scope("o")} ${agent ? "AND o.agent=?6 AND o.state IN ('sent','simulated')" : ""} ${detail ? "AND o.conversation=?3" : ""}`;
}
// A keyword search can select an older message. Always check the last incoming
// message of the conversation when determining whether a reply is pending.
const unanswered = (message: "m.id" | "latest") => `NOT EXISTS(
    SELECT 1 FROM reply_receipts r LEFT JOIN outbox sent ON sent.id=r.draft
    WHERE r.message=${
      message === "m.id"
        ? message
        : `(SELECT id FROM messages
      WHERE mailbox=flagged.mailbox AND conversation=flagged.conversation
      ORDER BY received DESC,seq DESC LIMIT 1)`
    }
      AND (r.draft IS NULL OR sent.state IN ('sent','simulated'))
  )`;
const filters: Record<Folder, string> = {
  inbox: "through>0 AND NOT archivedFlag",
  unread: "unreadFlag AND NOT archivedFlag",
  unanswered: `through>0 AND NOT archivedFlag AND ${unanswered("latest")}`,
  sent: "sent>0",
  pending: "pending>0",
  tasks: "taskCount>0",
  starred: "starredFlag",
  archive: "archivedFlag",
  all: "1",
};
export function cursor(params: URLSearchParams) {
  const before = params.get("before");
  if (!before) return [Number.MAX_SAFE_INTEGER, ""];
  const pair = before.match(/^(\d{1,16})\.([a-f0-9-]{36,64})$/);
  if (!pair || !Number.isSafeInteger(+pair[1]))
    throw new Problem(400, "Invalid page cursor");
  return [+pair[1], pair[2]];
}
function page<T extends MailEntry>(rows: T[]) {
  const items = rows.slice(0, 25);
  const last = items.at(-1);
  return {
    items,
    next: last && rows.length > 25 ? last.at + "." + last.id : null,
  };
}
function entry(r: MailEntry): MailEntry {
  return {
    id: r.id,
    at: r.at,
    subject: r.subject,
    peer: r.peer,
    state: r.state,
    task: !!r.task,
    files: !!r.files,
    bodyConflict: !!r.bodyConflict,
  };
}
export async function listThreads(
  db: D1Database,
  mailbox: string | null,
  params: URLSearchParams,
): Promise<ThreadPage> {
  const folder = (params.get("folder") ?? "inbox") as Folder;
  const q = params.get("q")?.trim() ?? "",
    label = params.get("label") ?? "";
  if (!Object.hasOwn(filters, folder) || q.length > 150 || label.length > 32)
    throw new Problem(400, "Invalid filter");
  const inbox = ["inbox", "archive", "unread", "unanswered"].includes(folder);
  const fast = inbox && !q && !label;
  const preferred = inbox
    ? "incoming>0"
    : folder === "sent"
      ? "state IN ('sent','simulated')"
      : folder === "pending"
        ? "state='pending'"
        : folder === "tasks"
          ? "task"
          : "matched";
  // Limit mailbox scans before computing per-conversation counts and preview data.
  const visible = fast
    ? `visible AS MATERIALIZED (
   SELECT m.mailbox,m.conversation FROM messages m
   LEFT JOIN mail_flags f ON f.mailbox=m.mailbox AND f.conversation=m.conversation
   WHERE ${mailbox ? "m.mailbox=?2 AND" : ""} (m.received,m.id)<(?5,?6)
   AND m.id=(SELECT last.id FROM messages last WHERE last.mailbox=m.mailbox AND last.conversation=m.conversation
     ORDER BY last.received DESC,last.seq DESC LIMIT 1)
   ${folder === "unanswered" ? "AND " + unanswered("m.id") : ""}
   AND coalesce(f.archived,0) ${folder === "archive" ? ">=" : "<"} (SELECT max(seq) FROM messages WHERE mailbox=m.mailbox AND conversation=m.conversation)
   ${folder === "unread" ? "AND coalesce(f.seen,0)<(SELECT max(seq) FROM messages WHERE mailbox=m.mailbox AND conversation=m.conversation)" : ""}
   ORDER BY m.received DESC,m.id DESC LIMIT 26
 ),`
    : "";
  const sql = `WITH ${visible} mail AS (${entries(false, !!q, false, fast, !mailbox)}),
 ranked AS (SELECT *,
 row_number() OVER (PARTITION BY mailbox,conversation ORDER BY matched DESC,(${preferred}) DESC,at DESC,incoming DESC,id DESC) pos,
 max(bodyConflict) OVER w anyConflict,count(*) OVER w total,max(incoming) OVER w through,sum(task) OVER w taskCount,
 sum(state='pending') OVER w pending, sum(state IN ('sent','simulated')) OVER w sent
 FROM mail WINDOW w AS (PARTITION BY mailbox,conversation)),
 flagged AS (SELECT r.*,coalesce(f.starred,0) starredFlag,coalesce(f.seen,0)<r.through unreadFlag,
 (coalesce(f.archived,0)>0 AND f.archived>=r.through) archivedFlag
 FROM ranked r LEFT JOIN mail_flags f ON f.mailbox=r.mailbox AND f.conversation=r.conversation
 WHERE r.pos=1 AND matched AND (?4='' OR EXISTS(
 SELECT 1 FROM mail_labels l WHERE l.mailbox=r.mailbox AND l.conversation=r.conversation AND l.label=?4)))
 SELECT id,mailbox,subject,peer,at,state,task,files,anyConflict AS bodyConflict,total,pending,taskCount,through,starredFlag,unreadFlag,archivedFlag,
 CASE WHEN taskCount>0 THEN (
   SELECT a.name FROM messages m JOIN tasks t ON t.message=m.id JOIN agents a ON a.id=t.owner
   WHERE m.mailbox=flagged.mailbox AND m.conversation=flagged.conversation
     AND t.completed IS NULL AND t.owner IN (${eligibleFor("flagged.mailbox")})
   ORDER BY t.updated DESC,t.seq DESC LIMIT 1) END ownerName,
 (SELECT json_group_array(label) FROM mail_labels l WHERE l.mailbox=flagged.mailbox AND l.conversation=flagged.conversation) tags,
 CASE WHEN incoming>0 THEN (SELECT substr(plain,1,100) FROM messages WHERE id=flagged.id)
 ELSE (SELECT substr(body,1,100) FROM outbox WHERE id=flagged.id) END preview
 FROM flagged WHERE (${fast ? "1" : filters[folder]}) AND (at,id)<(?5,?6)
 ORDER BY at DESC,id DESC LIMIT 26`;
  const [rows, tags] = await db.batch([
    db.prepare(sql).bind(Date.now(), mailbox, q, label, ...cursor(params)),
    mailbox
      ? db
          .prepare(
            "SELECT DISTINCT label FROM mail_labels WHERE mailbox=? ORDER BY label",
          )
          .bind(mailbox)
      : db.prepare("SELECT DISTINCT label FROM mail_labels ORDER BY label"),
  ]);
  const items = rows.results.map((row) => {
    const r = row as unknown as Conversation & {
      tags: string;
      total: number;
      unreadFlag: number;
      starredFlag: number;
      archivedFlag: number;
    };
    return {
      ...entry(r),
      mailbox: r.mailbox,
      count: r.total,
      taskCount: r.taskCount,
      ownerName: r.ownerName,
      pending: r.pending,
      through: r.through,
      preview: r.preview,
      starred: !!r.starredFlag,
      archived: !!r.archivedFlag,
      unread: !!r.unreadFlag,
      labels: JSON.parse(r.tags) as string[],
    };
  });
  return {
    ...page(items),
    labels: tags.results.map((r) => String((r as { label: string }).label)),
  };
}

export async function timeline(
  db: D1Database,
  mailbox: string,
  key: string,
  params: URLSearchParams,
  agent?: string,
  focus?: string,
) {
  const { results } = await db
    .prepare(
      `WITH mail AS (${entries(true, false, !!agent)})
 SELECT * FROM mail WHERE (at,id)<(?4,?5) ORDER BY at DESC,id DESC LIMIT 26`,
    )
    .bind(
      Date.now(),
      mailbox,
      key,
      ...cursor(params),
      ...(agent ? [agent] : []),
    )
    .all<MailEntry>();
  const result = page(results.map(entry));
  if (
    focus &&
    !agent &&
    !params.has("before") &&
    !result.items.some((item) => item.id === focus)
  ) {
    const selected = await db
      .prepare(
        `WITH mail AS (${entries(true, false)}) SELECT * FROM mail WHERE id=?4`,
      )
      .bind(Date.now(), mailbox, key, focus)
      .first<MailEntry>();
    if (selected) result.items.unshift(entry(selected));
  }
  return result;
}
