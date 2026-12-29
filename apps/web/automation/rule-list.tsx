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
  propose: (next: AutomationRule[], action: string) => void;
}) {
  function move(i: number, by: number) {
    const ordered = [...rules];
    [ordered[i], ordered[i + by]] = [ordered[i + by], ordered[i]];
    propose(ordered, "调整优先级");
  }

  return (
    <>
      {rules.length > 0 && (
        <p className="auto-intro">
          仅执行首条匹配的启用规则。点击名称编辑，用箭头调整优先级。
        </p>
      )}
      {rules.map((r, i) => (
        <div key={r.name} className="auto-rule">
          <span className="auto-order">{i + 1}</span>
          <button
            className="auto-details"
            disabled={busy}
            onClick={() => open(i)}
          >
            <strong>
              {r.name} {!r.enabled && <small>已停用</small>}
            </strong>
            <span>{conditions(r)}</span>
            <span className="auto-steps">
              {steps(r, agents).map((s, j) => (
                <small key={j}>{s}</small>
              ))}
            </span>
          </button>
          <div className="auto-controls">
            <button
              disabled={busy || i === 0}
              title="上移"
              aria-label={"上移 " + r.name}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </button>
            <button
              disabled={busy || i === rules.length - 1}
              title="下移"
              aria-label={"下移 " + r.name}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </button>
            <button
              title={r.enabled ? "停用" : "启用"}
              disabled={busy}
              aria-label={(r.enabled ? "停用 " : "启用 ") + r.name}
              onClick={() =>
                propose(
                  rules.map((v, j) =>
                    j === i ? { ...v, enabled: !v.enabled } : v,
                  ),
                  r.enabled ? "停用规则" : "启用规则",
                )
              }
            >
              {r.enabled ? <Pause /> : <Play />}
            </button>
            <button
              className="danger"
              disabled={busy}
              title="删除规则"
              aria-label={"删除 " + r.name}
              onClick={() =>
                propose(
                  rules.filter((_, j) => i !== j),
                  "删除规则",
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
          <h2>为新来信安排下一步</h2>
          <p>比如给配送异常邮件加星，分派给物流助手，超时后转交售后。</p>
          <button className="primary" onClick={() => open(0)}>
            <Plus />
            创建第一条规则
          </button>
        </div>
      )}
    </>
  );
}
