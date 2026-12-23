export interface Env {
  DB: D1Database;
  ADMIN_TOKEN: string;
  WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
}
export type Actor = {
  id: string;
  attachments: boolean;
  scope: "admin" | "read" | "headers";
};

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function addressOf(value: unknown) {
  const valueText = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (
    valueText.length > 254 ||
    !/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      valueText,
    ) ||
    valueText.includes("..") ||
    valueText.includes(".@")
  )
    throw new Problem(400, "Invalid mailbox address");
  return valueText;
}

export async function digest(data: string | Uint8Array<ArrayBuffer>) {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function authorize(request: Request, env: Env): Promise<Actor> {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([!-~]{32,256})$/)?.[1];
  if (!token) throw new Problem(401, "A valid bearer token is required");
  const hash = await digest(token);
  if (env.ADMIN_TOKEN?.length >= 32 && hash === (await digest(env.ADMIN_TOKEN)))
    return { id: "admin", scope: "admin", attachments: true };
  const agent = await env.DB.prepare(
    "SELECT id,scope,attachments FROM agents WHERE key_hash=? AND revoked IS NULL AND expires>?",
  )
    .bind(hash, Date.now())
    .first<Omit<Actor, "attachments"> & { attachments: number }>();
  if (!agent) throw new Problem(401, "Invalid or expired key");
  return {
    ...agent,
    attachments: agent.scope === "read" && agent.attachments === 1,
  };
}

export function audit(
  db: D1Database,
  actor: Actor,
  action: string,
  mailbox: string | null,
  target: string | null = null,
) {
  return db
    .prepare(
      "INSERT INTO audit(actor,action,mailbox,target,at) VALUES(?,?,?,?,?)",
    )
    .bind(actor.id, action, mailbox, target, Date.now());
}
