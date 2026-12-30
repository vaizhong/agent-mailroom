import { useCopy } from "../i18n";
import {
  ArrowDown,
  ArrowUp,
  Pause,
  Play,
  Plus,
  Trash2,
  Workflow,
} from "lucide-react";
import type { Agent, AutomationRule } from "../../../packages/core/contracts";
import { conditions, steps } from "./preview";

export type RuleAction =
  | "priority"
  | "saveRule"
  | "enableAutomation"
  | "pauseAutomation"
  | "disableRule"
  | "enableRule"
  | "deleteRule";

export function RuleList({
  rules,
  agents,
  busy,
  open,
  propose,
}: {
  rules: AutomationRule[];
  agents: Agent[];
  busy: boolean;
  open: (index: number) => void;
  propose: (next: AutomationRule[], action: RuleAction) => void;
}) {
  const ui = useCopy();
  function move(i: number, by: number) {
    const ordered = [...rules];
    [ordered[i], ordered[i + by]] = [ordered[i + by], ordered[i]];
    propose(ordered, "priority");
  }

  return (
    <>
      {rules.length > 0 && <p className="auto-intro">{ui.firstRule}</p>}
      {rules.map((r, i) => (
        <div key={r.name} className="auto-rule">
          <span className="auto-order">{i + 1}</span>
          <button
            className="auto-details"
            disabled={busy}
            onClick={() => open(i)}
          >
            <strong>
              {r.name} {!r.enabled && <small>{ui.disabled}</small>}
            </strong>
            <span>{conditions(r, ui)}</span>
            <span className="auto-steps">
              {steps(r, agents, ui).map((s, j) => (
                <small key={j}>{s}</small>
              ))}
            </span>
          </button>
          <div className="auto-controls">
            <button
              disabled={busy || i === 0}
              title={ui.moveUp}
              aria-label={ui.moveUp + " · " + r.name}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </button>
            <button
              disabled={busy || i === rules.length - 1}
              title={ui.moveDown}
              aria-label={ui.moveDown + " · " + r.name}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </button>
            <button
              title={r.enabled ? ui.disable : ui.enable}
              disabled={busy}
              aria-label={(r.enabled ? ui.disable : ui.enable) + " · " + r.name}
              onClick={() =>
                propose(
                  rules.map((v, j) =>
                    j === i ? { ...v, enabled: !v.enabled } : v,
                  ),
                  r.enabled ? "disableRule" : "enableRule",
                )
              }
            >
              {r.enabled ? <Pause /> : <Play />}
            </button>
            <button
              className="danger"
              disabled={busy}
              title={ui.deleteRule}
              aria-label={ui.deleteRule + " · " + r.name}
              onClick={() =>
                propose(
                  rules.filter((_, j) => i !== j),
                  "deleteRule",
                )
              }
            >
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
      {!rules.length && (
        <div className="empty">
          <Workflow />
          <h2>{ui.nextAction}</h2>
          <p>{ui.rulesEmpty}</p>
          <button className="primary" onClick={() => open(0)}>
            <Plus />
            {ui.firstRuleCreate}
          </button>
        </div>
      )}
    </>
  );
}
