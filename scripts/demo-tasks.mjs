import { Mailroom } from "../dist/sdk.mjs";
import { deliver } from "./runtime.mjs";

export async function seedTasks({ origin, token }, mailbox) {
  const admin = new Mailroom(origin, token);
  const post = async (path, body) => {
    const res = await fetch(origin + "/v1/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error("Task demo initialization failed");
    return res.json();
  };
  const path = "tasks/rules?mailbox=" + mailbox;
  if ((await admin.request(path)).revision) return;
  const grant = await post("admin/agents", {
    name: "售后助手",
    mailboxes: [mailbox],
    scope: "read",
    days: 30,
    tasks: true,
    outbound: "reply",
  });
  const agent = new Mailroom(origin, grant.key);
  await post(path, {
    enabled: true,
    revision: null,
    rules: [
      { field: "subject", contains: "shipping", category: "物流" },
      { field: "sender", contains: "mira@", category: "售后" },
      { field: "subject", contains: "invoice", category: "账单" },
    ],
  });
  for (const [subject, sender, body, state] of [
    [
      "Invoice copy requested",
      "lin",
      "Can I download my invoice from the dashboard?",
      "done",
    ],
    [
      "Return request for a damaged sample",
      "mira",
      "One sample arrived damaged. Can you send a replacement?",
      "working",
    ],
    [
      "Shipping estimate for order 1042",
      "noah",
      "Could you confirm the estimated arrival date?",
      "open",
    ],
  ]) {
    await deliver(
      origin,
      mailbox,
      subject,
      "<p>" + body + "</p>",
      sender + "@example.test",
    );
    if (state === "open") continue;
    const [t] = (await agent.tasks({ mailbox, view: "open" })).items;
    const claimed = await agent.changeTask({
      mailbox,
      id: t.id,
      revision: t.revision,
      action: "claim",
      note: state === "working" ? "正在核对补发条件。" : "",
    });
    if (state === "done")
      await agent.changeTask({
        mailbox,
        id: t.id,
        revision: claimed.revision,
        action: "complete",
        note: "已记录客户需求，仅演示任务状态。",
      });
  }
  const finance = "finance@example.test";
  await post("tasks/rules?mailbox=" + finance, {
    enabled: true,
    revision: null,
    rules: [{ field: "subject", contains: "invoice", category: "账单" }],
  });
  await deliver(
    origin,
    finance,
    "Invoice for December",
    "<p>Please review the seat count on this invoice.</p>",
    "billing@example.test",
  );
}
