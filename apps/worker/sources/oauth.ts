import type { OAuthProvider } from "../../../packages/core/sources";
import type { Env } from "../auth";
import { batchSize, SyncFailure } from "./protocol";

export const gmailBase = "https://gmail.googleapis.com/gmail/v1/users/me";
export const graphBase = "https://graph.microsoft.com/v1.0/me";
export function googleClient(env: Env) {
  const id = env.GOOGLE_MCP_CLIENT_ID;
  if (id && id !== env.GOOGLE_CLIENT_ID && env.GOOGLE_MCP_CLIENT_SECRET)
    return id;
}

export function clients(env: Env) {
  return {
    gmail: env.GOOGLE_CLIENT_SECRET ? env.GOOGLE_CLIENT_ID : undefined,
    outlook: env.MICROSOFT_CLIENT_SECRET ? env.MICROSOFT_CLIENT_ID : undefined,
  };
}

function backoff(response: Response) {
  const header = response.headers.get("Retry-After")?.trim();
  if (!header) return;
  const ms = /^\d+$/.test(header)
    ? Number(header) * 1000
    : Date.parse(header) - Date.now();
  if (
    Number.isSafeInteger(ms) &&
    ms >= 0 &&
    ms <= Number.MAX_SAFE_INTEGER - Date.now()
  )
    return ms;
}

function check(response: Response) {
  if (response.status === 429)
    throw new SyncFailure("throttled", backoff(response));
  if (response.status === 503)
    throw new SyncFailure("unavailable", backoff(response));
  if (response.status === 401 || response.status === 403)
    throw new SyncFailure("credentials");
  if (!response.ok) throw new SyncFailure("unavailable");
  return response;
}

export async function exchange(
  env: Env,
  provider: OAuthProvider,
  grant:
    | { code: string; verifier: string; origin: string }
    | { refresh: string },
) {
  const google = provider === "gmail";
  const client = clients(env)[provider];
  const secret = google
    ? env.GOOGLE_CLIENT_SECRET
    : env.MICROSOFT_CLIENT_SECRET;
  if (!client || !secret) throw new SyncFailure("config");
  const params = new URLSearchParams({
    client_id: client,
    client_secret: secret,
  });
  if ("code" in grant) {
    params.set("grant_type", "authorization_code");
    params.set("redirect_uri", grant.origin + "/oauth");
    params.set("code", grant.code);
    params.set("code_verifier", grant.verifier);
  } else {
    params.set("grant_type", "refresh_token");
    params.set("refresh_token", grant.refresh);
  }
  const url = google
    ? "https://oauth2.googleapis.com/token"
    : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
    body: params,
    signal: AbortSignal.timeout(9000),
  });
  if (res.status === 400 || res.status === 401) {
    const body = await res.json<{ error?: string }>().catch(() => null);
    if (
      body?.error === "invalid_client" ||
      body?.error === "unauthorized_client"
    )
      throw new SyncFailure("config");
    if (
      body?.error === "temporarily_unavailable" ||
      body?.error === "server_error"
    )
      throw new SyncFailure("unavailable", backoff(res));
    throw new SyncFailure("credentials");
  }
  const token = await check(res).json<{
    access_token: string;
    refresh_token?: string;
  }>();
  const refresh =
    token.refresh_token ?? ("refresh" in grant ? grant.refresh : null);
  if (!token.access_token || !refresh) throw new SyncFailure("credentials");
  return { access: token.access_token, refresh };
}

export async function readApi(
  url: string,
  token: string,
  allowed: number[] = [],
) {
  const parsed = new URL(url);
  if (
    parsed.origin !== "https://gmail.googleapis.com" &&
    parsed.origin !== "https://graph.microsoft.com"
  )
    throw new SyncFailure("protocol");
  const headers = new Headers({ Authorization: "Bearer " + token });
  if (parsed.hostname === "graph.microsoft.com")
    headers.set(
      "Prefer",
      'IdType="ImmutableId", odata.maxpagesize=' + batchSize,
    );
  const res = await fetch(parsed, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  // Gmail reports both quota and authorization failures as HTTP 403.
  if (
    res.status === 403 &&
    parsed.hostname === "gmail.googleapis.com" &&
    res.headers.get("content-type")?.includes("application/json")
  ) {
    const { error } = await res.json<{
      error?: { errors?: { reason: string }[] };
    }>();
    if (error?.errors?.some((e) => e.reason === "accessNotConfigured"))
      throw new SyncFailure("config");
    if (
      error?.errors?.some((e) =>
        [
          "rateLimitExceeded",
          "userRateLimitExceeded",
          "dailyLimitExceeded",
        ].includes(e.reason),
      )
    )
      throw new SyncFailure("throttled", backoff(res));
  }
  return allowed.includes(res.status) ? res : check(res);
}

export async function gmailProfile(access: string) {
  const response = await readApi(gmailBase + "/profile", access);
  const profile = await response.json<{
    emailAddress: string;
    historyId: string;
  }>();
  if (!profile.emailAddress || !profile.historyId)
    throw new SyncFailure("protocol");
  return profile;
}

async function outlookAddress(access: string) {
  const response = await readApi(
    graphBase + "?$select=mail,userPrincipalName",
    access,
  );
  const profile = await response.json<{
    mail: string | null;
    userPrincipalName: string;
  }>();
  const address = profile.mail || profile.userPrincipalName;
  if (!address) throw new SyncFailure("protocol");
  return address;
}

// Opening a profile alone does not establish permission to read the Inbox.
export async function inspectInbox(provider: OAuthProvider, access: string) {
  if (provider === "gmail") {
    const profile = await gmailProfile(access);
    const response = await readApi(
      gmailBase +
        "/messages?labelIds=INBOX&maxResults=1&q=in%3Ainbox&fields=resultSizeEstimate",
      access,
    );
    const { resultSizeEstimate } = await response.json<{
      resultSizeEstimate: number;
    }>();
    if (!Number.isSafeInteger(resultSizeEstimate) || resultSizeEstimate < 0)
      throw new SyncFailure("protocol");
    return { address: profile.emailAddress, history: profile.historyId };
  }
  const address = await outlookAddress(access);
  const response = await readApi(
    graphBase + "/mailFolders/inbox?$select=id",
    access,
  );
  const folder = await response.json<{ id: string }>();
  if (!folder.id) throw new SyncFailure("protocol");
  return { address };
}
