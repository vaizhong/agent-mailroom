import { useCopy, useFeedback } from "./i18n";
import { useState, useEffect } from "react";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Reply,
  Send,
} from "lucide-react";
import type { Draft, DraftPage } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";
import { Review } from "./review";
import { labels } from "./draft-state";
import "./outbox.css";
import type { MailTarget } from "../../packages/core/threads";

export { labels, Review };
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
                <span
                  className={
                    "draft-state " + (d.needsReview ? "needs-review" : d.state)
                  }
                >
                  {d.needsReview ? ui.reviewNeeded : ui[labels[d.state]]}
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
