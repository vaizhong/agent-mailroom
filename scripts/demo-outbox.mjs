import { deliver } from "./runtime.mjs";
import { Mailroom } from "../dist/sdk.mjs";

export async function seedDrafts({ db, origin, token }, mailbox) {
  if (
    await db
      .prepare("SELECT 1 FROM outbox WHERE request_id='demo-meeting'")
      .first()
  )
    return;
  const subject = "Can we move our meeting?";
  await deliver(
    origin,
    mailbox,
    subject,
    "<p>Could we move the call to Friday at 10 AM UTC?</p><p>Thanks,<br>Alex</p>",
    "alex@example.test",
  );
  const admin = new Mailroom(origin, token);
  const [parent] = (await admin.list({ mailbox, q: subject })).items;
  const response = await fetch(origin + "/v1/admin/agents", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "Support · Demo",
      mailboxes: [mailbox],
      days: 365,
      scope: "read",
      outbound: "compose",
    }),
  });
  if (!response.ok) throw new Error("Could not prepare demo agent");
  const api = new Mailroom(origin, (await response.json()).key);
  await api.compose({
    mailbox,
    requestId: "demo-update",
    to: "lily@example.test",
    subject: "Weekly summaries are ready",
    text: "Hi Lily,\n\nWeekly summaries are now available in your workspace. Would you like a quick walkthrough?\n\nCustomer support",
  });
  await api.reply({
    mailbox,
    requestId: "demo-meeting",
    replyToId: parent.id,
    text: "Hi Alex,\n\nFriday at 10 AM UTC works for us. See you then!\n\nCustomer support",
  });
}
