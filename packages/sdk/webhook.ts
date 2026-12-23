export interface ReceivedEvent {
  type: "message.received";
  id: string;
  mailbox: string;
  received: number;
}

// Pass the unchanged HTTP request body. Deduplicate accepted events by id.
export async function verifyWebhook(
  body: string,
  headers: Headers,
  secret: string,
): Promise<ReceivedEvent | null> {
  const timestamp = headers.get("X-Mailroom-Timestamp");
  const signature = headers.get("X-Mailroom-Signature");
  if (
    !secret ||
    secret.length < 32 ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300 ||
    !signature ||
    !/^sha256=[0-9a-f]{64}$/.test(signature)
  )
    return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.slice(7).match(/../g)!, (pair) =>
    Number.parseInt(pair, 16),
  );
  if (
    !(await crypto.subtle.verify(
      "HMAC",
      key,
      bytes,
      encoder.encode(timestamp + "." + body),
    ))
  )
    return null;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (
    data?.type !== "message.received" ||
    typeof data.mailbox !== "string" ||
    !Number.isSafeInteger(data.received) ||
    typeof data.id !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.id)
  )
    return null;
  return data;
}
