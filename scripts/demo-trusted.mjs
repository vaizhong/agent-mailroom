import { Mailroom } from "../dist/sdk.mjs";

// Synthetic conversations only. The demo worker cannot contact a sender.
export async function seedTrusted({ origin, token }) {
  const mailbox = "orders@example.test";
  const api = new Mailroom(origin, token);
  async function post(path, data) {
    const r = await fetch(origin + "/v1/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(data),
    });
    if (!r.ok) throw Error("Trusted demo setup failed at " + path);
    return r.json();
  }
  await post("admin/mailboxes", { address: mailbox, label: "Orders" });
  const { key } = await post("admin/agents", {
    name: "订单助手",
    days: 365,
    scope: "read",
    outbound: "reply",
    mailboxes: [mailbox],
  });
  const writer = new Mailroom(origin, key);
  async function mail(id, person, subject, body, headers = [], alternative) {
    const sender = person + "@example.test";
    const raw = [
      "From: " + sender,
      "To: " + mailbox,
      "Message-ID: <" + id + "@example.test>",
      "Subject: " + subject,
      ...headers,
      "MIME-Version: 1.0",
      ...(alternative
        ? [
            'Content-Type: multipart/alternative; boundary="trust"',
            "",
            "--trust",
          ]
        : []),
      "Content-Type: text/plain; charset=UTF-8",
      "",
      body,
      ...(alternative
        ? [
            "--trust",
            "Content-Type: text/html; charset=UTF-8",
            "",
            alternative,
            "--trust--",
          ]
        : []),
      "",
    ].join("\r\n");
    const response = await fetch(
      origin +
        "/cdn-cgi/handler/email?" +
        new URLSearchParams({ to: mailbox, from: sender }),
      { method: "POST", body: raw },
    );
    if (!response.ok) throw Error("Demo delivery failed");
    return (await api.list({ mailbox, limit: 1 })).items[0].id;
  }
  const propose = (replyToId, text, requestId) =>
    writer.reply({ mailbox, replyToId, text, requestId });
  const mismatched = await mail(
    "desk",
    "joy",
    "Invoice 4108 · billing address",
    "Please send the invoice to our billing team.",
    ["Reply-To: billing@example.test"],
  );
  await propose(
    mismatched,
    "Hi Joy,\n\nCould you confirm your company name for the invoice?",
    "desk",
  );
  const conflict = await mail(
    "conflict",
    "lucia",
    "Pedido 4109 · entrega",
    "Enviar mañana.",
    [],
    "<p>Cancelar envío.</p>",
  );
  await propose(
    conflict,
    "¿Podrías confirmar si quieres cancelar el envío?",
    "conflict",
  );
  const changed = await mail(
    "edit",
    "riku",
    "订单 4110 · 更改配送时间",
    "可以改成周六下午送到吗？",
  );
  const d = await propose(changed, "您好，已为您更改配送时间。", "edit");
  await post("admin/outbox/" + d.id + "/revise", {
    revision: d.revision,
    text: "您好，已为您改到周六下午配送。",
    reason: "补充确认具体时段",
    latest: changed,
    receipt: 0,
    through: (await api.request("admin/outbox/" + d.id)).context.through,
  });
  const subject = "订单 4111 · 发货前确认";
  const old = await mail(
    "ship",
    "lin",
    subject,
    "你好，请按原地址在周五发货。",
  );
  await propose(old, "您好，我们会在周五按原地址发货。", "ship");
  await mail(
    "cancel",
    "lin",
    "Re: " + subject,
    "地址有变化，麻烦先取消这次发货。收到新地址前请不要寄出，谢谢。",
    ["In-Reply-To: <ship@example.test>", "References: <ship@example.test>"],
  );
}
