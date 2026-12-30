import { useCopy, useFeedback } from "../i18n";
import { useState, type FormEvent } from "react";
import { Bot, MailCheck, Search, Star, FlaskConical } from "lucide-react";
import type {
  Agent,
  AutomationRule,
  AutomationSettings,
} from "../../../packages/core/contracts";
import { Modal } from "../forms";
import { taskAgents } from "../agent-access";
import { TaskFields } from "./task-fields";
import { RulePreview } from "./preview";

type Props = {
  mailbox: string;
  agents: Agent[];
  config: AutomationSettings;
  index: number;
  close: () => void;
  submit: (rules: AutomationRule[]) => void;
  error: string;
  busy: boolean;
};

function tidy(rule: AutomationRule): AutomationRule {
  const optional = (s?: string) => s?.trim() || undefined;
  const { sender, subject, body } = rule.match;
  return {
    ...rule,
    name: rule.name.trim(),
    match: {
      sender: optional(sender),
      subject: optional(subject),
      body: optional(body),
    },
    label: optional(rule.label),
    star: rule.star || undefined,
    task: rule.task && { ...rule.task, category: rule.task.category.trim() },
    reply: rule.reply && {
      ...rule.reply,
      text: rule.reply.text.trim(),
      subject: rule.reply.subject.trim(),
    },
  };
}

export function RuleEditor({
  mailbox,
  agents,
  config,
  index,
  close,
  submit,
  error,
  busy,
}: Props) {
  const ui = useCopy();
  const existing = config.rules[index];
  const [rule, set] = useState<AutomationRule>(
    existing ?? { name: "", enabled: true, match: {} },
  );
  const [warning, warn] = useFeedback();
  const [preview, show] = useState<AutomationRule[]>();
  const patch = (data: Partial<AutomationRule>) => {
    warn("");
    set({ ...rule, ...data });
  };
  const available = taskAgents(agents, mailbox);
  const { match, task, reply } = rule;
  const mode = config.mode;
  function validate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const candidate = tidy(rule);
    if (
      !candidate.name ||
      config.rules.some((r, i) => i !== index && r.name === candidate.name)
    )
      return warn("uniqueRule");
    if (!Object.values(candidate.match).some(Boolean))
      return warn("needCondition");
    if (!candidate.label && !candidate.star && !task && !reply)
      return warn("needAction");
    if (
      reply &&
      (!candidate.match.sender ||
        candidate.match.sender.toLowerCase() === mailbox)
    )
      return warn("needSender");
    if (task && !candidate.task?.category) return warn("needCategory");
    if (
      candidate.enabled &&
      task &&
      [task.owner, task.next?.agent].some(
        (id) => id && !available.some((a) => a.id === id),
      )
    )
      return warn("needAgent");
    if (reply && (!candidate.reply?.subject || !candidate.reply.text))
      return warn("needTemplate");
    const rules = [...config.rules];
    rules[index] = candidate;
    const button = (e.nativeEvent as SubmitEvent).submitter;
    if (button?.getAttribute("value") === "preview") show(rules);
    else submit(rules);
  }
  return (
    <>
      <Modal
        title={existing ? ui.editRule : ui.newRule}
        close={close}
        busy={busy}
      >
        <form className="automation-editor" onSubmit={validate}>
          <div className="auto-name">
            <label>
              {ui.ruleName}{" "}
              <input
                autoFocus
                required
                maxLength={48}
                placeholder={ui.ruleExample}
                value={rule.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={(e) => patch({ enabled: e.target.checked })}
              />
              {ui.ruleEnabled}
            </label>
          </div>
          <div className="auto-columns">
            <section className="auto-fields">
              <h3>
                <Search />
                {ui.matchMail}
              </h3>
              <p>{ui.matchHelp}</p>
              <label>
                {ui.senderAddress}{" "}
                <input
                  type="email"
                  maxLength={254}
                  required={!!reply}
                  placeholder={reply ? ui.requiredReply : ui.addressOptional}
                  value={match.sender ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, sender: e.target.value } })
                  }
                />
              </label>
              <label>
                {ui.subjectContains}{" "}
                <input
                  maxLength={100}
                  placeholder={ui.subjectExample}
                  value={match.subject ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, subject: e.target.value } })
                  }
                />
              </label>
              <label>
                {ui.bodyContains}{" "}
                <input
                  maxLength={100}
                  placeholder={ui.plainMatch}
                  value={match.body ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, body: e.target.value } })
                  }
                />
              </label>
              <h3>
                <Star />
                {ui.organize}
              </h3>
              <label>
                {ui.addLabel}{" "}
                <input
                  maxLength={32}
                  placeholder={ui.optional}
                  value={rule.label ?? ""}
                  onChange={(e) => patch({ label: e.target.value })}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!rule.star}
                  onChange={(e) => patch({ star: e.target.checked })}
                />
                {ui.starThread}
              </label>
            </section>
            <section className="auto-fields">
              <h3>
                <Bot />
                {ui.task}
              </h3>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!task}
                  onChange={(e) =>
                    patch({
                      task: e.target.checked ? { category: "" } : undefined,
                    })
                  }
                />
                {ui.makeTask}
              </label>
              {task ? (
                <TaskFields
                  task={task}
                  agents={available}
                  onChange={(task) => patch({ task })}
                />
              ) : (
                <p>{ui.keepClassification}</p>
              )}
              <h3>
                <MailCheck />
                {ui.templateReply}
              </h3>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!reply}
                  disabled={!reply && mode === "disabled"}
                  onChange={(e) =>
                    patch({
                      reply:
                        e.target.checked && mode !== "disabled"
                          ? { mode, subject: ui.exampleReply, text: "" }
                          : undefined,
                    })
                  }
                />
                {ui.replyToSender}
              </label>
              {mode === "disabled" && <p>{ui.setupResend}</p>}
              {reply && (
                <>
                  <label>
                    {ui.replySubject}{" "}
                    <input
                      required
                      maxLength={120}
                      value={reply.subject}
                      onChange={(e) =>
                        patch({ reply: { ...reply, subject: e.target.value } })
                      }
                    />
                  </label>
                  <label>
                    {ui.fixedBody}{" "}
                    <textarea
                      required
                      rows={4}
                      maxLength={2000}
                      placeholder={ui.noSensitive}
                      value={reply.text}
                      onChange={(e) =>
                        patch({ reply: { ...reply, text: e.target.value } })
                      }
                    />
                  </label>
                  <p className="notice">
                    {reply.mode === "demo" ? ui.demoText : ui.liveText}{" "}
                    {ui.replyLimits}
                  </p>
                  {reply.mode !== mode && <p role="alert">{ui.modeReset}</p>}
                </>
              )}
            </section>
          </div>
          <div className="auto-footer">
            {(warning || error) && <p role="alert">{warning || error}</p>}
            <small>
              {mailbox}
              {!config.enabled && " · " + ui.pausedMailbox}
            </small>
            <button
              type="submit"
              value="preview"
              className="outline"
              disabled={busy || !rule.enabled}
            >
              <FlaskConical />
              {ui.preview}
            </button>
            <button
              className="primary"
              type="submit"
              value="save"
              disabled={busy}
            >
              {ui.saveRule}
            </button>
          </div>
        </form>
      </Modal>
      {preview && (
        <Modal title={ui.testRules} close={() => show(undefined)}>
          <RulePreview agents={agents} rules={preview} />
        </Modal>
      )}
    </>
  );
}
