import { useCopy, useFeedback, type TextKey } from "../i18n";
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
import { RuleList, type RuleAction } from "./rule-list";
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
const tabs = { rules: "rules", waiting: "waiting", runs: "runs" } as const;
const issues: Partial<Record<number, TextKey>> = {
  400: "badRule",
  409: "rulesChanged",
  412: "replyModeChanged",
  422: "ownerInvalid",
};
function replies(config: AutomationConfig) {
  return config.enabled ? config.rules.filter((r) => r.enabled && r.reply) : [];
}
interface Proposal {
  config: AutomationConfig;
  action: RuleAction;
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
  const ui = useCopy();
  const [config, set] = useState<AutomationSettings>();
  const [tab, view] = useState<keyof typeof tabs>("rules");
  const [editing, edit] = useState<number>();
  const [preview, show] = useState(false);
  const [proposal, review] = useState<Proposal>();
  const [version, refresh] = useState(0);
  const [busy, wait] = useState(false);
  const [notice, say] = useFeedback();
  const [error, fail] = useFeedback();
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

  if (!mailbox) return <div className="panel empty">{ui.needMailbox}</div>;
  if (!config)
    return error ? <p role="alert">{error}</p> : <p>{ui.loadingRules}</p>;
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
      say(saved.enabled ? "savedRules" : "savedPaused");
    } catch (e) {
      const status = (e as { status: number }).status;
      fail(issues[status] ?? describe(e));
    } finally {
      wait(false);
    }
  }
  function propose(
    rules: AutomationRule[],
    action: RuleAction = "saveRule",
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
      return fail("templateConflict");
    if (action === "deleteRule" || cancelling || templates.length)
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
          {ui.newRule}
        </button>
      </div>
      <div className="panel auto-overview">
        <div className="auto-summary">
          <span className={"auto-dot" + (config.enabled ? " active" : "")} />
          <div>
            <h3>{config.enabled ? ui.automationOn : ui.automationOff}</h3>
            <p>
              {ui.activeRules(enabled)} ·{" "}
              {mode === "demo"
                ? ui.demoOnly
                : mode === "resend"
                  ? ui.liveReplies
                  : ui.repliesOff}
            </p>
          </div>
        </div>
        <button
          className="outline"
          disabled={busy || (!enabled && !config.enabled)}
          onClick={() =>
            propose(
              config.rules,
              config.enabled ? "pauseAutomation" : "enableAutomation",
              !config.enabled,
            )
          }
        >
          {config.enabled ? <Pause /> : <Play />}
          {config.enabled ? ui.pause : ui.enableAutomation}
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
              {ui[tabs[k]]}{" "}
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
              {ui.testRules}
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
        <Modal title={ui.testRules} close={() => show(false)}>
          <RulePreview agents={agents} rules={config.rules} />
        </Modal>
      )}
      {proposal && (
        <Modal
          title={ui[proposal.action]}
          busy={busy}
          close={() => {
            review(undefined);
            fail("");
          }}
        >
          <div className="stack auto-confirm">
            <b>{mailbox}</b>
            {proposal.action === "deleteRule" && (
              <p>
                {ui.deleteWarning(
                  config.rules.find((r) => !proposal.config.rules.includes(r))!
                    .name,
                )}
              </p>
            )}
            {proposal.cancelling && (
              <p className="notice">{ui.cancelWarning}</p>
            )}
            {!!candidate?.length && (
              <>
                <p className={mode === "resend" ? "notice" : ""}>
                  {mode === "resend" ? ui.liveWarning : ui.simulationWarning}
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
                "primary" + (proposal.action === "deleteRule" ? " danger" : "")
              }
              onClick={() => save(proposal.config)}
            >
              {busy
                ? ui.saving
                : candidate?.length && mode === "resend"
                  ? ui.confirmLive
                  : ui[proposal.action]}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
