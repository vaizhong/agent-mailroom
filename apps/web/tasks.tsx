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
import { ConsoleApi, describe, stamp } from "./api";
import { Rules } from "./task-rules";
import { Modal } from "./forms";
import { Incoming } from "./inbox";
import { taskViews as views, useTaskDetail } from "./task-detail";

const actions: Record<string, string> = {
  create: "加入任务",
  classify: "自动分类",
  automate: "按规则创建",
  route: "按邮箱分派",
  handoff: "转交给",
  remind: "定时跟进，已加星",
  assign: "分派给",
  claim: "认领",
  release: "交回队列",
  complete: "完成",
  reopen: "重新打开",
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
  const [owner, assign] = useState("");
  const [note, write] = useState("");
  const [busy, wait] = useState(false);
  const [review, reviewing] = useState(false);
  const [reading, read] = useState(false);
  const { id, mailbox } = task;
  const { detail, error, fail } = useTaskDetail(api, mailbox, id);
  if (!detail)
    return (
      <Modal title="任务详情" close={close}>
        {error ? <p role="alert">{error}</p> : "加载中…"}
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
      ? "转交任务"
      : "分派任务"
    : "任务详情";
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
          ? "请重新打开任务核对负责人，若有待审回复请先处理审批。"
          : describe(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={reading ? "原邮件" : title} close={close} busy={busy}>
      <div className="stack task-detail">
        {reading ? (
          <>
            <button className="outline" onClick={() => read(false)}>
              <ArrowLeft />
              返回任务
            </button>
            <article className="reader">
              <Incoming api={api} mailbox={mailbox} id={id} header />
            </article>
          </>
        ) : (
          <>
            <div>
              <strong>{current.subject || "无主题"}</strong>
              <p>
                {current.sender} → {mailbox} · {stamp(current.received)}
              </p>
            </div>
            {jump && (
              <button
                className="outline"
                onClick={() => jump(task)}
                disabled={busy}
              >
                <MailOpen />
                打开完整会话
              </button>
            )}
            <div className="task-line">
              <span className="task-category">{current.category}</span>
              <span>
                {views[current.state]}
                {current.ownerName && " · " + current.ownerName}
              </span>
              {!picking && (
                <button disabled={busy} onClick={() => read(true)}>
                  <MailOpen />
                  原邮件
                </button>
              )}
            </div>
            {current.flow === "waiting" && (
              <p className="notice">
                {current.due
                  ? stamp(current.due) + " 到期，"
                  : "当前 Agent 完成本步骤时，"}
                {current.nextOwner
                  ? "转交给 " + current.nextOwner
                  : "为未完成任务加星并标记为需跟进"}
                。 手动分派、交回或标记完成会取消后续安排。
              </p>
            )}
            {current.flow === "reminded" && current.state !== "done" && (
              <p className="notice">已到跟进时间，请查看最新进度。</p>
            )}
            {detail.pending ? (
              <button className="primary" onClick={() => reviewing(true)}>
                审阅待批回复
              </button>
            ) : (
              <>
                <label>
                  处理备注
                  <input
                    maxLength={500}
                    value={note}
                    onChange={(e) => write(e.target.value)}
                    placeholder="可选，向接手的 Agent 说明进度"
                  />
                </label>
                {current.state === "done" ? (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => decide("reopen")}
                  >
                    重新打开
                  </button>
                ) : (
                  <>
                    {options.length > 0 && (
                      <div className="task-line">
                        <select
                          aria-label="选择负责人"
                          autoFocus={picking}
                          value={owner}
                          disabled={busy}
                          onChange={(e) => assign(e.target.value)}
                        >
                          <option value="">选择负责人</option>
                          {options.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} · {a.id.slice(0, 6)}
                              {a.outbound === "none"
                                ? " · 不可拟稿"
                                : " · 可拟回复"}
                            </option>
                          ))}
                        </select>
                        <button
                          disabled={busy || !owner}
                          className="primary"
                          onClick={() => decide("assign")}
                        >
                          {current.owner ? "转交" : "分派"}
                        </button>
                      </div>
                    )}
                    {!options.length && (
                      <p>
                        {current.owner
                          ? "此邮箱暂无其他可接手的 Agent。"
                          : "在「Agent」中创建拥有该邮箱任务协作权限的密钥。"}
                      </p>
                    )}
                    {!picking && (
                      <div className="task-line">
                        {current.owner && (
                          <button
                            className="outline"
                            disabled={busy}
                            onClick={() => decide("release")}
                          >
                            交回队列
                          </button>
                        )}
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => decide("complete")}
                        >
                          标记完成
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
                <h3>处理记录</h3>
                {detail?.events.map((event, i) => (
                  <div key={i}>
                    <time>{stamp(event.at)}</time>{" "}
                    {event.actor === "admin"
                      ? "管理员"
                      : event.actor === "system"
                        ? "系统"
                        : event.actor}{" "}
                    · {actions[event.action]}{" "}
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
  const [view, filter] = useState<TaskState | "all" | "reminded">("all");
  const [category, setCategory] = useState("");
  const [modal, open] = useState<Task | "rules">();
  const [page, set] = useState<TaskPage>();
  const [pagination, go] = useState<{ tick: number; before: number }>();
  const cursor = pagination?.tick === tick ? pagination.before : undefined;
  const [version, refresh] = useState(0);
  const [error, fail] = useState("");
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
  if (!mailbox) return <div className="panel empty">请先创建邮箱</div>;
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
          自动分类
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
              {views[k]}
            </button>
          ))}
          {category && (
            <button
              className="task-category"
              title="清除分类筛选"
              onClick={() => {
                setCategory("");
                reset();
              }}
            >
              {category} ×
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
              title={"只看" + t.category}
              onClick={() => {
                setCategory(t.category);
                reset();
              }}
            >
              {t.category}
            </button>
            <button className="task-main" onClick={() => open(t)}>
              <span>
                <b>{t.subject || "无主题"}</b>
                <small>{t.sender}</small>
              </span>
              <span className={"task-status " + t.state}>
                {t.flow === "reminded" && t.state !== "done"
                  ? views.reminded
                  : views[t.state]}
              </span>
              <span className="task-owner">{t.ownerName ?? "—"}</span>
              <time>{stamp(t.updated)}</time>
              <ChevronRight />
            </button>
          </div>
        ))}
        {busy ? (
          <p className="center">正在加载…</p>
        ) : (
          !error &&
          page &&
          (!page.items.length ? (
            <div className="empty">
              <ListChecks />
              <h2>暂无{view === "all" ? "" : views[view]}任务</h2>
              <p>开启自动分类，或在收件箱中把邮件加入任务中心。</p>
            </div>
          ) : (
            page.next && (
              <button
                className="more"
                onClick={() => go({ tick, before: page.next! })}
              >
                加载更多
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
