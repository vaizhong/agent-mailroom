import { Mailroom } from "../dist/sdk.mjs";

export async function seedMailbox({ origin, token, db }, mailbox) {
  if (
    await db
      .prepare("SELECT 1 FROM outbox WHERE request_id='mailbox-followup'")
      .first()
  )
    return;
  const admin = new Mailroom(origin, token);
  async function post(path, data) {
    const r = await fetch(origin + "/v1/" + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    });
    if (!r.ok)
      throw new Error("Mailbox demo failed at " + path + " (" + r.status + ")");
    return r.json();
  }
  const grant = await post("admin/agents", {
    name: "物流助手",
    scope: "read",
    days: 30,
    mailboxes: [mailbox],
    tasks: true,
    outbound: "reply",
  });
  const agent = new Mailroom(origin, grant.key);
  const [first] = (
    await agent.tasks({ mailbox, view: "open", category: "物流" })
  ).items;
  const task = await agent.changeTask({
    mailbox,
    id: first.id,
    revision: first.revision,
    action: "claim",
  });
  const reply = await agent.reply({
    mailbox,
    replyToId: task.id,
    requestId: "mailbox-estimate",
    text: "Hi Noah,\n\nOrder 1042 is scheduled to arrive on Friday. We will send the tracking details when it ships.\n\nCustomer support",
  });
  await post("admin/outbox/" + reply.id + "/approve", {
    mode: "demo",
    revision: reply.revision,
  });
  await agent.changeTask({
    mailbox,
    id: task.id,
    revision: task.revision,
    action: "complete",
    note: "已确认预计到货时间。",
  });
  const parent = await db
    .prepare("SELECT internet_id FROM messages WHERE id=?")
    .bind(task.id)
    .first("internet_id");
  const from = "noah@example.test";
  const raw = [
    "From: " + from,
    "To: " + mailbox,
    "Subject: Re: " + task.subject,
    "Message-ID: <followup-1042@example.test>",
    "References: " + parent,
    "In-Reply-To: " + parent,
    "",
    "Thanks for confirming. Will someone need to sign for the package?",
  ].join("\r\n");
  const result = await fetch(
    origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ from, to: mailbox }),
    { method: "POST", body: raw },
  );
  if (!result.ok) throw new Error("Cannot deliver local follow-up");
  const [follow] = (
    await agent.tasks({ mailbox, view: "open", category: "物流" })
  ).items;
  await agent.changeTask({
    mailbox,
    id: follow.id,
    revision: follow.revision,
    action: "claim",
    note: "客户追问是否需要签收，已提交回复。",
  });
  await agent.reply({
    mailbox,
    replyToId: follow.id,
    requestId: "mailbox-followup",
    text: "Hi Noah,\n\nYes, the carrier will ask for a signature. You can choose a delivery window once the tracking link arrives.\n\nCustomer support",
  });
  const path = "threads/" + task.id + "?mailbox=" + encodeURIComponent(mailbox);
  await post(path, { action: "label", label: "物流" });
  await post(path, { action: "star" });
}
