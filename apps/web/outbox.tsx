import { useCopy, useFeedback, type TextKey } from "./i18n";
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
import { ConsoleApi, describe } from "./api";
import { Modal } from "./forms";
import "./outbox.css";
import type { MailTarget } from "../../packages/core/threads";

export const labels: Record<State, TextKey> = {
  pending: "pending",
  sending: "sending",
  sent: "accepted",
  simulated: "simulated",
  rejected: "rejected",
  cancelled: "withdrawn",
  inactive: "inactive",
  unknown: "unknownResult",
  failed: "sendFailed",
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
  const ui = useCopy();
  const [view, show] = useState<View>("pending");
  const [cursors, page] = useState<number[]>([]);
  const [refresh, reload] = useState(0);
  const [data, set] = useState<DraftPage>();
  const [selected, open] = useState<string>();
  const [error, fail] = useFeedback();
  const [notice, notify] = useState<Pick<Draft, "state" | "to">>();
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
    notify(undefined);
  }
  function finish(result?: Draft) {
    open(undefined);
    reload((n) => n + 1);
    if (result) notify({ state: result.state, to: result.to });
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
          {ui.pending} {data?.pending}
        </button>
        <button
          aria-pressed={view === "history"}
          onClick={() => {
            if (view !== "history") move("history", []);
          }}
        >
          {ui.history}
        </button>
        <div />
        {(before || data?.next) && (
          <>
            <button
              aria-label={ui.prevPage}
              disabled={!before}
              onClick={() => move(view, cursors.slice(0, -1))}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label={ui.nextPage}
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
          {ui[labels[notice.state]]} · {notice.to}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!data ? (
        !error && ui.loading
      ) : !data.items.length ? (
        <div className="panel empty">
          <CheckCheck />
          <h2>{view === "pending" ? ui.noApprovals : ui.noHistory}</h2>
          {view === "pending" && <p>{ui.emptyApprovals}</p>}
        </div>
      ) : (
        <div className="panel">
          {data.items.map((d) => (
            <button
              key={d.id}
              className="draft-row"
              onClick={() => {
                open(d.id);
                notify(undefined);
              }}
            >
              <span className="glyph">{d.parent ? <Reply /> : <Send />}</span>
              <span className="draft-main">
                <b>{d.subject}</b>
                <small>
                  {d.automation && ui.autoReply + " · "}
                  {d.name} · {d.mailbox}
                </small>
              </span>
              <span className="draft-to">
                <small>{ui.recipient}</small>
                <bdi>{d.to}</bdi>
              </span>
              <span className="draft-meta">
                <span className={"draft-state " + d.state}>
                  {ui[labels[d.state]]}
                </span>
                <time>{ui.stamp(d.updated)}</time>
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
  const ui = useCopy();
  const [message, set] = useState<Message>();
  const [error, fail] = useFeedback();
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
      <summary>{ui.originalMail}</summary>
      {message && <div className="draft-text">{message.content}</div>}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        ui.loading
      ) : error || message?.nextOffset ? (
        <button onClick={load}>{error ? ui.reload : ui.loadMore}</button>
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
  const ui = useCopy();
  const [draft, set] = useState<Draft>();
  const [decision, choose] = useState<Decision>();
  const [reason, write] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useFeedback();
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
          ? "reviewChanged"
          : "reviewUnclear",
      );
      wait(false);
    }
  }
  const demo = draft?.mode === "demo";
  const reject = decision === "reject";
  const button = demo
    ? ui.approveDemo
    : draft?.retryable
      ? ui.resend
      : ui.approveSend;
  return (
    <Modal
      busy={busy}
      title={
        draft
          ? ui[labels[draft.state]] +
            " · " +
            (draft.parent ? ui.reply : ui.newMessage)
          : ui.mailDetails
      }
      close={() => finish()}
    >
      {error && <p role="alert">{error}</p>}
      {!draft ? (
        !error && ui.loading
      ) : (
        <div className="review">
          <h3 dir="auto">{draft.subject}</h3>
          <dl>
            <dt>{draft.automation ? ui.autoReply : ui.submittedBy}</dt>
            <dd>
              {draft.name} · {ui.stamp(draft.created)}
            </dd>
            <dt>{ui.sender}</dt>
            <dd>{draft.mailbox}</dd>
            <dt>{ui.recipient}</dt>
            <dd>
              <strong>{draft.to}</strong>
            </dd>
            {draft.parent && (
              <>
                <dt>{ui.originalSender}</dt>
                <dd>
                  <bdi>{draft.originalSender}</bdi>
                </dd>
              </>
            )}
          </dl>
          {draft.parent && draft.originalSender !== draft.to && (
            <p className="notice">{ui.replyMismatch}</p>
          )}
          <div className="draft-text" dir="auto">
            {draft.text}
          </div>
          {jump && !decision && (
            <button className="outline" onClick={() => jump(draft)}>
              {ui.openThread}
            </button>
          )}
          {draft.parent && <Original draft={draft} api={api} />}
          {draft.reason && (
            <p>
              {draft.state === "rejected"
                ? ui.returnReason
                : ui.providerResponse}{" "}
              · {draft.reason}
            </p>
          )}
          {draft.providerId && <p>Resend ID · {draft.providerId}</p>}
          {draft.state === "unknown" && (
            <p className="notice">{ui.checkDelivery}</p>
          )}
          {["failed", "unknown"].includes(draft.state) && !draft.retryable && (
            <p>{draft.automation ? ui.noAutoRetry : ui.retryDisabled}</p>
          )}
          {!error && (draft.state === "pending" || draft.retryable) && (
            <>
              {demo && <p className="demo-note">{ui.demoSending}</p>}
              {draft.mode === "disabled" && (
                <p className="notice">{ui.checkSender}</p>
              )}
              {decision ? (
                <>
                  {reject ? (
                    <label>
                      {ui.returnReason}{" "}
                      <textarea
                        autoFocus
                        rows={3}
                        value={reason}
                        maxLength={500}
                        onChange={(e) => write(e.target.value)}
                        placeholder={ui.noteToAgent}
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
                      {demo ? ui.confirmDemoTo : ui.confirmSendTo}{" "}
                      <strong>{draft.to}</strong>
                    </p>
                  )}
                  <div className="review-actions">
                    <button disabled={busy} onClick={() => choose(undefined)}>
                      {ui.reviewAgain}
                    </button>
                    <button
                      disabled={busy || (reject && !reason.trim())}
                      className={reject ? "primary danger" : "primary"}
                      onClick={decide}
                    >
                      {busy
                        ? ui.processing
                        : reject
                          ? ui.confirmReturn
                          : demo
                            ? ui.confirmDemo
                            : ui.confirmSend}
                    </button>
                  </div>
                </>
              ) : (
                <div className="review-actions first-step">
                  {draft.state === "pending" && (
                    <button className="danger" onClick={() => choose("reject")}>
                      <Undo2 />
                      {ui.returnDraft}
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
