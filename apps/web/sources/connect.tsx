import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, LockKeyhole } from "lucide-react";
import { Modal } from "../forms";
import { hasMailboxAccess } from "../agent-access";
import { type ConsoleApi, describe } from "../api";
import type { Agent, Mailbox } from "../../../packages/core/contracts";
import {
  providers,
  imapDomains,
  providerOrder,
  type MailSource,
  type Provider,
  type SourceOverview,
} from "../../../packages/core/sources";
import { authorize, ConsentError } from "./authorize";

export function ProviderPicker({
  provider,
  choose,
  disabled,
}: {
  provider: Provider;
  choose: (value: Provider) => void;
  disabled?: boolean;
}) {
  return (
    <div className="providers" role="group" aria-label="邮箱服务商">
      {providerOrder.map((p) => (
        <button
          type="button"
          key={p}
          aria-pressed={p === provider}
          disabled={disabled}
          onClick={() => choose(p)}
        >
          {providers[p]}
        </button>
      ))}
    </div>
  );
}
const hints = {
  gmail: "name@gmail.com",
  outlook: "name@outlook.com",
  qq: "name@qq.com",
  "163": "name@163.com",
};
const failure: Record<number, string> = {
  400: "请核对邮箱地址、授权码和导入范围。",
  409: "邮箱已存在或正在同步，请刷新后确认连接状态。",
  422: "授权账户与填写的邮箱不一致，请填写该账户的主邮箱地址。",
  424: "服务商拒绝授权，请确认已允许访问，或重新生成客户端授权码。",
  429: "服务商暂时限制了请求频率，请稍后再试。",
  502: "无法连接收件箱，请核对邮箱服务设置和服务端网络。",
  503: "接入配置不完整，请检查服务端密钥。",
};

