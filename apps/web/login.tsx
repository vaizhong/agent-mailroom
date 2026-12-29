import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CircleHelp, Eye, EyeOff } from "lucide-react";
import { ConsoleApi, describe } from "./api";

export function Brand() {
  return (
    <div className="brand">
      <svg className="brand-plane" viewBox="0 0 42 38" aria-hidden="true">
        <path
          fill="#f65320"
          d="M0 13.8 41.5 0 14.9 19.7zM16.8 21.7 41.5 0 29.7 35.8 22 27z"
        />
        <path fill="#c7340c" d="m16.8 21.7.1 12.1 5.1-6.8z" />
      </svg>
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
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [visible, reveal] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const token = String(data.get("token")).trim();
    if (!/^[!-~]{32,256}$/.test(token)) return fail("请粘贴完整的管理员令牌。");
    wait(true);
    fail("");
    try {
      let api = new ConsoleApi(token);
      if (data.has("remember")) {
        await api.session("POST");
        api = new ConsoleApi();
      }
      if ((await api.me()).scope !== "admin")
        return fail("请使用管理员令牌，Agent 密钥无法登录。");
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
      <form className="card stack" onSubmit={submit}>
        <Brand />
        <h1>登录邮箱</h1>
        <input
          type="hidden"
          name="username"
          value="admin"
          autoComplete="username"
        />
        <label htmlFor="token">管理员令牌</label>
        <div className="login-token">
          <input
            id="token"
            autoFocus
            type={visible ? "text" : "password"}
            name="token"
            placeholder="粘贴管理员令牌"
            required
            autoComplete="current-password"
            spellCheck={false}
            autoCapitalize="none"
          />
          <button
            type="button"
            aria-label={visible ? "隐藏令牌" : "显示令牌"}
            onClick={() => reveal(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        {location.protocol === "https:" && (
          <label className="check">
            <input name="remember" type="checkbox" />
            在此设备保持登录 8 小时
          </label>
        )}
        {(error || message) && <p role="alert">{error || message}</p>}
        <button disabled={busy} className="primary">
          {busy ? "正在验证…" : "进入邮箱"}
          <ArrowRight />
        </button>
        <details>
          <summary>
            <CircleHelp />
            在哪找到令牌？
          </summary>
          <p>
            本地运行请查看启动终端显示的文件位置。命令行部署请打开
            .mailroom/production.secrets.json。按钮部署请使用配置时填写的
            ADMIN_TOKEN。
          </p>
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
  const [api, enter] = useState<ConsoleApi>();
  const [checking, check] = useState(
    () => location.protocol === "https:" && localStorage.getItem(saved) === "1",
  );
  const [message, notify] = useState("");
  const [leaving, leave] = useState(false);
  function clear() {
    localStorage.removeItem(saved);
    sessionStorage.removeItem(lastBox);
    enter(undefined);
  }
  function expired() {
    clear();
    notify("登录已过期，请重新登录。");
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
      notify("退出失败，请检查连接后重试");
    } finally {
      leave(false);
    }
  }
  if (checking)
    return (
      <main className="login" role="status">
        正在恢复登录…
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
