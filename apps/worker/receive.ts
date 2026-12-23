import { parseMail } from "../../packages/core/mail";
import { digest, addressOf, Problem } from "./auth";

export async function acceptMail(
  db: D1Database,
  message: ForwardableEmailMessage,
) {
  let mailbox: string;
  try {
    mailbox = addressOf(message.to);
  } catch (err) {
    if (!(err instanceof Problem)) throw err;
    return message.setReject("Invalid envelope recipient");
  }
  if (
    !(await db
      .prepare("SELECT 1 FROM mailboxes WHERE address=?")
      .bind(mailbox)
      .first())
  ) {
    return message.setReject("Unknown envelope recipient");
  }
  if (message.rawSize > 8 * 1024 * 1024)
    return message.setReject("Message exceeds 8 MiB");
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const id = await digest(mailbox + "\n" + (await digest(raw)));
  const { sender, subject, plain, markdown } = await parseMail(
    raw,
    message.from,
  );
  if (new TextEncoder().encode(plain + markdown).length > 1500000) {
    return message.setReject("Message text exceeds storage limit");
  }
  await db
    .prepare(
      `INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    )
    .bind(id, mailbox, sender, subject, Date.now(), plain, markdown)
    .run();
}