export function ConnectMailbox({
  api,
  boxes,
  agents,
  overview,
  initial,
  reconnect,
  diagnose,
  close,
  done,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  agents: Agent[];
  overview: SourceOverview;
  initial?: Provider;
  reconnect?: MailSource;
  diagnose: (provider: Provider) => void;
  close: () => void;
  done: (address: string, deferred: boolean) => void;
}) {
  const [provider, choose] = useState<Provider>(
    reconnect?.provider ?? initial ?? "gmail",
  );
  const [value, setAddress] = useState(reconnect?.mailbox ?? "");
  const [error, fail] = useState("");
  const [busy, wait] = useState<"authorize" | "connect">();
  const controller = useRef<AbortController>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const mailbox = value.trim().toLowerCase();
  const exists = boxes.some((b) => b.address === mailbox);
  const connected =
    !reconnect && overview.sources.some((c) => c.mailbox === mailbox);
  const grants = agents.filter((a) => hasMailboxAccess(a, mailbox));
  const oauth = provider === "gmail" || provider === "outlook";
  const mismatch = oauth && overview.callback !== location.origin + "/oauth";
  const configured =
    overview.enabled && !mismatch && (!oauth || !!overview.oauth[provider]);
  const domains = oauth ? undefined : imapDomains[provider];
  const invalidDomain =
    domains &&
    mailbox.includes("@") &&
    !domains.includes(mailbox.split("@")[1]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !configured || connected || invalidDomain) return;
    const fields = new FormData(event.currentTarget);
    const abort = new AbortController();
    controller.current = abort;
    fail("");
    try {
      wait(oauth ? "authorize" : "connect");
      const auth = oauth
        ? await authorize(
            provider,
            overview.oauth[provider]!,
            mailbox,
            AbortSignal.any([abort.signal, AbortSignal.timeout(300000)]),
          )
        : { code: String(fields.get("code")).trim() };
      if (abort.signal.aborted) return;
      wait("connect");
      const defer = fields.has("defer");
      const result = await api.change<{ deferred?: boolean }>(
        "sources/connect",
        {
          mailbox,
          provider,
          ...auth,
          days: Number(fields.get("days")),
          existing: exists,
          reconnect: !!reconnect,
          defer,
        },
      );
      done(mailbox, !!result.deferred);
    } catch (e) {
      if (abort.signal.aborted) return;
      const status = (e as { status?: number }).status;
      fail(
        status
          ? (failure[status] ?? describe(e))
          : e instanceof ConsentError
            ? e.message
            : "连接未完成，请检查网络和服务端配置。",
      );
    } finally {
      if (!abort.signal.aborted) wait(undefined);
    }
  }
  return (
    <Modal
      title={reconnect ? "重新授权" : "接入已有邮箱"}
      close={close}
      busy={busy === "connect"}
    >
      <form className="stack connect-source" onSubmit={submit}>
        {!reconnect && (
          <ProviderPicker
            provider={provider}
            disabled={!!busy}
            choose={(p) => {
              choose(p);
              fail("");
              setAddress("");
            }}
          />
        )}
        <p>
          <LockKeyhole /> 只读取{providers[provider]}
          的收件箱。已读、归档和分派只在 Mailroom 生效，不会自动发信。
        </p>
        {overview.demo ? (
          <p className="notice">
            演示环境仅使用示例邮件。请在正式或本地开发实例配置接入密钥后连接真实邮箱。
          </p>
        ) : !overview.enabled ? (
          <p className="notice">
            请先在服务端配置 MAILROOM_SOURCE_KEY，再接入邮箱。
          </p>
        ) : mismatch ? (
          <p className="notice">
            控制台地址与 OAuth 回调不匹配，请在接入自检中核对地址。
          </p>
        ) : !configured ? (
          <p className="notice">
            请先设置 {provider === "gmail" ? "Google" : "Microsoft"} OAuth
            应用的客户端 ID 和密钥。回调地址为{" "}
            <code>{location.origin}/oauth</code>
          </p>
        ) : null}
        {!configured && (
          <button
            className="outline"
            type="button"
            onClick={() => diagnose(provider)}
          >
            查看接入自检
          </button>
        )}
        <label>
          邮箱地址
          <input
            type="email"
            name="mailbox"
            autoComplete="off"
            value={value}
            aria-invalid={invalidDomain || undefined}
            placeholder={hints[provider]}
            required
            readOnly={!!reconnect}
            disabled={!!busy || !configured}
            onChange={(e) => {
              setAddress(e.target.value);
              fail("");
            }}
          />
        </label>
        {invalidDomain && (
          <small role="alert">
            {providers[provider]} 支持 {domains.join("、")} 地址。
          </small>
        )}
        {!oauth && (
          <label key={provider}>
            客户端授权码
            <input
              type="password"
              name="code"
              required
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              disabled={!!busy || !configured}
              placeholder="在邮箱设置中生成的授权码"
            />
            <small>
              先在{providers[provider]}开启
              IMAP，生成专用授权码。请勿输入邮箱登录密码。
            </small>
          </label>
        )}
        {!reconnect && (
          <label>
            首次同步
            <select
              name="days"
              defaultValue="7"
              disabled={!!busy || !configured}
            >
              <option value="0">只接收后续来信</option>
              <option value="7">最近 7 天</option>
              <option value="30">最近 30 天</option>
            </select>
          </label>
        )}
        {!reconnect && (
          <label className="confirm-source">
            <input
              type="checkbox"
              name="defer"
              disabled={!!busy || !configured}
            />
            <span>先配置负责人，暂不同步。设置好 Agent 后再开始导入。</span>
          </label>
        )}
        {connected ? (
          <p role="alert">此邮箱已接入。请在邮箱管理中重新授权。</p>
        ) : (
          exists &&
          !reconnect && (
            <label key={mailbox} className="confirm-source">
              <input type="checkbox" required disabled={!!busy} />
              <span>
                合并到已有邮箱。已有权限和任务规则将作用于导入邮件。
                {grants.length > 0 &&
                  "已授权给 " + grants.map((a) => a.name).join("、") + "。"}
              </span>
            </label>
          )
        )}
        {reconnect && (
          <small>
            保留原有邮件和同步进度。
            {reconnect.paused && reconnect.error !== "credentials"
              ? "授权后仍保持暂停。"
              : "授权成功后继续同步。"}
          </small>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={!configured || !!busy || connected || invalidDomain}
        >
          {busy === "connect"
            ? "正在验证邮箱…"
            : busy === "authorize"
              ? "请在授权窗口确认…"
              : oauth
                ? "前往 " + providers[provider] + " 授权"
                : "验证并连接"}
          {oauth && !busy && <ArrowUpRight />}
        </button>
      </form>
    </Modal>
  );
}
