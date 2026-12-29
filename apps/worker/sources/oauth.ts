import type { OAuthProvider } from "../../../packages/core/sources";
import type { Env } from "../auth";
import { SyncFailure } from "./protocol";

export const gmailBase = "https://gmail.googleapis.com/gmail/v1/users/me";
export const graphBase = "https://graph.microsoft.com/v1.0/me";
export function clients(env: Env) {
  return {
    gmail: env.GOOGLE_CLIENT_SECRET ? env.GOOGLE_CLIENT_ID : undefined,
    outlook: env.MICROSOFT_CLIENT_SECRET ? env.MICROSOFT_CLIENT_ID : undefined,
  };
}

function check(response: Response) {
  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    throw new SyncFailure(
      "throttled",
      Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : undefined,
    );
  }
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
  if (res.status === 400) throw new SyncFailure("credentials");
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
    headers.set("Prefer", 'IdType="ImmutableId", odata.maxpagesize=5');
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
    if (
      error?.errors?.some((e) =>
        [
          "rateLimitExceeded",
          "userRateLimitExceeded",
          "dailyLimitExceeded",
        ].includes(e.reason),
      )
    )
      throw new SyncFailure("throttled");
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

export async function outlookAddress(access: string) {
  const response = await readApi(
    graphBase + "?$select=mail,userPrincipalName",
    access,
  );
  const profile = await response.json<{
    mail: string | null;
    userPrincipalName: string;
  }>();
  return profile.mail || profile.userPrincipalName;
}
