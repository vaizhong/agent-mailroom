import { useState, type FormEvent } from "react";
import { Bot, MailCheck, Search, Star, FlaskConical } from "lucide-react";
import type {
  Agent,
  AutomationRule,
  AutomationSettings,
} from "../../../packages/core/contracts";
import { Modal } from "../forms";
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
  const existing = config.rules[index];
  const [rule, set] = useState<AutomationRule>(
    existing ?? { name: "", enabled: true, match: {} },
  );
  const [warning, warn] = useState("");
  const [preview, show] = useState<AutomationRule[]>();
  const patch = (data: Partial<AutomationRule>) => {
    warn("");
    set({ ...rule, ...data });
  };
  const available = agents.filter(
    (a) =>
      a.tasks &&
      !a.revoked &&
      a.expires > Date.now() &&
      a.mailboxes.includes(mailbox),
  );
  const { match, task, reply } = rule;
  const mode = config.mode;
  function validate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const candidate = tidy(rule);
    if (
      !candidate.name ||
      config.rules.some((r, i) => i !== index && r.name === candidate.name)
    )
      return warn("请使用当前邮箱内唯一的规则名称。");
    if (!Object.values(candidate.match).some(Boolean))
      return warn("请至少填写一个来信条件。");
    if (!candidate.label && !candidate.star && !task && !reply)
      return warn("请至少选择一个处理动作。");
    if (
      reply &&
      (!candidate.match.sender ||
        candidate.match.sender.toLowerCase() === mailbox)
    )
      return warn("自动回复需要指定一位外部发件人。");
    if (task && !candidate.task?.category) return warn("请填写任务分类。");
    if (
      candidate.enabled &&
      task &&
      [task.owner, task.next?.agent].some(
        (id) => id && !available.some((a) => a.id === id),
      )
    )
      return warn("请重新选择有当前邮箱任务权限的 Agent。");
    if (reply && (!candidate.reply?.subject || !candidate.reply.text))
      return warn("请填写模板主题和正文。");
    const rules = [...config.rules];
    rules[index] = candidate;
    const button = (e.nativeEvent as SubmitEvent).submitter;
    if (button?.getAttribute("value") === "preview") show(rules);
    else submit(rules);
  }
  return (
    <>
      <Modal
        title={existing ? "编辑规则" : "新建规则"}
        close={close}
        busy={busy}
      >
        <form className="automation-editor" onSubmit={validate}>
          <div className="auto-name">
            <label>
              规则名称
              <input
                autoFocus
                required
                maxLength={48}
                placeholder="例如 配送异常跟进"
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
              启用此规则
            </label>
          </div>
          <div className="auto-columns">
            <section className="auto-fields">
              <h3>
                <Search />
                匹配来信
              </h3>
              <p>至少填写一项。所填条件需同时满足，忽略大小写。</p>
              <label>
                发件人地址
                <input
                  type="email"
                  maxLength={254}
                  required={!!reply}
                  placeholder={reply ? "自动回复必填" : "完整地址，可选"}
                  value={match.sender ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, sender: e.target.value } })
                  }
                />
              </label>
              <label>
                主题包含
                <input
                  maxLength={100}
                  placeholder="例如 Delivery issue"
                  value={match.subject ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, subject: e.target.value } })
                  }
                />
              </label>
              <label>
                正文包含
                <input
                  maxLength={100}
                  placeholder="按纯文本匹配"
                  value={match.body ?? ""}
                  onChange={(e) =>
                    patch({ match: { ...match, body: e.target.value } })
                  }
                />
              </label>
              <h3>
                <Star />
                整理会话
              </h3>
              <label>
                添加标签
                <input
                  maxLength={32}
                  placeholder="可选"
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
                为会话加星
              </label>
            </section>
            <section className="auto-fields">
              <h3>
                <Bot />
                任务协作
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
                创建并分派任务
              </label>
              {task ? (
                <TaskFields
                  task={task}
                  agents={available}
                  onChange={(task) => patch({ task })}
                />
              ) : (
                <p>未勾选时，任务中心原有的自动分类继续生效。</p>
              )}
              <h3>
                <MailCheck />
                模板回复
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
                          ? { mode, subject: "已收到您的来信", text: "" }
                          : undefined,
                    })
                  }
                />
                自动回复指定发件人
              </label>
              {mode === "disabled" && (
                <p>
                  当前邮箱未开通自动回复。需配置 Resend 和自动回复发件白名单。
                </p>
              )}
              {reply && (
                <>
                  <label>
                    回复主题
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
                    固定正文
                    <textarea
                      required
                      rows={4}
                      maxLength={2000}
                      placeholder="请勿包含个人信息或敏感内容"
                      value={reply.text}
                      onChange={(e) =>
                        patch({ reply: { ...reply, text: e.target.value } })
                      }
                    />
                  </label>
                  <p className="notice">
                    {reply.mode === "demo"
                      ? "仅模拟发送。"
                      : "启用后会真实发信。"}
                    只回复直接来信，每个收件人 24 小时限一次，不替换变量。
                  </p>
                  {reply.mode !== mode && (
                    <p role="alert">
                      发信模式已变化，请取消并重新勾选自动回复。
                    </p>
                  )}
                </>
              )}
            </section>
          </div>
          <div className="auto-footer">
            {(warning || error) && <p role="alert">{warning || error}</p>}
            <small>
              {mailbox}
              {!config.enabled && " · 邮箱自动化已暂停"}
            </small>
            <button
              type="submit"
              value="preview"
              className="outline"
              disabled={busy || !rule.enabled}
            >
              <FlaskConical />
              试算
            </button>
            <button
              className="primary"
              type="submit"
              value="save"
              disabled={busy}
            >
              保存规则
            </button>
          </div>
        </form>
      </Modal>
      {preview && (
        <Modal title="试算规则" close={() => show(undefined)}>
          <RulePreview agents={agents} rules={preview} />
        </Modal>
      )}
    </>
  );
}
