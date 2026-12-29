import { Mailroom } from "../dist/sdk.mjs";
import { deliver } from "./runtime.mjs";

// This is only invoked for new, isolated local demos. Never rewrite an existing setup.
export async function seedAutomation({ origin, token }, mailbox) {
  const admin = new Mailroom(origin, token);
  const settings = await admin.automation(mailbox);
  if (settings.revision || settings.mode !== "demo") return;
  const agents = await admin.request("admin/agents");
  const shipping = agents.find(
    (a) => a.name === "物流助手" && a.mailboxes.includes(mailbox),
  );
  const support = agents.find(
    (a) => a.name === "售后助手" && a.mailboxes.includes(mailbox),
  );
  if (!shipping || !support) return;
  const sender = "dana@example.test";
  await admin.configureAutomation(
    mailbox,
    {
      enabled: true,
      revision: null,
      rules: [
        {
          name: "配送异常跟进",
          enabled: true,
          match: { sender, subject: "Delivery issue" },
          label: "配送异常",
          star: true,
          task: {
            category: "配送异常",
            owner: shipping.id,
            next: { on: "timeout", minutes: 60, agent: support.id },
          },
          reply: {
            mode: "demo",
            subject: "We received your delivery request",
            text: "Thanks for contacting our team. We received your request and will review the delivery details.",
          },
        },
        {
          name: "退货核对与交接",
          enabled: true,
          match: { subject: "Return label" },
          label: "退货",
          task: {
            category: "退货",
            owner: support.id,
            next: { on: "complete", agent: shipping.id },
          },
        },
        {
          name: "发票跟进提醒",
          enabled: true,
          match: { subject: "Invoice request" },
          task: {
            category: "账单",
            next: {
              on: "schedule",
              time: "09:00",
              utcOffset: 480,
              weekdays: true,
            },
          },
        },
      ],
    },
    "demo",
  );
  await deliver(
    origin,
    mailbox,
    "Invoice request · 1053",
    "<p>Could you send a copy of my invoice?</p>",
    "mei@example.test",
  );
  await deliver(
    origin,
    mailbox,
    "Return label · 1054",
    "<p>Could I request a return label for order 1054?</p>",
    "leo@example.test",
  );
  await deliver(
    origin,
    mailbox,
    "Delivery issue · 1055",
    "<p>Tracking shows delivered, but I have not received the package. Can you check?</p>",
    sender,
  );
}
