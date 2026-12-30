import { displayCategory } from "../i18n/domain";
import { useCopy, type Copy } from "../i18n";
import { useState } from "react";
import { FlaskConical } from "lucide-react";
import type { Agent, AutomationRule } from "../../../packages/core/contracts";
import { matchRule } from "../../../packages/core/match";
import { dueAt, offsetLabel } from "../../../packages/core/schedule";

export function conditions({ match }: AutomationRule, ui: Copy) {
  return [
    match.sender && ui.senderIs(match.sender),
    match.subject && ui.subjectMatch(match.subject),
    match.body && ui.bodyMatch(match.body),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function steps(r: AutomationRule, agents: Agent[], ui: Copy) {
  const agent = (id: string) =>
    agents.find((a) => a.id === id)?.name ?? ui.unavailableAgent;
  const actions: string[] = [];
  if (r.label) actions.push(ui.labels + " · " + r.label);
  if (r.star) actions.push(ui.starAction);
  if (r.task) {
    const { category, owner, next } = r.task;
    actions.push(
      displayCategory(category, ui) +
        (owner ? " → " + agent(owner) : " · " + ui.open),
    );
    if (next)
      actions.push(
        (next.on === "complete"
          ? ui.afterDone
          : next.on === "timeout"
            ? ui.minutesLater(next.minutes)
            : (next.weekdays ? ui.weekdays : ui.daily) +
              " " +
              next.time +
              " " +
              offsetLabel(next.utcOffset)) +
          (next.agent ? " → " + agent(next.agent) : " · " + ui.remind),
      );
  }
  if (r.reply)
    actions.push(
      r.reply.mode === "demo" ? ui.simulateReply : ui.automaticTemplate,
    );
  return actions;
}

export function RulePreview({
  rules,
  agents,
}: {
  rules: AutomationRule[];
  agents: Agent[];
}) {
  const ui = useCopy();
  const [sample, set] = useState({ sender: "", subject: "", body: "" });
  const result = matchRule(rules, sample);
  const due = dueAt(result?.task?.next, Date.now());
  const example = rules.find((r) => r.enabled);
  return (
    <div className="stack auto-preview">
      <p>{ui.previewHelp}</p>
      {example && (
        <button
          type="button"
          className="outline"
          onClick={() =>
            set({
              sender: example.match.sender ?? "customer@example.test",
              subject: example.match.subject ?? ui.sampleSubject,
              body: example.match.body ?? ui.sampleBody,
            })
          }
        >
          <FlaskConical />
          {ui.fillSample}
        </button>
      )}
      <label>
        {ui.sampleSender}{" "}
        <input
          type="email"
          value={sample.sender}
          placeholder="customer@example.test"
          onChange={(e) => set({ ...sample, sender: e.target.value })}
        />
      </label>
      <label>
        {ui.testSubject}{" "}
        <input
          value={sample.subject}
          placeholder={ui.inputSubject}
          onChange={(e) => set({ ...sample, subject: e.target.value })}
        />
      </label>
      <label>
        {ui.testBody}{" "}
        <textarea
          rows={3}
          value={sample.body}
          placeholder={ui.inputBody}
          onChange={(e) => set({ ...sample, body: e.target.value })}
        />
      </label>
      <section className="preview-result" aria-live="polite">
        {result ? (
          <>
            <strong>
              {ui.matched(rules.indexOf(result) + 1)} · {result.name}
            </strong>
            <p>{ui.list(steps(result, agents, ui))}</p>
            {due && <p>{ui.previewDue(ui.dateTime(due))}</p>}
            {result.reply && <p>{ui.replyChecks}</p>}
          </>
        ) : (
          <p>
            {Object.values(sample).some(Boolean) ? ui.noMatch : ui.enterSample}
          </p>
        )}
      </section>
    </div>
  );
}
