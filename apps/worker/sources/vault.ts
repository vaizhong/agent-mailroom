import type { Env } from "../auth";
import type { Provider } from "../../../packages/core/sources";
import { SyncFailure } from "./protocol";

const utf8 = new TextEncoder();

export function keyStatus(env: Env) {
  if (!env.MAILROOM_SOURCE_KEY) return "missing";
  return /^[0-9a-f]{64}$/i.test(env.MAILROOM_SOURCE_KEY) ? "ready" : "invalid";
}

export function configured(env: Env) {
  return env.MAILROOM_DEMO !== "1" && keyStatus(env) === "ready";
}

async function key(env: Env) {
  if (!configured(env)) throw new SyncFailure("config");
  const bytes = Uint8Array.from(env.MAILROOM_SOURCE_KEY!.match(/../g)!, (hex) =>
    parseInt(hex, 16),
  );
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

interface Identity {
  provider: Provider | "google-session" | "google-prompt";
  mailbox: string;
}
function params({ provider, mailbox }: Identity, iv: Uint8Array<ArrayBuffer>) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: utf8.encode(provider + "\n" + mailbox),
  };
}

export async function seal(env: Env, identity: Identity, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    params(identity, iv),
    await key(env),
    utf8.encode(value),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(data)));
}
export async function unseal(env: Env, source: Identity & { secret: string }) {
  try {
    const data = Uint8Array.from(atob(source.secret), (c) => c.charCodeAt(0));
    const decoded = await crypto.subtle.decrypt(
      params(source, data.slice(0, 12)),
      await key(env),
      data.subarray(12),
    );
    return new TextDecoder().decode(decoded);
  } catch {
    throw new SyncFailure("config");
  }
}
