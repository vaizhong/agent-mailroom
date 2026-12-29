import { Mailroom } from "../dist/sdk.mjs";
import { deliver } from "./runtime.mjs";

export async function seedUnified({ origin, token }, support) {
  const finance = "finance@example.test";
  const api = new Mailroom(origin, token);
  const post = async (path, body) => {
    const response = await fetch(origin + "/v1/admin/" + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Unified inbox demo failed at " + path);
    return response.json();
  };
  const agents = await api.request("admin/agents");
  const seller = agents.find(
    (a) => a.name === "售后助手" && a.mailboxes.includes(support),
  );
  const accountant = await post("agents", {
    name: "财务助手",
    days: 30,
    scope: "read",
    tasks: true,
    mailboxes: [finance],
  });
  await post("sources/owner", { mailbox: finance, agent: accountant.id });
  await post("sources/owner", { mailbox: support, agent: seller.id });
  await deliver(
    origin,
    finance,
    "12 月服务费对账单",
    "<p>您好，附件清单中的服务费已于本周结清，请确认入账情况。</p>",
    "accounts@example.test",
  );
  await deliver(
    origin,
    support,
    "订单 1056 · 变更送货时间",
    "<p>你好，周五家里没有人，可以帮我改到周六下午配送吗？</p>",
    "chen@example.test",
  );
  await deliver(
    origin,
    finance,
    "订单 1056 · 补开发票",
    "<p>能否将这笔订单的电子发票发送到财务邮箱？谢谢。</p>",
    "lin@example.test",
  );
}
