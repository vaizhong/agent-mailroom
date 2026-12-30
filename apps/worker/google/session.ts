import {
  googleDraftScope,
  googleReadScope,
  type GoogleSession,
} from "../../../packages/core/google";
import { type Env, Problem } from "../auth";
import { configured, seal, unseal } from "../sources/vault";
import { googleClient } from "../sources/oauth";
import { consoleOrigin } from "../sources/diagnostics";

interface Access {
  token: string;
  expires: number;
  drafts: boolean;
}

// This separate OAuth client never asks for offline access or stores a token in D1.
export async function open(
  env: Env,
  request: Request,
  mailbox: string,
  data: Record<string, unknown>,
): Promise<GoogleSession> {
  const { code, verifier, drafts } = data;
  const origin = consoleOrigin(env, request),
    client = googleClient(env);
  if (!client || !origin || !configured(env))
    throw new Problem(503, "Configure the Google MCP web client");
  if (
    typeof drafts !== "boolean" ||
    typeof code !== "string" ||
    !code ||
    code.length > 4096 ||
    typeof verifier !== "string" ||
    !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier)
  )
    throw new Problem(400, "Invalid Google authorization");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(9000),
    body: new URLSearchParams({
      client_id: client,
      client_secret: env.GOOGLE_MCP_CLIENT_SECRET!,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: origin + "/oauth",
    }),
  });
  if (!response.ok) throw new Problem(424, "Google authorization failed");
  const {
    access_token: token,
    expires_in,
    scope,
  } = await response.json<{
    access_token: string;
    scope: string;
    expires_in: number;
  }>();
  const scopes = new Set(scope?.split(" "));
  if (
    !token ||
    !Number.isFinite(expires_in) ||
    expires_in < 60 ||
    !scopes.has(googleReadScope) ||
    (drafts && !scopes.has(googleDraftScope))
  )
    throw new Problem(424, "Required Google permission missing");
  const profile = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: "Bearer " + token },
      redirect: "manual",
      signal: AbortSignal.timeout(9000),
    },
  );
  if (!profile.ok) throw new Problem(424, "Cannot verify Google account");
  const user = await profile.json<{ email: string; email_verified: boolean }>();
  if (user.email_verified !== true || user.email?.toLowerCase() !== mailbox)
    throw new Problem(422, "Google account mismatch");
  const expires = Date.now() + Math.min(900, expires_in - 30) * 1000;
  const session = await seal(
    env,
    { provider: "google-session", mailbox },
    JSON.stringify({ token, expires, drafts, client }),
  );
  return { mailbox, expires, drafts, session };
}

export async function access(
  env: Env,
  mailbox: string,
  secret: string,
): Promise<Access> {
  const raw = await unseal(env, {
    mailbox,
    provider: "google-session",
    secret,
  }).catch(() => {
    throw new Problem(410, "Invalid Google session");
  });
  const session = JSON.parse(raw) as Access & { client: string };
  if (session.expires <= Date.now() || session.client !== googleClient(env))
    throw new Problem(410, "Google session expired");
  return session;
}
