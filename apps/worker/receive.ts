import { classify } from "./classification";
import { receipt, type ImportRef } from "./sources/receipts";
import { enqueue } from "./task-writes";
import { applyAutomation } from "./automation/receive";
import { storeFiles } from "./attachments";
import { parseMail } from "../../packages/core/mail";
import { digest, addressOf, recipientOf, Problem, type Env } from "./auth";

export const maxMessageBytes = 8 * 1024 * 1024;

export async function acceptMail(env: Env, message: ForwardableEmailMessage) {
  let mailbox: string;
  try {
    mailbox = addressOf(message.to);
  } catch (err) {
    if (!(err instanceof Problem)) throw err;
    return message.setReject("Invalid envelope recipient");
  }
  if (message.rawSize > maxMessageBytes)
    return message.setReject("Message exceeds 8 MiB");
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const result = await storeMail(env, mailbox, raw, message.from, Date.now());
  if (result.skipped) return message.setReject(result.skipped);
  return result;
}

export async function storeMail(
  env: Env,
  mailbox: string,
  raw: Uint8Array<ArrayBuffer>,
  from: string,
  received: number,
  source?: ImportRef,
) {
  const db = env.DB;
  const id = await digest(mailbox + "\n" + (await digest(raw)));
  const policy = await db
    .prepare(
      `SELECT s.attachments,s.destination,r.rules,a.rules automation,a.revision,o.agent owner,
       EXISTS(SELECT 1 FROM manual_google WHERE mailbox=b.address) manual,
       EXISTS(SELECT 1 FROM messages WHERE id=?2) duplicate
       FROM mailboxes b LEFT JOIN inbound_settings s ON b.address=s.mailbox
       LEFT JOIN task_rules r ON r.mailbox=b.address AND r.enabled=1
       LEFT JOIN automation_settings a ON a.mailbox=b.address AND a.enabled=1
       LEFT JOIN mailbox_owners o ON o.mailbox=b.address
       WHERE b.address=?1`,
    )
    .bind(mailbox, id)
    .first<{
      duplicate: number;
      manual: number;
      attachments: number | null;
      destination: string | null;
      owner: string | null;
      rules: string | null;
      automation: string | null;
      revision: string | null;
    }>();
  if (!policy) return { skipped: "Unknown envelope recipient" } as const;
  const independentCopy = () =>
    db
      .prepare("UPDATE messages SET google_copy=0 WHERE id=? AND google_copy>0")
      .bind(id);
  if (policy.duplicate) {
    if (source) {
      const record = receipt(db, mailbox, source, { id });
      if (source.provider === "gmail") await record.run();
      else
        await db.batch([
          record,
          db
            .prepare(
              "UPDATE messages SET google_copy=0 WHERE id=? AND google_copy>0 AND changes()>0",
            )
            .bind(id),
        ]);
    } else await independentCopy().run();
    return { id, webhook: undefined, reply: undefined };
  }
  if (policy.manual) {
    policy.automation = null;
    policy.rules = null;
    policy.owner = null;
  }
  const mail = await parseMail(raw, from, Boolean(policy.attachments));
  const {
    sender,
    subject,
    plain,
    markdown,
    attachments,
    replyAddress,
    internetId,
    threadRefs,
  } = mail;
  if (new TextEncoder().encode(plain + markdown).length > 1500000) {
    if (source) await receipt(db, mailbox, source, { skipped: "text" }).run();
    return { skipped: "Message text exceeds storage limit" } as const;
  }
  const recipient = recipientOf(replyAddress);
  // Native timers start at receipt. Historical messages start their timers at import.
  const started = source ? Date.now() : received;
  // Prefer the nearest known ancestor inside this envelope mailbox.
  const ancestors = threadRefs?.split(" ").slice(0, -1) ?? [];
  const batch = [
    db
      .prepare(
        `INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,reply_address,internet_id,thread_refs,conversation,body_conflict,google_copy)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,coalesce(
          (SELECT m.conversation FROM json_each(?11) r JOIN messages m ON m.mailbox=?2 AND m.internet_id=r.value
            ORDER BY r.key DESC,m.seq LIMIT 1),?12),?14,?15
        WHERE ?13 IS NULL OR EXISTS(SELECT 1 FROM mail_sources WHERE mailbox=?2 AND lease=?13 AND paused=0)
        ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        id,
        mailbox,
        sender,
        subject,
        received,
        plain,
        markdown,
        recipient,
        internetId,
        threadRefs,
        JSON.stringify(ancestors),
        ancestors[0] ?? internetId ?? id,
        source?.lease ?? null,
        Number(mail.bodyConflict),
        Number(source?.provider === "gmail"),
      ),
  ];
  const run =
    policy.automation && policy.revision
      ? applyAutomation(
          env,
          batch,
          JSON.parse(policy.automation),
          policy.revision,
          {
            mailbox,
            id,
            mail,
            received: started,
            from,
            imported: !!source,
          },
        )
      : undefined;
  if (
    (policy.rules ||
      policy.owner ||
      (policy.automation && mail.bodyConflict)) &&
    !run?.task
  ) {
    const category = policy.rules
      ? classify(JSON.parse(policy.rules), { sender, subject })
      : "未分类";
    batch.push(
      ...enqueue(
        db,
        mailbox,
        id,
        category,
        started,
        policy.owner ? "route" : "classify",
      ),
    );
  }
  if (policy.attachments) batch.push(...storeFiles(db, id, attachments));
  // A simultaneous Gmail import can win the insert after our duplicate check.
  // Only a native delivery can race the active pull connector for this address.
  if (!source) batch.push(independentCopy());
  if (source) batch.push(receipt(db, mailbox, source, { id }));
  else if (policy.destination)
    batch.push(
      db
        .prepare(
          "INSERT INTO deliveries(message,mailbox,destination,received,due) SELECT ?,mailbox,destination,?,? FROM inbound_settings WHERE mailbox=? AND destination=? ON CONFLICT(message) DO NOTHING",
        )
        .bind(id, received, received, mailbox, policy.destination),
    );
  const results = await db.batch(batch);
  return {
    id,
    webhook:
      !source && policy.destination && results.at(-1)?.meta.changes
        ? id
        : undefined,
    reply:
      run?.reply && results[run.reply.index].meta.changes
        ? run.reply
        : undefined,
  };
}
