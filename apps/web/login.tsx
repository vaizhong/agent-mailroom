import { useCopy, useFeedback } from "./i18n";
import "./login.css";
import { LoginArt } from "./login-art";
import { LanguageSelector } from "./i18n/selector";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CircleHelp, Eye, EyeOff } from "lucide-react";
import { ConsoleApi, describe } from "./api";

export function Brand() {
  return (
    <div className="brand">
      <img className="brand-plane" src="/assets/mark.svg" alt="" />
      Agent Mailroom
    </div>
  );
}

const saved = "mailroom.remember";
export const lastBox = "mailroom.lastMailbox";

function Login({
  enter,
  message,
}: {
  enter: (api: ConsoleApi) => void;
  message: string;
}) {
  const ui = useCopy();
  const [busy, wait] = useState(false);
  const [error, fail] = useFeedback();
  const [visible, reveal] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const token = String(data.get("token")).trim();
    if (!/^[!-~]{32,256}$/.test(token)) return fail("tokenIncomplete");
    wait(true);
    fail("");
    try {
      let api = new ConsoleApi(token);
      if (data.has("remember")) {
        await api.session("POST");
        api = new ConsoleApi();
      }
      if ((await api.me()).scope !== "admin") return fail("adminOnly");
      if (api.remembered) localStorage.setItem(saved, "1");
      enter(api);
    } catch (err) {
      fail(describe(err));
    } finally {
      wait(false);
    }
  }
  return (
    <main className="login">
      <header>
        <Brand />
        <LanguageSelector />
      </header>
      <LoginArt />
      <form className="login-form stack" onSubmit={submit}>
        <div className="login-intro">
          <h1>{ui.signIn}</h1>
          <p>{ui.signInHelp}</p>
        </div>
        <input
          type="hidden"
          name="username"
          value="admin"
          autoComplete="username"
        />
        <label htmlFor="token">{ui.adminToken}</label>
        <div className="login-token">
          <input
            id="token"
            autoFocus
            type={visible ? "text" : "password"}
            name="token"
            placeholder={ui.pasteToken}
            required
            autoComplete="current-password"
            spellCheck={false}
            autoCapitalize="none"
          />
          <button
            type="button"
            aria-label={visible ? ui.hideToken : ui.showToken}
            onClick={() => reveal(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        {location.protocol === "https:" && (
          <label className="check">
            <input name="remember" type="checkbox" />
            {ui.rememberDevice}
          </label>
        )}
        {(error || message) && <p role="alert">{error || message}</p>}
        <button disabled={busy} className="primary">
          {busy ? ui.verifying : ui.enterInbox}
          <ArrowRight />
        </button>
        <details>
          <summary>
            <CircleHelp />
            {ui.tokenLocation}
          </summary>
          <p>{ui.tokenHelp}</p>
        </details>
      </form>
    </main>
  );
}

export function SignIn({
  children,
}: {
  children: (api: ConsoleApi, exit: () => void) => ReactNode;
}) {
  const ui = useCopy();
  const [api, enter] = useState<ConsoleApi>();
  const [checking, check] = useState(
    () => location.protocol === "https:" && localStorage.getItem(saved) === "1",
  );
  const [message, notify] = useFeedback();
  const [leaving, leave] = useState(false);
  function clear() {
    localStorage.removeItem(saved);
    sessionStorage.removeItem(lastBox);
    enter(undefined);
  }
  function expired() {
    clear();
    notify("sessionExpired");
  }
  useEffect(() => {
    if (!checking) return;
    const current = new ConsoleApi();
    const c = new AbortController();
    current
      .me(c.signal)
      .then((actor) => {
        if (!c.signal.aborted && actor.scope === "admin") enter(current);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        if (e.status === 401) expired();
        else notify(describe(e));
      })
      .finally(() => {
        if (!c.signal.aborted) check(false);
      });
    return () => c.abort();
  }, [checking]);
  useEffect(() => {
    if (!api) return;
    api.onExpire = expired;
    const logout = (e: StorageEvent) => {
      if (api.remembered && e.key === saved && !e.newValue) clear();
    };
    window.addEventListener("storage", logout);
    return () => {
      api.onExpire = undefined;
      window.removeEventListener("storage", logout);
    };
  }, [api]);
  async function exit() {
    if (!api || leaving) return;
    leave(true);
    try {
      if (api.remembered) await api.session("DELETE");
      clear();
      notify("");
    } catch {
      notify("signOutFailed");
    } finally {
      leave(false);
    }
  }
  if (checking)
    return (
      <main className="login" role="status">
        {ui.restoreSession}
      </main>
    );
  if (!api)
    return (
      <Login
        message={message}
        enter={(a) => {
          notify("");
          enter(a);
        }}
      />
    );
  return (
    <>
      {message && (
        <button className="logout-retry" onClick={exit}>
          {message}
        </button>
      )}
      {children(api, exit)}
    </>
  );
}
