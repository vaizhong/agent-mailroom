import { type TextKey } from "../i18n";
import {
  googleDraftScope,
  googleReadScope,
} from "../../../packages/core/google";
import type { OAuthProvider } from "../../../packages/core/sources";

export class ConsentError extends Error {
  constructor(readonly key: TextKey) {
    super(key);
  }
}

function random() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

// Keep the admin session and PKCE verifier in the opening tab, including
// when the identity provider isolates the popup via Cross-Origin-Opener-Policy.
export async function authorize(
  provider: OAuthProvider,
  client: string,
  mailbox: string,
  signal: AbortSignal,
  temporary?: "read" | "draft",
) {
  const popup = window.open(
    "about:blank",
    "_blank",
    "popup,width=560,height=740",
  );
  if (!popup) throw new ConsentError("allowPopup");
  popup.opener = null;
  const state = random(),
    verifier = random();
  const channel = new BroadcastChannel("mailroom." + state);
  try {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier),
    );
    const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    const gmail = provider === "gmail";
    const url = new URL(
      gmail
        ? "https://accounts.google.com/o/oauth2/v2/auth"
        : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    );
    url.search = new URLSearchParams({
      client_id: client,
      redirect_uri: location.origin + "/oauth",
      response_type: "code",
      scope: gmail
        ? temporary
          ? [
              "openid",
              "email",
              googleReadScope,
              ...(temporary === "draft" ? [googleDraftScope] : []),
            ].join(" ")
          : googleReadScope
        : "offline_access User.Read Mail.Read",
      login_hint: mailbox,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      // Let Google request consent for new scopes on an interactive visit.
      // Only persistent sync needs a new offline grant on reconnection.
      ...(gmail
        ? temporary
          ? { access_type: "online" }
          : { access_type: "offline", prompt: "consent" }
        : { response_mode: "query" }),
    }).toString();
    signal.throwIfAborted();
    const code = await new Promise<string>((resolve, reject) => {
      channel.onmessage = ({ data }) => {
        if (data?.state !== state) return;
        if (data.code) resolve(data.code);
        else reject(new ConsentError("consentIncomplete"));
      };
      signal.addEventListener(
        "abort",
        () => reject(new ConsentError("consentTimeout")),
        { once: true },
      );
      popup.location.replace(url.href);
    });
    return { code, verifier };
  } finally {
    channel.close();
    popup.close();
  }
}
