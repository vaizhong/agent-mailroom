import { displayCategory } from "./i18n/domain";
import { useCopy, useFeedback, type TextKey } from "./i18n";
import { Review } from "./outbox";
import { taskAgents } from "./agent-access";
import { MailboxPicker } from "./mailbox-picker";
import "./tasks.css";
import type { MailTarget } from "../../packages/core/threads";
import { useEffect, useState } from "react";
import {
  ListChecks,
  ChevronRight,
  SlidersHorizontal,
  MailOpen,
  ArrowLeft,
} from "lucide-react";
import type {
  Agent,
  Mailbox,
  Task,
  TaskPage,
  TaskState,
} from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";
import { Rules } from "./task-rules";
import { Modal } from "./forms";
import { Incoming } from "./inbox";
import { taskViews as views, useTaskDetail } from "./task-detail";

const actions: Record<string, TextKey> = {
  create: "createdTask",
  classify: "autoClassified",
  automate: "createdByRule",
  route: "assignedByInbox",
  handoff: "handedTo",
  remind: "followedUp",
  assign: "assignedTo",
  claim: "claimed",
  release: "released",
  complete: "completed",
  reopen: "reopened",
};

export function TaskDialog({
  jump,
  api,
  task,
  agents,
  close,
  changed,
  assignOnly = false,
}: {
  api: ConsoleApi;
  task: MailTarget;
  assignOnly?: boolean;
  jump?: (target: MailTarget) => void;
  agents: Agent[];
  close: () => void;
  changed: () => void;
}) {
  const ui = useCopy();
  const [owner, assign] = useState("");
  const [note, write] = useState("");
  const [busy, wait] = useState(false);
  const [review, reviewing] = useState(false);
  const [reading, read] = useState(false);
  const { id, mailbox } = task;
  const { detail, error, fail } = useTaskDetail(api, mailbox, id);
  if (!detail)
    return (
      <Modal title={ui.taskDialog} close={close}>
        {error ? <p role="alert">{error}</p> : ui.loading}
      </Modal>
    );
  if (review && detail.pending)
    return (
      <Review
        api={api}
        id={detail.pending}
        finish={(result) => {
          if (result) changed();
          else reviewing(false);
        }}
      />
    );
  const current = detail.task;
  const options = taskAgents(agents, mailbox).filter(
    (a) => a.id !== current.owner,
  );
  const picking = assignOnly && !detail.pending && current.state !== "done";
  const title = picking
    ? current.owner
      ? ui.handoffTask
      : ui.assignTask
    : ui.taskDialog;
  async function decide(action: string) {
    wait(true);
    fail("");
    try {
      await api.taskAction(mailbox, id, {
        action,
        revision: current.revision,
        note,
        ...(action === "assign" ? { owner } : {}),
      });
      changed();
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "ownerChanged"
          : describe(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={reading ? ui.sourceMessage : title} close={close} busy={busy}>
      <div className="stack task-detail">
        {reading ? (
          <>
            <button className="outline" onClick={() => read(false)}>
              <ArrowLeft />
              {ui.backTask}
            </button>
            <article className="reader">
              <Incoming api={api} mailbox={mailbox} id={id} header />
            </article>
          </>
        ) : (
          <>
            <div>
              <strong>{current.subject || ui.noSubject}</strong>
              <p>
                {current.sender} → {mailbox} · {ui.stamp(current.received)}
              </p>
            </div>
            {jump && (
              <button
                className="outline"
                onClick={() => jump(task)}
                disabled={busy}
              >
                <MailOpen />
                {ui.openThread}
              </button>
            )}
            <div className="task-line task-summary">
              <span className="task-category">
                {displayCategory(current.category, ui)}
              </span>
              <span>
                {ui[views[current.state]]}
                {current.ownerName && " · " + current.ownerName}
              </span>
              {!picking && (
                <button disabled={busy} onClick={() => read(true)}>
                  <MailOpen />
                  {ui.sourceMessage}
                </button>
              )}
            </div>
            {current.flow === "waiting" && (
              <p className="notice">
                {current.due ? ui.due(ui.stamp(current.due)) : ui.onCompletion}{" "}
                ·{" "}
                {current.nextOwner
                  ? ui.handoffOwner(current.nextOwner)
                  : ui.remindTask}
                <br />
                {ui.scheduleHelp}
              </p>
            )}
            {current.flow === "reminded" && current.state !== "done" && (
              <p className="notice">{ui.followUpDue}</p>
            )}
            {detail.pending ? (
              <button className="primary" onClick={() => reviewing(true)}>
                {ui.reviewReply}
              </button>
            ) : (
              <>
                <label>
                  {ui.taskNote}{" "}
                  <input
                    maxLength={500}
                    value={note}
                    onChange={(e) => write(e.target.value)}
                    placeholder={ui.taskNoteHint}
                  />
                </label>
                {current.state === "done" ? (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => decide("reopen")}
                  >
                    {ui.reopen}
                  </button>
                ) : (
                  <>
                    {options.length > 0 && (
                      <div className="task-line">
                        <select
                          aria-label={ui.selectOwner}
                          autoFocus={picking}
                          value={owner}
                          disabled={busy}
                          onChange={(e) => assign(e.target.value)}
                        >
                          <option value="">{ui.selectOwner}</option>
                          {options.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} · {a.id.slice(0, 6)}
                              {a.outbound === "none"
                                ? " · " + ui.cannotDraft
                                : " · " + ui.canReply}
                            </option>
                          ))}
                        </select>
                        <button
                          disabled={busy || !owner}
                          className="primary"
                          onClick={() => decide("assign")}
                        >
                          {current.owner ? ui.handoff : ui.assign}
                        </button>
                      </div>
                    )}
                    {!options.length && (
                      <p>{current.owner ? ui.noOtherOwner : ui.grantHelp}</p>
                    )}
                    {!picking && (
                      <div className="task-line task-decisions">
                        {current.owner && (
                          <button
                            className="outline"
                            disabled={busy}
                            onClick={() => decide("release")}
                          >
                            {ui.releaseTask}
                          </button>
                        )}
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => decide("complete")}
                        >
                          {ui.markDone}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {!picking && (
              <section className="task-log">
                <h3>{ui.history}</h3>
                {detail?.events.map((event, i) => (
                  <div key={i}>
                    <time>{ui.stamp(event.at)}</time>{" "}
                    {event.actor === "admin"
                      ? ui.admin
                      : event.actor === "system"
                        ? ui.system
                        : event.actor}{" "}
                    · {ui[actions[event.action]]}{" "}
                    {["assign", "automate", "handoff", "route"].includes(
                      event.action,
                    ) && event.owner}
                    {event.note && <p>{event.note}</p>}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
export function TaskCenter({
  jump,
  api,
  boxes,
  mailbox,
  select,
  agents,
  tick,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  mailbox?: string;
  select: (value: string) => void;
  agents: Agent[];
  tick: number;
  jump: (target: MailTarget) => void;
}) {
  const ui = useCopy();
  const [view, filter] = useState<TaskState | "all" | "reminded">("all");
  const [category, setCategory] = useState("");
  const [modal, open] = useState<Task | "rules">();
  const [page, set] = useState<TaskPage>();
  const [pagination, go] = useState<{ tick: number; before: number }>();
  const cursor = pagination?.tick === tick ? pagination.before : undefined;
  const [version, refresh] = useState(0);
  const [error, fail] = useFeedback();
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!mailbox) return;
    const controller = new AbortController();
    wait(true);
    fail("");
    api
      .tasks({ mailbox, view, category, before: cursor }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted)
          set((prev) =>
            cursor && prev
              ? { ...data, items: [...prev.items, ...data.items] }
              : data,
          );
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [api, mailbox, view, category, cursor, version, tick]);
  function reset() {
    go(undefined);
    set(undefined);
    refresh((n) => n + 1);
  }
  if (!mailbox) return <div className="panel empty">{ui.needMailbox}</div>;
  return (
    <>
      <div className="task-bar">
        <MailboxPicker
          value={mailbox}
          boxes={boxes}
          select={(value) => {
            select(value);
            setCategory("");
            reset();
          }}
        />
        <button className="outline" onClick={() => open("rules")}>
          <SlidersHorizontal />
          {ui.classify}
        </button>
      </div>
      <div className="panel">
        <div className="task-tabs">
          {(Object.keys(views) as (keyof typeof views)[]).map((k) => (
            <button
              key={k}
              aria-pressed={k === view}
              onClick={() => {
                filter(k);
                reset();
              }}
            >
              {ui[views[k]]}
            </button>
          ))}
          {category && (
            <button
              className="task-category"
              title={ui.clearCategory}
              onClick={() => {
                setCategory("");
                reset();
              }}
            >
              {displayCategory(category, ui)} ×
            </button>
          )}
        </div>
        {error && (
          <p className="center" role="alert">
            {error}
          </p>
        )}
        {page?.items.map((t) => (
          <div key={t.id} className="task-row">
            <button
              className="task-category"
              title={ui.onlyCategory(displayCategory(t.category, ui))}
              onClick={() => {
                setCategory(t.category);
                reset();
              }}
            >
              {displayCategory(t.category, ui)}
            </button>
            <button className="task-main" onClick={() => open(t)}>
              <span>
                <b>{t.subject || ui.noSubject}</b>
                <small>{t.sender}</small>
              </span>
              <span className={"task-status " + t.state}>
                {t.flow === "reminded" && t.state !== "done"
                  ? ui[views.reminded]
                  : ui[views[t.state]]}
              </span>
              <span className="task-owner">{t.ownerName ?? "—"}</span>
              <time>{ui.stamp(t.updated)}</time>
              <ChevronRight />
            </button>
          </div>
        ))}
        {busy ? (
          <p className="center">{ui.loading}</p>
        ) : (
          !error &&
          page &&
          (!page.items.length ? (
            <div className="empty">
              <ListChecks />
              <h2>{view === "all" ? ui.noTasks : ui.noTasksInView}</h2>
              <p>{ui.emptyTasks}</p>
            </div>
          ) : (
            page.next && (
              <button
                className="more"
                onClick={() => go({ tick, before: page.next! })}
              >
                {ui.loadMore}
              </button>
            )
          ))
        )}
      </div>
      {modal === "rules" ? (
        <Rules api={api} mailbox={mailbox} close={() => open(undefined)} />
      ) : (
        modal && (
          <TaskDialog
            jump={(t) => {
              open(undefined);
              jump(t);
            }}
            api={api}
            task={modal}
            agents={agents}
            close={() => open(undefined)}
            changed={() => {
              open(undefined);
              reset();
            }}
          />
        )
      )}
    </>
  );
}
