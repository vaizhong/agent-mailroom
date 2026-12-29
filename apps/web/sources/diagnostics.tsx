import { useEffect, useState, type ReactNode } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  RefreshCw,
  Activity,
} from "lucide-react";
import {
  providers,
  sourceErrors,
  type Provider,
  type MailSource,
  type SourceDiagnostics,
  type SourceCheck,
} from "../../../packages/core/sources";
import { type ConsoleApi, describe, stamp } from "../api";
import { CopyValue, Modal } from "../forms";
import { ProviderPicker } from "./connect";
import { sourceStatus } from "./controls";

function Check({
  title,
  pass,
  children,
}: {
  title: string;
  pass?: boolean;
  children: ReactNode;
}) {
  const Icon =
    pass === undefined ? CircleDashed : pass ? CircleCheck : CircleAlert;
  return (
    <li data-pass={pass}>
      <Icon aria-hidden="true" />
      <div>
        <b>{title}</b>
        <p>{children}</p>
      </div>
    </li>
  );
}

function Scheduler({ health }: { health: SourceDiagnostics }) {
  const { lastTick, pending, overdue } = health.scheduler;
  if (health.demo || health.key !== "ready") return null;
  const fresh = !!lastTick && Date.now() - lastTick < 3 * 60000;
  return (
    <Check
      title="自动同步"
      pass={lastTick ? fresh && overdue === 0 : undefined}
    >
      {!lastTick
        ? "未收到定时触发。首次启动请等一分钟，再检查 Cron 设置。"
        : !fresh
          ? "最近触发于 " +
            stamp(lastTick) +
            "，请检查每分钟的 Cron 或本地进程。"
          : overdue
            ? overdue + " 个邮箱已等待超过 3 分钟，请检查任务积压。"
            : "最近触发于 " +
              stamp(lastTick) +
              "，" +
              (pending
                ? pending + " 个邮箱等待同步。"
                : "当前没有排队的邮箱。")}
    </Check>
  );
}

export function Diagnostics({
  api,
  initial,
  source,
  assigned,
  close,
  connect,
  refresh,
}: {
  api: ConsoleApi;
  initial?: Provider;
  source?: MailSource;
  assigned: boolean;
  close: () => void;
  connect: (provider: Provider) => void;
  refresh: () => void;
}) {
  const [provider, choose] = useState<Provider>(
    source?.provider ?? initial ?? "gmail",
  );
  const [health, set] = useState<SourceDiagnostics>();
  const [result, report] = useState<SourceCheck>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [tick, rerun] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fail("");
    api
      .sourceDiagnostics(c.signal)
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, tick]);
  async function test(source: MailSource) {
    wait(true);
    fail("");
    report(undefined);
    try {
      report(await api.checkSource(source.mailbox));
    } catch (e) {
      const status = (e as { status?: number }).status;
      fail(
        status === 409
          ? "邮箱正在同步或已断开，请稍后重试。"
          : status === 429
            ? "服务商要求等待，请按提示时间重试。"
            : describe(e),
      );
    } finally {
      wait(false);
      refresh();
    }
  }
  const config = health?.providers[provider];
  const oauth = provider === "gmail" || provider === "outlook";
  const callbackOK = !oauth || health?.callback === location.origin + "/oauth";
  const ready = config?.ready && callbackOK;
  const showSetup = !source || !ready;
  const ownerInvalid = source && health?.invalidOwners.includes(source.mailbox);
  const blocked = source?.retryAfter && source.retryAfter > Date.now();
  return (
    <Modal title={source ? "连接自检" : "接入自检"} close={close} busy={busy}>
      <div className="stack source-check">
        {source ? (
          <p className="check-address">
            {providers[provider]} · {source.mailbox}
          </p>
        ) : (
          <ProviderPicker provider={provider} choose={choose} />
        )}
        {!health && !error && <p role="status">正在检查服务端配置…</p>}
        {health && config && (
          <>
            <ul>
              {showSetup && (
                <>
                  {health.demo ? (
                    <Check title="演示环境">
                      演示数据与真实邮箱隔离。请在本地开发或正式实例中接入。
                    </Check>
                  ) : (
                    <Check title="凭据加密" pass={health.key === "ready"}>
                      {health.key === "ready"
                        ? "邮箱接入密钥已配置，格式正确。"
                        : health.key === "missing"
                          ? "请在服务端设置 MAILROOM_SOURCE_KEY。"
                          : "MAILROOM_SOURCE_KEY 应为 64 个十六进制字符。"}
                    </Check>
                  )}
                  {oauth ? (
                    <>
                      <Check
                        title={providers[provider] + " 授权应用"}
                        pass={
                          health.demo ? undefined : config.missing.length === 0
                        }
                      >
                        {config.missing.length
                          ? "待配置 " + config.missing.join("、")
                          : "已设置客户端 ID 和密钥，授权时验证有效性。"}
                      </Check>
                      <Check title="OAuth 回调地址" pass={callbackOK}>
                        {!callbackOK
                          ? "请使用 HTTPS 或与配置一致的本机地址打开控制台。"
                          : "请核对服务商后台登记的回调地址。"}
                      </Check>
                    </>
                  ) : (
                    <Check title="IMAP 只读接入">
                      请在{providers[provider]}中开启
                      IMAP，生成客户端授权码。连接时通过 TLS 访问{" "}
                      {provider === "qq" ? "imap.qq.com" : "imap.163.com"}:993。
                    </Check>
                  )}
                </>
              )}
              <Scheduler health={health} />
              {source && (
                <>
                  <Check
                    title="默认分派"
                    pass={assigned ? !ownerInvalid : undefined}
                  >
                    {ownerInvalid
                      ? "当前 Agent 权限已失效，请重新选择负责人。"
                      : assigned
                        ? "负责人可读正文并接收任务。"
                        : "未设置默认负责人，可在管理邮箱中选择。"}
                  </Check>
                  <Check
                    title="同步状态"
                    pass={
                      source.error
                        ? false
                        : source.paused || !source.synced
                          ? undefined
                          : true
                    }
                  >
                    {sourceStatus(source)}
                    {source.attempted &&
                      source.error &&
                      " · 上次尝试 " + stamp(source.attempted)}
                  </Check>
                </>
              )}
              {!source && health.invalidOwners.length > 0 && (
                <Check title="默认分派" pass={false}>
                  {health.invalidOwners.join("、")} 的负责人权限已失效。
                </Check>
              )}
            </ul>
            {showSetup && oauth && health.callback && (
              <div className="callback">
                <code>{health.callback}</code>
                <CopyValue value={health.callback} label="复制" />
              </div>
            )}
            {source && !result && (
              <p className="probe-note">
                仅验证授权和收件箱访问，不下载正文，不启动同步。
              </p>
            )}
            {result && (
              <p className="probe-result" role="status" data-pass={result.ok}>
                {result.ok
                  ? "连接正常，收件箱可读取 · " + stamp(result.checkedAt)
                  : sourceErrors[result.error]}
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="check-actions">
          {source ? (
            <>
              <button
                disabled={busy || !ready || !!blocked || source.syncing}
                onClick={() => connect(provider)}
              >
                重新授权
              </button>
              <button
                className="primary"
                disabled={busy || !ready || !!blocked || source.syncing}
                onClick={() => test(source)}
              >
                <Activity />
                {busy ? "正在测试…" : "测试连接"}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  set(undefined);
                  rerun((n) => n + 1);
                }}
                disabled={!health && !error}
              >
                <RefreshCw />
                重新检查
              </button>
              <button
                className="primary"
                disabled={!ready}
                onClick={() => connect(provider)}
              >
                接入 {providers[provider]}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
