import { test, before } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./helpers/sources.mjs";
import { Mailroom } from "../dist/sdk.mjs";

const mailbox = "support@example.test",
  from = "orders@example.test",
  calls = [];
let api, post, origin, agent, owner;
const rule = (body) => ({
  name: body,
  enabled: true,
  match: { body },
  star: true,
  task: { category: "Changes", owner },
});
before(async (t) => {
  ({ api, post, origin } = await fixture(t, {
    mockSender: mailbox,
    mockAutoReply: true,
    outboundService: async (req) => {
      calls.push(await req.json());
      return Response.json({ id: "accepted" });
    },
  }));
  await post("admin/mailboxes", { address: mailbox });
  const issued = await post("admin/agents", {
    name: "Agent",
    mailboxes: [mailbox],
    days: 1,
    scope: "read",
    tasks: true,
    outbound: "reply",
  });
  agent = new Mailroom(origin, issued.key);
  owner = issued.id;
  await api.configureAutomation(
    mailbox,
    {
      enabled: true,
      revision: null,
      rules: [
        ...["CANCEL-ORDER", "取消订单", "注文を取り消す", "Cancelar envío"].map(
          rule,
        ),
        {
          name: "Receipt",
          enabled: true,
          match: { sender: from, subject: "Check" },
          reply: { subject: "Received", text: "Opened", mode: "resend" },
          task: { category: "Review", owner },
        },
      ],
    },
    "resend",
  );
});

function part(type, body, encoding) {
  return [
    "--part",
    "Content-Type: text/" + type + "; charset=utf-8",
    "Content-Transfer-Encoding: " + encoding,
    "",
    encoding === "base64" ? Buffer.from(body).toString("base64") : body,
  ].join("\r\n");
}
async function deliver(id, plain, html, encoding = "base64") {
  const raw = [
    "From: " + from,
    "To: " + mailbox,
    "Subject: " + id,
    "Message-ID: <" + id + "@example.test>",
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="part"',
    "",
    part("plain", plain, encoding),
    part("html", html, encoding),
    "--part--",
    "",
  ].join("\r\n");
  const result = await fetch(
    origin +
      "/cdn-cgi/handler/email?" +
      new URLSearchParams({ from, to: mailbox }),
    { method: "POST", body: raw },
  );
  assert.ok(result.ok, await result.text());
  return (await api.list({ mailbox, limit: 1 })).items[0].id;
}
const thread = (id) => api.request("threads/" + id, { mailbox });
const runs = async () => (await api.automationRuns({ mailbox })).items;
const check = async (id, key) => {
  const [md, text, summary, task] = await Promise.all([
    agent.read({ mailbox, id }),
    api.read({ mailbox, id, format: "text" }),
    agent.list({ mailbox, q: key }),
    agent.task(mailbox, id),
  ]);
  assert.ok(md.content.includes(key));
  assert.ok(text.content.includes(key));
  assert.equal(text.bodyConflict, false);
  assert.ok(summary.items.some((item) => item.id === id));
  assert.equal(task.task.category, "Changes");
  assert.equal((await thread(id)).starred, true);
};

test("known placeholders use the meaningful HTML everywhere, including multilingual rules", async () => {
  const pairs = [
    ["Please view the HTML version of this email.", "CANCEL-ORDER"],
    ["请查看此邮件的 HTML 版本。", "取消订单"],
    ["このメールの HTML 版をご覧ください。", "注文を取り消す"],
    ["Consulta la versión HTML de este correo.", "Cancelar envío"],
  ];
  for (const [i, [placeholder, key]] of pairs.entries()) {
    const id = await deliver(
      "Meaning" + i,
      placeholder,
      "<p><b>" + key + "</b> 305</p>",
    );
    await check(id, key);
    const page = await api.request("threads", { mailbox, q: key });
    assert.equal(page.items[0].id, id);
    assert.equal(page.items[0].bodyConflict, false);
  }
  assert.equal((await runs()).length, 4);
});

test("formatting and transfer encoding do not override the business text", async () => {
  const id = await deliver(
    "Encoded",
    "CANCEL=2DORDER 305",
    "<div><strong>CANCEL-ORDER</strong> 305</div>",
    "quoted-printable",
  );
  await check(id, "CANCEL-ORDER");
  assert.equal(
    (await agent.read({ mailbox, id })).content,
    "**CANCEL-ORDER** 305",
  );
});

test("a conflict is readable under both formats, requires review and cannot auto-send", async () => {
  const id = await deliver(
    "Check57",
    "Ship item 57",
    "<p>CANCEL-ORDER 57</p><script>BAD</script>",
  );
  for (const format of ["text", "markdown"]) {
    const m = await agent.read({ mailbox, id, format });
    assert.equal(m.bodyConflict, true);
    assert.match(m.content, /Ship item 57/);
    assert.match(m.content, /CANCEL-ORDER 57/);
    assert.doesNotMatch(m.content, /BAD/);
  }
  assert.equal((await runs())[0].skipped, "conflict");
  assert.equal((await thread(id)).items[0].bodyConflict, true);
  assert.equal((await thread(id)).starred, false);
  assert.equal(calls.length, 0);
  const draft = await agent.reply({
    mailbox,
    replyToId: id,
    requestId: "conflict",
    text: "Please confirm.",
  });
  const path = "admin/outbox/" + draft.id;
  const { context } = await api.request(path);
  assert.equal(context.conflict, true);
  await post(
    path + "/approve",
    { revision: draft.revision, mode: draft.mode },
    409,
  );
  const candidate = await post(path + "/revise", {
    revision: draft.revision,
    text: draft.text,
    reason: "Ask for clarification",
    latest: id,
    receipt: 0,
    taskRevision: context.taskRevision,
    through: context.through,
  });
  assert.equal(candidate.context.stale, false);
  assert.equal(calls.length, 0);
});

test("non-boilerplate text is kept, disagreements without another match enter the queue", async () => {
  const id = await deliver(
    "Dispute",
    "CANCEL-ORDER 51. Please view the HTML version of this email.",
    "<p>Ship item 51</p>",
  );
  assert.equal((await agent.read({ mailbox, id })).bodyConflict, true);
  assert.ok((await api.task(mailbox, id)).task);
  assert.equal((await thread(id)).starred, false);
});

test("quoted requests, invisible content and unrelated letters never fire an order rule", async () => {
  const before = (await runs()).length;
  const samples = [
    [
      "Thanks\n\nOn Dec 20, customer wrote:\n> CANCEL-ORDER",
      "<div>Thanks</div><div class='gmail_quote'>On Dec 20, customer wrote:<blockquote>CANCEL-ORDER</blockquote></div>",
    ],
    [
      "Thanks\n> CANCEL-ORDER",
      "<p>Thanks</p><blockquote>CANCEL-ORDER</blockquote>",
    ],
    [
      "OK",
      "<p>OK</p><span hidden>CANCEL-ORDER</span><span style='visibility:hidden'>CANCEL-ORDER</span>",
    ],
    ["Thanks", "<p>Thanks</p>"],
  ];
  for (const [i, parts] of samples.entries()) {
    const id = await deliver("Ordinary" + i, ...parts);
    assert.equal((await agent.read({ mailbox, id })).bodyConflict, false);
    assert.equal((await thread(id)).starred, false);
  }
  assert.equal((await runs()).length, before);
  assert.equal(calls.length, 0);
});
