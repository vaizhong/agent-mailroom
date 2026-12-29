import "./style.css";
import { useEffect, useState } from "react";
import { FlaskConical, Pause, Play, Plus } from "lucide-react";
import type {
  Agent,
  AutomationConfig,
  AutomationRule,
  AutomationSettings,
  Mailbox,
} from "../../../packages/core/contracts";
import type { MailTarget } from "../../../packages/core/threads";
import { ConsoleApi, describe } from "../api";
import { MailboxPicker } from "../mailbox-picker";
import { Modal } from "../forms";
import { RuleEditor } from "./editor";
import { RuleList } from "./rule-list";
import { RulePreview } from "./preview";
import { Runs } from "./runs";

type Props = {
  api: ConsoleApi;
  mailbox?: string;
  boxes: Mailbox[];
  agents: Agent[];
  tick: number;
  select: (address: string) => void;
  jump: (target: MailTarget) => void;
};
const tabs = { rules: "规则", waiting: "待执行", runs: "运行记录" };
const issues: Record<number, string> = {
  400: "请检查规则名称、发件人、处理动作和时间范围。",
  409: "此邮箱的规则已变化，请关闭窗口并刷新后再编辑。",
  412: "请检查当前自动回复模式，重新核对启用的模板。",
  422: "有负责人已过期或无本邮箱的任务权限，请重新选择。",
};
function replies(config: AutomationConfig) {
  return config.enabled ? config.rules.filter((r) => r.enabled && r.reply) : [];
}
interface Proposal {
  config: AutomationConfig;
  action: string;
  cancelling: boolean;
}

