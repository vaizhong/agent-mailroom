import type { Outbound } from "../../packages/core/outbox";
export interface Env {
  DB: D1Database;
  MAILROOM_DEMO?: string;
  RESEND_API_KEY?: string;
  OUTBOUND_FROM?: string;
  AUTO_REPLY_FROM?: string;
  ADMIN_TOKEN: string;
  MAILROOM_SOURCE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_MCP_CLIENT_ID?: string;
  GOOGLE_MCP_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  CONSOLE_ORIGIN?: string;
  WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
}
export type Actor = {
  id: string;
  outbound: Outbound;
  tasks: boolean;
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

export function recipientOf(value: unknown) {
  if (typeof value !== "string" || /[\x00-\x1f\x7f]/.test(value)) return null;
  const trimmed = value.trim();
  if (!/^[\x21-\x7e]+$/.test(trimmed)) return null;
  const valueText = trimmed.toLowerCase();
  if (
    valueText.length > 254 ||
    !/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      valueText,
    ) ||
    valueText.includes("..") ||
    valueText.includes(".@")
  )
    return null;
  const at = trimmed.indexOf("@");
  return trimmed.slice(0, at) + valueText.slice(at);
}
export function addressOf(value: unknown) {
  const address = recipientOf(value);
  if (!address) throw new Problem(400, "Invalid mailbox address");
  return address.toLowerCase();
}

export async function digest(data: string | Uint8Array<ArrayBuffer>) {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export const admin: Actor = {
  id: "admin",
  scope: "admin",
  tasks: true,
  attachments: true,
  outbound: "none",
};

export async function authorize(request: Request, env: Env): Promise<Actor> {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([!-~]{32,256})$/)?.[1];
  if (!token) throw new Problem(401, "A valid bearer token is required");
  const hash = await digest(token);
  if (env.ADMIN_TOKEN?.length >= 32 && hash === (await digest(env.ADMIN_TOKEN)))
    return admin;
  const agent = await env.DB.prepare(
    "SELECT id,scope,attachments,outbound,tasks FROM agents WHERE key_hash=? AND revoked IS NULL AND expires>?",
  )
    .bind(hash, Date.now())
    .first<
      Omit<Actor, "attachments" | "tasks"> & {
        attachments: number;
        tasks: number;
      }
    >();
  if (!agent) throw new Problem(401, "Invalid or expired key");
  return {
    ...agent,
    tasks: agent.scope === "read" && agent.tasks === 1,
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

export async function input(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new Problem(415, "Use application/json");
  const body = await request.json<Record<string, unknown>>().catch(() => null);
  if (!body || Array.isArray(body) || typeof body !== "object")
    throw new Problem(400, "Expected a JSON object");
  return body;
}
