import { useCopy } from "../i18n";
import { Clock3 } from "lucide-react";
import type { Agent, AutomationRule } from "../../../packages/core/contracts";
import { offsetLabel } from "../../../packages/core/schedule";

type TaskAction = NonNullable<AutomationRule["task"]>;
type Step = TaskAction["next"];

function offsets(selected: number) {
  const hours = Array.from({ length: 27 }, (_, i) => (i - 12) * 60);
  const fractional = [-570, -210, 210, 270, 330, 345, 390, 525, 570, 630, 765];
  return [...new Set([selected, ...hours, ...fractional])].sort(
    (a, b) => a - b,
  );
}

export function TaskFields({
  task,
  agents,
  onChange,
}: {
  task: TaskAction;
  agents: Agent[];
  onChange: (data: TaskAction) => void;
}) {
  const ui = useCopy();
  const { owner, next } = task;
  const patch = (data: Partial<TaskAction>) => onChange({ ...task, ...data });
  const options = (except?: string) =>
    agents
      .filter((a) => a.id !== except)
      .map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} · {a.id.slice(0, 6)}
        </option>
      ));
  const action = !next
    ? "none"
    : next.on === "complete"
      ? "complete"
      : next.agent !== undefined
        ? "transfer"
        : "remind";
  function choose(value: string) {
    let upcoming: Step;
    if (value === "complete") upcoming = { on: "complete", agent: "" };
    if (value === "transfer" || value === "remind")
      upcoming = {
        on: "timeout",
        minutes: 60,
        ...(value === "transfer" ? { agent: "" } : {}),
      };
    patch({ next: upcoming });
  }
  return (
    <div className="auto-fields">
      <div className="auto-pair">
        <label>
          {ui.taskCategory}{" "}
          <input
            required
            maxLength={32}
            placeholder={ui.categoryExample}
            value={task.category}
            onChange={(e) => patch({ category: e.target.value })}
          />
        </label>
        <label>
          {ui.firstOwner}{" "}
          <select
            value={owner ?? ""}
            onChange={(e) => {
              const id = e.target.value;
              patch({
                owner: id || undefined,
                ...(next?.agent === id && id
                  ? { next: { ...next, agent: "" } }
                  : {}),
              });
            }}
          >
            <option value="">{ui.open}</option>
            {owner && !agents.some((a) => a.id === owner) && (
              <option value={owner}>{ui.previousOwner}</option>
            )}
            {options()}
          </select>
        </label>
      </div>
      <label>
        {ui.nextStep}{" "}
        <select value={action} onChange={(e) => choose(e.target.value)}>
          <option value="none">{ui.noAction}</option>
          <option value="complete">{ui.afterHandoff}</option>
          <option value="remind">{ui.scheduledReminder}</option>
          <option value="transfer">{ui.scheduledHandoff}</option>
        </select>
      </label>
      {next && next.on !== "complete" && (
        <label>
          {ui.timing}{" "}
          <select
            value={
              next.on === "timeout"
                ? "timeout"
                : next.weekdays
                  ? "weekdays"
                  : "daily"
            }
            onChange={(e) =>
              patch({
                next:
                  e.target.value === "timeout"
                    ? { on: "timeout", minutes: 60, agent: next.agent }
                    : {
                        on: "schedule",
                        time: next.on === "schedule" ? next.time : "09:00",
                        utcOffset:
                          next.on === "schedule"
                            ? next.utcOffset
                            : -new Date().getTimezoneOffset(),
                        weekdays: e.target.value === "weekdays",
                        agent: next.agent,
                      },
              })
            }
          >
            <option value="timeout">{ui.delay}</option>
            <option value="daily">{ui.dailyNext}</option>
            <option value="weekdays">{ui.weekdayNext}</option>
          </select>
        </label>
      )}
      {next?.on === "schedule" && (
        <div className="auto-pair">
          <label>
            {ui.scheduleTime}{" "}
            <input
              type="time"
              required
              value={next.time}
              onChange={(e) =>
                patch({ next: { ...next, time: e.target.value } })
              }
            />
          </label>
          <label>
            {ui.zone}{" "}
            <select
              value={next.utcOffset}
              onChange={(e) =>
                patch({ next: { ...next, utcOffset: Number(e.target.value) } })
              }
            >
              {offsets(next.utcOffset).map((offset) => (
                <option key={offset} value={offset}>
                  {offsetLabel(offset)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {next && (next.on === "timeout" || next.agent !== undefined) && (
        <div className="auto-pair">
          {next.on === "timeout" && (
            <label>
              {ui.waitMinutes}{" "}
              <input
                type="number"
                min={5}
                max={43200}
                required
                step={1}
                value={next.minutes || ""}
                onChange={(e) =>
                  patch({ next: { ...next, minutes: Number(e.target.value) } })
                }
              />
            </label>
          )}
          {next.agent !== undefined && (
            <label>
              {ui.nextOwner}{" "}
              <select
                value={next.agent}
                required
                onChange={(e) =>
                  patch({ next: { ...next, agent: e.target.value } })
                }
              >
                <option value="">{ui.selectAgent}</option>
                {options(owner)}
              </select>
            </label>
          )}
        </div>
      )}
      {next && next.on !== "complete" && (
        <small>
          <Clock3 />
          {ui.timerHelp}
        </small>
      )}
      {agents.length === 0 && <p>{ui.enableTasksHelp}</p>}
    </div>
  );
}
