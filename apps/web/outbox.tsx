import { useState, useEffect } from "react";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Reply,
  Send,
  Undo2,
} from "lucide-react";
import type {
  Draft,
  DraftPage,
  State,
  Message,
} from "../../packages/core/contracts";
import { ConsoleApi, stamp, describe } from "./api";
import { Modal } from "./forms";
import "./outbox.css";
import type { MailTarget } from "../../packages/core/threads";

export const labels: Record<State, string> = {
  pending: "待审批",
  sending: "发送中",
  sent: "服务商已接收",
  simulated: "已模拟发送",
  rejected: "已退回",
  cancelled: "已撤回",
  inactive: "授权失效",
  unknown: "结果待核实",
  failed: "发送失败",
};
type Decision = "approve" | "retry" | "reject";
type View = "pending" | "history";

export function Outbox({
  api,
  tick,
  jump,
}: {
  api: ConsoleApi;
  tick: number;
  jump: (target: MailTarget) => void;
}) {
  const [view, show] = useState<View>("pending");
  const [cursors, page] = useState<number[]>([]);
  const [refresh, reload] = useState(0);
  const [data, set] = useState<DraftPage>();
  const [selected, open] = useState<string>();
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const before = cursors.at(-1);
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    api
      .request<DraftPage>("admin/outbox", { view, before }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          if (before && !result.items.length) page((prev) => prev.slice(0, -1));
          else set(result);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, view, before, tick, refresh]);
  function move(next: View, stack: number[]) {
    set(undefined);
    page(stack);
    show(next);
    notify("");
  }
  function finish(result?: Draft) {
    open(undefined);
    reload((n) => n + 1);
    if (result) notify(labels[result.state] + " · " + result.to);
  }
  return (
    <>
      <div className="queue-tools">
        <button
          aria-pressed={view === "pending"}
          onClick={() => {
            if (view !== "pending") move("pending", []);
          }}
        >
          待审批 {data?.pending}
        </button>
        <button
          aria-pressed={view === "history"}
          onClick={() => {
            if (view !== "history") move("history", []);
          }}
        >
          处理记录
        </button>
        <div />
        {(before || data?.next) && (
          <>
            <button
              aria-label="上一页"
              disabled={!before}
              onClick={() => move(view, cursors.slice(0, -1))}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="下一页"
              disabled={!data?.next}
              onClick={() => {
                if (data?.next) move(view, [...cursors, data.next]);
              }}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {notice && (
        <p className="queue-notice" role="status">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!data ? (
        !error && "正在加载…"
      ) : !data.items.length ? (
        <div className="panel empty">
          <CheckCheck />
          <h2>{view === "pending" ? "暂无待审批邮件" : "暂无处理记录"}</h2>
          {view === "pending" && <p>Agent 提交的新邮件和回复会显示在这里。</p>}
        </div>
      ) : (
        <div className="panel">
          {data.items.map((d) => (
            <button
              key={d.id}
              className="draft-row"
              onClick={() => {
                open(d.id);
                notify("");
              }}
            >
              <span className="glyph">{d.parent ? <Reply /> : <Send />}</span>
              <span className="draft-main">
                <b>{d.subject}</b>
                <small>
                  {d.automation && "自动回复 · "}
                  {d.name} · {d.mailbox}
                </small>
              </span>
              <span className="draft-to">
                <small>收件人 </small>
                <bdi>{d.to}</bdi>
              </span>
              <span className="draft-meta">
                <span className={"draft-state " + d.state}>
                  {labels[d.state]}
                </span>
                <time>{stamp(d.updated)}</time>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      {selected && (
        <Review
          jump={(t) => {
            open(undefined);
            jump(t);
          }}
          api={api}
          id={selected}
          finish={finish}
        />
      )}
    </>
  );
}

function Original({ draft, api }: { draft: Draft; api: ConsoleApi }) {
  const [message, set] = useState<Message>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  async function load() {
    if (!draft.parent) return;
    wait(true);
    fail("");
    try {
      const next = await api.read({
        mailbox: draft.mailbox,
        id: draft.parent,
        format: "text",
        offset: message?.nextOffset ?? 0,
      });
      set({ ...next, content: (message?.content ?? "") + next.content });
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !message && !busy) void load();
      }}
    >
      <summary>查看原邮件</summary>
      {message && <div className="draft-text">{message.content}</div>}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        "正在加载…"
      ) : error || message?.nextOffset ? (
        <button onClick={load}>{error ? "重新加载" : "加载更多"}</button>
      ) : null}
    </details>
  );
}

export function Review({
  jump,
  id,
  api,
  finish,
}: {
  id: string;
  api: ConsoleApi;
  finish: (result?: Draft) => void;
  jump?: (target: MailTarget) => void;
}) {
  const [draft, set] = useState<Draft>();
  const [decision, choose] = useState<Decision>();
  const [reason, write] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const path = "outbox/" + id;
  useEffect(() => {
    const controller = new AbortController();
    api
      .request<Draft>("admin/" + path, {}, controller.signal)
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, path]);
  async function decide() {
    if (!draft || !decision || busy) return;
    wait(true);
    try {
      const result = await api.change<Draft>(path + "/" + decision, {
        revision: draft.revision,
        ...(decision === "reject" ? { reason } : { mode: draft.mode }),
      });
      finish(result);
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "审批状态或发信配置已变更，请关闭后重新核对。"
          : "未能确认处理结果，请关闭并查看处理记录。",
      );
      wait(false);
    }
  }
  const demo = draft?.mode === "demo";
  const reject = decision === "reject";
  const button = demo
    ? "批准模拟发送"
    : draft?.retryable
      ? "重新发送"
      : "批准并发送";
  return (
    <Modal
      busy={busy}
      title={
        draft
          ? labels[draft.state] + " · " + (draft.parent ? "回复" : "新邮件")
          : "邮件详情"
      }
      close={() => finish()}
    >
      {error && <p role="alert">{error}</p>}
      {!draft ? (
        !error && "正在加载…"
      ) : (
        <div className="review">
          <h3 dir="auto">{draft.subject}</h3>
          <dl>
            <dt>{draft.automation ? "自动回复" : "提交人"}</dt>
            <dd>
              {draft.name} · {stamp(draft.created)}
            </dd>
            <dt>发件人</dt>
            <dd>{draft.mailbox}</dd>
            <dt>收件人</dt>
            <dd>
              <strong>{draft.to}</strong>
            </dd>
            {draft.parent && (
              <>
                <dt>原发件人</dt>
                <dd>
                  <bdi>{draft.originalSender}</bdi>
                </dd>
              </>
            )}
          </dl>
          {draft.parent && draft.originalSender !== draft.to && (
            <p className="notice">回复地址与原发件人不同，请核实收件人。</p>
          )}
          <div className="draft-text" dir="auto">
            {draft.text}
          </div>
          {jump && !decision && (
            <button className="outline" onClick={() => jump(draft)}>
              打开完整会话
            </button>
          )}
          {draft.parent && <Original draft={draft} api={api} />}
          {draft.reason && (
            <p>
              {draft.state === "rejected" ? "退回原因" : "服务响应"} ·{" "}
              {draft.reason}
            </p>
          )}
          {draft.providerId && <p>Resend ID · {draft.providerId}</p>}
          {draft.state === "unknown" && (
            <p className="notice">服务商可能已接收，请先核实发送记录。</p>
          )}
          {["failed", "unknown"].includes(draft.state) && !draft.retryable && (
            <p>
              {draft.automation
                ? "自动回复不会补发。请先核对服务商记录。"
                : "当前无法重试，请核对授权、发信配置和首次批准时间。"}
            </p>
          )}
          {!error && (draft.state === "pending" || draft.retryable) && (
            <>
              {demo && (
                <p className="demo-note">演示模式 · 不会投递至真实邮箱</p>
              )}
              {draft.mode === "disabled" && (
                <p className="notice">
                  此地址未启用发信，请检查 Resend 密钥和发件地址白名单。
                </p>
              )}
              {decision ? (
                <>
                  {reject ? (
                    <label>
                      退回原因
                      <textarea
                        autoFocus
                        rows={3}
                        value={reason}
                        maxLength={500}
                        onChange={(e) => write(e.target.value)}
                        placeholder="告诉 Agent 需要修改的内容"
                      />
                    </label>
                  ) : (
                    <p
                      className="confirm-to"
                      tabIndex={-1}
                      ref={(el) => {
                        if (el) el.scrollIntoView({ block: "nearest" });
                      }}
                    >
                      {demo ? "确认模拟发送给 " : "确认通过 Resend 发送给 "}
                      <strong>{draft.to}</strong>？
                    </p>
                  )}
                  <div className="review-actions">
                    <button disabled={busy} onClick={() => choose(undefined)}>
                      返回核对
                    </button>
                    <button
                      disabled={busy || (reject && !reason.trim())}
                      className={reject ? "primary danger" : "primary"}
                      onClick={decide}
                    >
                      {busy
                        ? "处理中…"
                        : reject
                          ? "确认退回"
                          : demo
                            ? "确认模拟"
                            : "确认发送"}
                    </button>
                  </div>
                </>
              ) : (
                <div className="review-actions first-step">
                  {draft.state === "pending" && (
                    <button className="danger" onClick={() => choose("reject")}>
                      <Undo2 />
                      退回
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={draft.mode === "disabled"}
                    onClick={() =>
                      choose(draft.retryable ? "retry" : "approve")
                    }
                  >
                    <Send />
                    {button}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
