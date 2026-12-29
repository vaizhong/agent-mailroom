import { classify } from "./classification";
import { enqueue } from "./task-writes";
import { applyAutomation } from "./automation/receive";
import { storeFiles } from "./attachments";
import { parseMail } from "../../packages/core/mail";
import { digest, addressOf, recipientOf, Problem, type Env } from "./auth";

export async function acceptMail(env: Env, message: ForwardableEmailMessage) {
  const db = env.DB;
  let mailbox: string;
  try {
    mailbox = addressOf(message.to);
  } catch (err) {
    if (!(err instanceof Problem)) throw err;
    return message.setReject("Invalid envelope recipient");
  }
  const policy = await db
    .prepare(
      `SELECT s.attachments,s.destination,r.rules,a.rules automation,a.revision
       FROM mailboxes b LEFT JOIN inbound_settings s ON b.address=s.mailbox
       LEFT JOIN task_rules r ON r.mailbox=b.address AND r.enabled=1
       LEFT JOIN automation_settings a ON a.mailbox=b.address AND a.enabled=1
       WHERE b.address=?`,
    )
    .bind(mailbox)
    .first<{
      attachments: number | null;
      destination: string | null;
      rules: string | null;
      automation: string | null;
      revision: string | null;
    }>();
  if (!policy) return message.setReject("Unknown envelope recipient");
  if (message.rawSize > 8 * 1024 * 1024)
    return message.setReject("Message exceeds 8 MiB");
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const id = await digest(mailbox + "\n" + (await digest(raw)));
  if (await db.prepare("SELECT 1 FROM messages WHERE id=?").bind(id).first())
    return;
  const mail = await parseMail(raw, message.from, Boolean(policy.attachments));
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
    return message.setReject("Message text exceeds storage limit");
  }
  const recipient = recipientOf(replyAddress);
  const received = Date.now();
  // Prefer the nearest known ancestor inside this envelope mailbox.
  const ancestors = threadRefs?.split(" ").slice(0, -1) ?? [];
  const batch = [
    db
      .prepare(
        `INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,reply_address,internet_id,thread_refs,conversation)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,coalesce(
          (SELECT m.conversation FROM json_each(?11) r JOIN messages m ON m.mailbox=?2 AND m.internet_id=r.value
            ORDER BY r.key DESC,m.seq LIMIT 1),?12))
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
            received,
            from: message.from,
          },
        )
      : undefined;
  if (policy.rules && !run?.task) {
    const category = classify(JSON.parse(policy.rules), { sender, subject });
    batch.push(...enqueue(db, mailbox, id, category, received, "classify"));
  }
  if (policy.attachments) batch.push(...storeFiles(db, id, attachments));
  if (policy.destination)
    batch.push(
      db
        .prepare(
          "INSERT INTO deliveries(message,mailbox,destination,received,due) SELECT ?,mailbox,destination,?,? FROM inbound_settings WHERE mailbox=? AND destination=? ON CONFLICT(message) DO NOTHING",
        )
        .bind(id, received, received, mailbox, policy.destination),
    );
  const results = await db.batch(batch);
  return {
    webhook:
      policy.destination && results.at(-1)?.meta.changes ? id : undefined,
    reply:
      run?.reply && results[run.reply.index].meta.changes
        ? run.reply
        : undefined,
  };
}
