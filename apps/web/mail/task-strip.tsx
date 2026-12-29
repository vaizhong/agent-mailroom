import { taskViews, useTaskDetail } from "../task-detail";
import { ArrowRightLeft, Bot, ChevronRight, UserPlus } from "lucide-react";
import { taskAgents } from "../agent-access";
import { ConsoleApi, stamp } from "../api";
import type { Agent } from "../../../packages/core/contracts";

export function TaskStrip({
  api,
  mailbox,
  id,
  agents,
  version,
  open,
  busy,
}: {
  api: ConsoleApi;
  mailbox: string;
  id: string;
  agents: Agent[];
  version: number;
  open: (assign?: boolean) => void;
  busy: boolean;
}) {
  const { detail, error } = useTaskDetail(api, mailbox, id, version);
  if (error) return <p role="alert">{error}</p>;
  if (!detail)
    return (
      <p className="task-loading" role="status">
        正在查看任务…
      </p>
    );
  const { task, pending, events } = detail;
  const assignable =
    !pending &&
    task.state !== "done" &&
    taskAgents(agents, mailbox).some((a) => a.id !== task.owner);
  const reminder =
    task.flow === "reminded" && task.state !== "done"
      ? "需跟进"
      : task.flow === "waiting" && task.due
        ? stamp(task.due) + " 到期"
        : "";
  const lastChange =
    events[0]?.action === "route"
      ? "按邮箱自动分派"
      : "更新于 " + stamp(task.updated);
  return (
    <section className="task-strip" aria-label="邮件任务">
      <span className="task-avatar">
        <Bot />
      </span>
      <div className="task-info">
        <div>
          <b>{task.ownerName || "未分派"}</b>
          <span className="task-status" data-state={task.state}>
            {taskViews[task.state]}
          </span>
        </div>
        <span>
          {[
            task.category !== "未分类" && task.category,
            pending ? "有待审回复" : reminder || lastChange,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <div className="task-links">
        <button disabled={busy} onClick={() => open()}>
          任务详情
          <ChevronRight />
        </button>
        {assignable && (
          <button
            className="outline"
            disabled={busy}
            onClick={() => open(true)}
          >
            {task.owner ? (
              <>
                <ArrowRightLeft />
                转交
              </>
            ) : (
              <>
                <UserPlus />
                分派
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
