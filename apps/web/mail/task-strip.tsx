import { defaultCategory } from "../i18n/domain";
import { useCopy } from "../i18n";
import { taskViews, useTaskDetail } from "../task-detail";
import { ArrowRightLeft, Bot, ChevronRight, UserPlus } from "lucide-react";
import { taskAgents } from "../agent-access";
import { ConsoleApi } from "../api";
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
  const ui = useCopy();
  const { detail, error } = useTaskDetail(api, mailbox, id, version);
  if (error) return <p role="alert">{error}</p>;
  if (!detail)
    return (
      <p className="task-loading" role="status">
        {ui.loadingTask}
      </p>
    );
  const { task, pending, events } = detail;
  const assignable =
    !pending &&
    task.state !== "done" &&
    taskAgents(agents, mailbox).some((a) => a.id !== task.owner);
  const reminder =
    task.flow === "reminded" && task.state !== "done"
      ? ui.followUp
      : task.flow === "waiting" && task.due
        ? ui.due(ui.stamp(task.due))
        : "";
  const lastChange =
    events[0]?.action === "route"
      ? ui.byMailbox
      : ui.updatedAt(ui.stamp(task.updated));
  return (
    <section className="task-strip" aria-label={ui.messageTask}>
      <span className="task-avatar">
        <Bot />
      </span>
      <div className="task-info">
        <div>
          <b>{task.ownerName || ui.unassigned}</b>
          <span className="task-status" data-state={task.state}>
            {ui[taskViews[task.state]]}
          </span>
        </div>
        <span>
          {[
            task.category !== defaultCategory && task.category,
            pending ? ui.pendingReply : reminder || lastChange,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <div className="task-links">
        <button disabled={busy} onClick={() => open()}>
          {ui.taskDialog} <ChevronRight />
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
                {ui.handoff}
              </>
            ) : (
              <>
                <UserPlus />
                {ui.assign}
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