export function AutomationCenter({
  api,
  mailbox,
  boxes,
  agents,
  tick,
  select,
  jump,
}: Props) {
  const [config, set] = useState<AutomationSettings>();
  const [tab, view] = useState<keyof typeof tabs>("rules");
  const [editing, edit] = useState<number>();
  const [preview, show] = useState(false);
  const [proposal, review] = useState<Proposal>();
  const [version, refresh] = useState(0);
  const [busy, wait] = useState(false);
  const [notice, say] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    if (!mailbox) return;
    const c = new AbortController();
    fail("");
    api
      .automation(mailbox, c.signal)
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, mailbox, tick, version]);

  if (!mailbox) return <div className="panel empty">请先创建邮箱</div>;
  if (!config) return error ? <p role="alert">{error}</p> : <p>读取规则中…</p>;
  const current = config,
    address = mailbox;
  const enabled = current.rules.filter((r) => r.enabled).length;
  const mode = current.mode;
  const canEdit = !busy && current.rules.length < 20;
  function dismiss() {
    edit(undefined);
    fail("");
  }
  async function save(next: AutomationConfig) {
    fail("");
    wait(true);
    say("");
    try {
      const saved = await api.configureAutomation(
        address,
        next,
        replies(next).length && mode !== "disabled" ? mode : undefined,
      );
      set(saved);
      review(undefined);
      dismiss();
      say(
        saved.enabled
          ? "已保存，仅处理新来信。"
          : "已保存。当前邮箱的自动化已暂停。",
      );
    } catch (e) {
      const status = (e as { status: number }).status;
      fail(issues[status] ?? describe(e));
    } finally {
      wait(false);
    }
  }
  function propose(
    rules: AutomationRule[],
    action = "保存规则",
    on = current.enabled,
  ) {
    const updated = { rules, enabled: on, revision: current.revision };
    const cancelling =
      current.waiting > 0 &&
      (!on ||
        current.rules.some(
          (r) => r.enabled && r.task?.next && !rules.some((next) => next === r),
        ));
    fail("");
    say("");
    const templates = replies(updated);
    if (templates.some((r) => r.reply?.mode !== mode))
      return fail("当前发信配置和模板不一致，请先停用或重新编辑相关回复规则。");
    if (action === "删除规则" || cancelling || templates.length)
      review({ config: updated, action, cancelling });
    else void save(updated);
  }
  function open(i: number) {
    edit(i);
    fail("");
    say("");
  }
  const candidate = proposal && replies(proposal.config);
  return (
    <div className="auto-center">
      <div className="task-bar">
        <MailboxPicker boxes={boxes} value={mailbox} select={select} />
        <button
          className="primary"
          disabled={!canEdit}
          onClick={() => open(config.rules.length)}
        >
          <Plus />
          新建规则
        </button>
      </div>
      <div className="panel auto-overview">
        <div className="auto-summary">
          <span className={"auto-dot" + (config.enabled ? " active" : "")} />
          <div>
            <h3>{config.enabled ? "自动化已开启" : "自动化已暂停"}</h3>
            <p>
              {enabled} 条启用规则 ·{" "}
              {mode === "demo"
                ? "仅模拟发信"
                : mode === "resend"
                  ? "允许真实模板回复"
                  : "模板发信未开通"}
            </p>
          </div>
        </div>
        <button
          className="outline"
          disabled={busy || (!enabled && !config.enabled)}
          onClick={() =>
            propose(
              config.rules,
              config.enabled ? "暂停自动化" : "开启自动化",
              !config.enabled,
            )
          }
        >
          {config.enabled ? <Pause /> : <Play />}
          {config.enabled ? "暂停" : "开启自动化"}
        </button>
      </div>
      {notice && (
        <p className="auto-saved" role="status">
          {notice}
        </p>
      )}
      {error && !proposal && editing === undefined && (
        <p role="alert">{error}</p>
      )}
      <section className="panel">
        <div className="task-tabs">
          {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
            <button
              key={k}
              aria-pressed={tab === k}
              onClick={() => {
                view(k);
                say("");
                refresh((n) => n + 1);
              }}
            >
              {tabs[k]}{" "}
              {k === "rules"
                ? config.rules.length
                : k === "waiting"
                  ? config.waiting
                  : ""}
            </button>
          ))}
          {tab === "rules" && !!enabled && (
            <button className="auto-test" onClick={() => show(true)}>
              <FlaskConical />
              试算规则
            </button>
          )}
        </div>
        {tab === "rules" ? (
          <RuleList
            rules={config.rules}
            agents={agents}
            busy={busy}
            open={open}
            propose={propose}
          />
        ) : (
          <Runs
            key={[tab, version, tick, config.revision].join("-")}
            api={api}
            mailbox={mailbox}
            waiting={tab === "waiting"}
            jump={jump}
            changed={() => refresh((n) => n + 1)}
          />
        )}
      </section>
      {editing !== undefined && (
        <RuleEditor
          mailbox={mailbox}
          agents={agents}
          config={config}
          index={editing}
          close={dismiss}
          submit={propose}
          busy={busy}
          error={proposal ? "" : error}
        />
      )}
      {preview && (
        <Modal title="试算规则" close={() => show(false)}>
          <RulePreview agents={agents} rules={config.rules} />
        </Modal>
      )}
      {proposal && (
        <Modal
          title={proposal.action}
          busy={busy}
          close={() => {
            review(undefined);
            fail("");
          }}
        >
          <div className="stack auto-confirm">
            <b>{mailbox}</b>
            {proposal.action === "删除规则" && (
              <p>
                将删除「
                {
                  config.rules.find((r) => !proposal.config.rules.includes(r))
                    ?.name
                }
                」。已有邮件和任务将保留。
              </p>
            )}
            {proposal.cancelling && (
              <p className="notice">
                修改或停用规则会取消该规则尚未执行的提醒和交接。暂停整个邮箱会取消全部后续安排。
              </p>
            )}
            {!!candidate?.length && (
              <>
                <p className={mode === "resend" ? "notice" : ""}>
                  {mode === "resend"
                    ? "以下模板会直接发送，无需逐封审批。请核对收件人和全文。"
                    : "以下规则仅模拟自动回复，不会对外发信。"}
                </p>
                {candidate.map((r) => (
                  <section className="preview-result" key={r.name}>
                    <b>
                      {r.name} → {r.match.sender}
                    </b>
                    <p>{r.reply?.subject}</p>
                    <div>{r.reply?.text}</div>
                  </section>
                ))}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button
              disabled={busy}
              className={
                "primary" + (proposal.action === "删除规则" ? " danger" : "")
              }
              onClick={() => save(proposal.config)}
            >
              {busy
                ? "保存中…"
                : candidate?.length && mode === "resend"
                  ? "确认并允许自动发信"
                  : "确认" + proposal.action}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
