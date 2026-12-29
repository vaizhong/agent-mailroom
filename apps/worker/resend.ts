import type { Env } from "./auth";
import type { Draft } from "../../packages/core/outbox";

export function senderMode(env: Env, mailbox: string): Draft["mode"] {
  if (env.MAILROOM_DEMO === "1") return "demo";
  const allowed = env.OUTBOUND_FROM?.split(",").map((x) =>
    x.trim().toLowerCase(),
  );
  return env.RESEND_API_KEY && allowed?.includes(mailbox)
    ? "resend"
    : "disabled";
}
export function autoReplyMode(env: Env, mailbox: string): Draft["mode"] {
  const mode = senderMode(env, mailbox);
  if (mode !== "resend") return mode;
  return env.AUTO_REPLY_FROM?.split(",").some(
    (item) => item.trim().toLowerCase() === mailbox,
  )
    ? mode
    : "disabled";
}
export type Payload = Pick<
  Draft,
  "mailbox" | "to" | "subject" | "text" | "id"
> & {
  inReplyTo: string | null;
  threadRefs: string | null;
  automation?: string | null;
};
type Outcome = {
  state: "sent" | "simulated" | "failed" | "unknown";
  providerId?: string;
  reason?: string;
};

export async function transmit(env: Env, item: Payload): Promise<Outcome> {
  const mode = item.automation
    ? autoReplyMode(env, item.mailbox)
    : senderMode(env, item.mailbox);
  if (mode === "demo") return { state: "simulated" };
  if (mode !== "resend") throw new Error("Outbound sender is not configured");
  const headers = item.inReplyTo
    ? {
        "In-Reply-To": item.inReplyTo,
        References: item.threadRefs,
        ...(item.automation
          ? {
              "Auto-Submitted": "auto-replied",
              "X-Auto-Response-Suppress": "All",
            }
          : {}),
      }
    : undefined;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "mailroom/" + item.id,
      },
      body: JSON.stringify({
        from: item.mailbox,
        to: [item.to],
        subject: item.subject,
        text: item.text,
        headers,
      }),
    });
    if (!response.ok) {
      const status = response.status;
      return {
        state:
          status >= 500 || status === 408 || status === 409
            ? "unknown"
            : "failed",
        reason: "HTTP " + status,
      };
    }
    const result = await response.json<{ id?: string }>();
    if (typeof result.id === "string" && result.id)
      return { state: "sent", providerId: result.id };
  } catch {
    // A timeout can occur after acceptance. Never retry without another review.
  }
  return { state: "unknown", reason: "unconfirmed" };
}
