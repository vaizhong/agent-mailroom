import { useState } from "react";
import { FlaskConical } from "lucide-react";
import type { Agent, AutomationRule } from "../../../packages/core/contracts";
import { matchRule } from "../../../packages/core/match";
import { dueAt, offsetLabel } from "../../../packages/core/schedule";
import { stamp } from "../api";

export function conditions({ match }: AutomationRule) {
  return [
    match.sender && "发件人是 " + match.sender,
    match.subject && "主题含「" + match.subject + "」",
    match.body && "正文含「" + match.body + "」",
  ]
    .filter(Boolean)
    .join("，");
}

export function steps(r: AutomationRule, agents: Agent[]) {
  const agent = (id: string) => agents.find((a) => a.id === id)?.name;
  const actions: string[] = [];
  if (r.label) actions.push("标签 · " + r.label);
  if (r.star) actions.push("加星");
  if (r.task) {
    const { category, owner, next } = r.task;
    actions.push(category + (owner ? " → " + agent(owner) : " · 待认领"));
    if (next)
      actions.push(
        (next.on === "complete"
          ? "完成后"
          : next.on === "timeout"
            ? next.minutes + " 分钟后"
            : (next.weekdays ? "周一至周五 " : "每天 ") +
              next.time +
              " " +
              offsetLabel(next.utcOffset)) +
          (next.agent ? " → " + agent(next.agent) : " · 提醒"),
      );
  }
  if (r.reply)
    actions.push(r.reply.mode === "demo" ? "模拟回复" : "模板自动回复");
  return actions;
}

export function RulePreview({
  rules,
  agents,
}: {
  rules: AutomationRule[];
  agents: Agent[];
}) {
  const [sample, set] = useState({ sender: "", subject: "", body: "" });
  const result = matchRule(rules, sample);
  const due = dueAt(result?.task?.next, Date.now());
  const example = rules.find((r) => r.enabled);
  return (
    <div className="stack auto-preview">
      <p>按启用后的顺序在浏览器内试算。不会保存样例、创建任务或发信。</p>
      {example && (
        <button
          type="button"
          className="outline"
          onClick={() =>
            set({
              sender: example.match.sender ?? "customer@example.test",
              subject: example.match.subject ?? "订单咨询",
              body: example.match.body ?? "请帮我核对订单进度。",
            })
          }
        >
          <FlaskConical />
          填入首条规则的样例
        </button>
      )}
      <label>
        模拟发件人
        <input
          type="email"
          value={sample.sender}
          placeholder="customer@example.test"
          onChange={(e) => set({ ...sample, sender: e.target.value })}
        />
      </label>
      <label>
        模拟主题
        <input
          value={sample.subject}
          placeholder="输入来信主题"
          onChange={(e) => set({ ...sample, subject: e.target.value })}
        />
      </label>
      <label>
        模拟正文
        <textarea
          rows={3}
          value={sample.body}
          placeholder="粘贴一段示例文本"
          onChange={(e) => set({ ...sample, body: e.target.value })}
        />
      </label>
      <section className="preview-result" aria-live="polite">
        {result ? (
          <>
            <strong>
              命中第 {rules.indexOf(result) + 1} 条 · {result.name}
            </strong>
            <p>{steps(result, agents).join("，")}</p>
            {due && <p>若现在收信，预计在本机时间 {stamp(due)} 到期。</p>}
            {result.reply && (
              <p>实际回复还会检查邮件头、发信配置和频次限制。</p>
            )}
          </>
        ) : (
          <p>
            {Object.values(sample).some(Boolean)
              ? "没有匹配的规则"
              : "输入示例邮件查看匹配结果"}
          </p>
        )}
      </section>
    </div>
  );
}
