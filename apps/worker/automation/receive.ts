import { addressParser, type Header } from "postal-mime";
import type {
  AutomationRule,
  SkipReason,
} from "../../../packages/core/automation";
import type { parseMail } from "../../../packages/core/mail";
import { matchRule } from "../../../packages/core/match";
import { dueAt } from "../../../packages/core/schedule";
import { type Env, recipientOf } from "../auth";
import { event } from "../drafts";
import { autoReplyMode, type Payload } from "../resend";
import { eligible, enqueue } from "../task-writes";

type Mail = Awaited<ReturnType<typeof parseMail>>;
interface Arrival {
  mailbox: string;
  id: string;
  received: number;
  from: string;
  imported: boolean;
  mail: Mail;
}
function single(headers: Header[], name: string) {
  const fields = headers.filter((h) => h.key === name);
  if (fields.length !== 1) return null;
  const parsed = addressParser(fields[0].value);
  return parsed.length === 1 ? recipientOf(parsed[0].address) : null;
}

// Only a direct, first-contact message can trigger an acknowledgement. Never
// route a template to an address supplied solely by a Reply-To or display name.
function suppressed(
  env: Env,
  rule: AutomationRule,
  { mailbox, from, mail }: Arrival,
): SkipReason | null {
  if (mail.bodyConflict) return "conflict";
  if (autoReplyMode(env, mailbox) !== rule.reply!.mode) return "mode";
  const target = rule.match.sender!;
  const fields = mail.headers;
  if (
    fields.some(
      ({ key, value }) =>
        (key === "auto-submitted" && !/^no(?:\s*;|$)/i.test(value.trim())) ||
        key.startsWith("list-") ||
        key.startsWith("x-auto") ||
        key === "mailing-list" ||
        (key === "precedence" && /\b(list|bulk|junk)\b/i.test(value)) ||
        (key === "content-type" && /^multipart\/report\b/i.test(value.trim())),
    ) ||
    /^(mailer-daemon|postmaster|no[._-]?reply|bounce)([+.-]|@)/i.test(target)
  )
    return "automatic";
  if (
    !mail.internetId ||
    fields.some(({ key }) => key === "in-reply-to" || key === "references")
  )
    return "thread";
  if (
    recipientOf(from) !== target ||
    single(fields, "from") !== target ||
    recipientOf(mail.replyAddress) !== target ||
    single(fields, "to")?.toLowerCase() !== mailbox ||
    fields.some(({ key }) => key === "cc" || key === "bcc") ||
    target.toLowerCase() === mailbox
  )
    return "address";
  return null;
}

const suppression = `CASE
  WHEN ?14 IS NOT NULL THEN ?14
  WHEN EXISTS(SELECT 1 FROM outbox o WHERE o.mailbox=?2 AND o.automation IS NOT NULL
    AND o.conversation=m.conversation) THEN 'thread'
  WHEN EXISTS(SELECT 1 FROM outbox o WHERE o.mailbox=?2 AND o.automation IS NOT NULL
    AND o.created>?1-86400000 AND o.recipient=?15 COLLATE NOCASE) THEN 'cooldown'
  WHEN (SELECT count(*) FROM outbox o WHERE o.mailbox=?2 AND o.automation IS NOT NULL
    AND o.created>?1-86400000)>=20 THEN 'limit'
END`;

export interface ReplyClaim {
  index: number;
  item: Payload;
  revision: string;
}

// Append immediately after inserting the message, in the same D1 transaction.
// Every subsequent action is scoped to the unique id of the winning insertion.
export function applyAutomation(
  env: Env,
  batch: D1PreparedStatement[],
  rules: AutomationRule[],
  revision: string,
  arrival: Arrival,
): { task: boolean; reply?: ReplyClaim } | undefined {
  const { mailbox, id, received, mail } = arrival;
  const rule = matchRule(rules, {
    sender: mail.sender,
    subject: mail.subject,
    body: mail.ruleBody,
  });
  if (!rule) return;
  const db = env.DB;
  const run = crypto.randomUUID();
  const { task, reply } = rule;
  const next = task?.next;
  const due = dueAt(next, received);
  // A pulled MIME copy cannot attest an SMTP envelope or authorize a reply.
  const skip = reply
    ? arrival.imported
      ? "imported"
      : suppressed(env, rule, arrival)
    : null;
  batch.push(
    db
      .prepare(
        `INSERT INTO automation_runs(
      created,mailbox,message,id,rule,label,starred,category,first_owner,assigned,next_owner,due,flow,skipped)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,CASE WHEN ?9 IN (${eligible}) THEN 1 ELSE 0 END,
        ?10,?11,?12,${reply ? suppression : "NULL"}
      FROM messages m JOIN automation_settings s ON s.mailbox=m.mailbox
      WHERE changes()>0 AND m.id=?3 AND m.mailbox=?2 AND s.enabled=1 AND s.revision=?13
        AND NOT EXISTS(SELECT 1 FROM manual_google WHERE mailbox=?2)
      ON CONFLICT(message) DO NOTHING`,
      )
      .bind(
        received,
        mailbox,
        id,
        run,
        rule.name,
        rule.label ?? null,
        Number(!!rule.star),
        task?.category ?? null,
        task?.owner ?? null,
        next?.agent ?? null,
        due,
        next ? "waiting" : null,
        revision,
        ...(reply ? [skip, rule.match.sender!] : []),
      ),
    db
      .prepare(
        `INSERT INTO audit(actor,action,mailbox,target,at)
      SELECT 'system','automation.match',mailbox,id,created FROM automation_runs WHERE id=?`,
      )
      .bind(run),
  );
  if (rule.label)
    batch.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO mail_labels(mailbox,conversation,label)
     SELECT r.mailbox,m.conversation,r.label FROM automation_runs r JOIN messages m ON m.id=r.message WHERE r.id=?`,
        )
        .bind(run),
    );
  if (rule.star)
    batch.push(
      db
        .prepare(
          `INSERT INTO mail_flags(mailbox,conversation,starred)
     SELECT r.mailbox,m.conversation,1 FROM automation_runs r JOIN messages m ON m.id=r.message WHERE r.id=?
     ON CONFLICT(mailbox,conversation) DO UPDATE SET starred=1`,
        )
        .bind(run),
    );
  if (task)
    batch.push(...enqueue(db, mailbox, id, task.category, received, { run }));
  if (!reply || skip) return { task: !!task };

  const item: Payload = {
    id: run,
    mailbox,
    to: rule.match.sender!,
    subject: reply.subject,
    text: reply.text,
    inReplyTo: mail.internetId,
    threadRefs: mail.threadRefs,
    automation: rule.name,
  };
  const claim = { index: batch.length, item, revision: crypto.randomUUID() };
  batch.push(
    db
      .prepare(
        `INSERT INTO outbox(id,automation,mailbox,request_id,recipient,subject,body,parent,
      in_reply_to,thread_refs,state,created,updated,revision,conversation)
      SELECT r.id,r.rule,r.mailbox,r.id,?2,?3,?4,m.id,m.internet_id,m.thread_refs,'sending',
        r.created,r.created,?5,m.conversation
      FROM automation_runs r JOIN messages m ON m.id=r.message WHERE r.id=?1 AND r.skipped IS NULL`,
      )
      .bind(run, item.to, item.subject, item.text, claim.revision),
    event(
      db,
      { id: "system" },
      "outbox.automatic",
      run,
      claim.revision,
      received,
    ),
  );
  return { task: !!task, reply: claim };
}
