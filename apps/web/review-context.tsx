import { useEffect, useState } from "react";
import { ChevronDown, History, TriangleAlert } from "lucide-react";
import type { Draft, Message } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";
import { useCopy, useFeedback } from "./i18n";

// Highlight a single changed region in linear time, including CJK and emoji.
export function Changes({ before, after }: { before: string; after: string }) {
  const ui = useCopy();
  if (before === after) return <small>{ui.unchangedText}</small>;
  const left = Array.from(before),
    right = Array.from(after);
  let start = 0,
    end = 0;
  const size = Math.min(left.length, right.length);
  while (start < size && left[start] === right[start]) start++;
  while (end < size - start && left.at(-1 - end) === right.at(-1 - end)) end++;
  return (
    <div className="draft-text review-diff" dir="auto">
      {left.slice(0, start).join("")}
      <del>{left.slice(start, left.length - end).join("")}</del>
      <ins>{right.slice(start, right.length - end).join("")}</ins>
      {left.slice(left.length - end).join("")}
    </div>
  );
}

export function Versions({ draft }: { draft: Draft }) {
  const ui = useCopy();
  const items = draft.versions;
  if (!items?.length) return null;
  return (
    <details className="review-history">
      <summary>
        <History />
        {ui.versionHistory} · {items.length}
      </summary>
      {items.map((item, index) => (
        <section key={item.revision}>
          <p>
            {ui.stamp(item.at)} · {item.actor} ·{" "}
            <code>{item.revision.slice(0, 8)}</code>
          </p>
          {item.reason && <p dir="auto">{item.reason}</p>}
          <Changes
            before={item.body}
            after={index ? items[index - 1].body : draft.text}
          />
          <details>
            <summary>
              {ui.beforeEdit} · <code>{item.previous.slice(0, 8)}</code>
            </summary>
            <div className="draft-text" dir="auto">
              {item.body}
            </div>
          </details>
        </section>
      ))}
    </details>
  );
}

function SourceMessage({
  api,
  id,
  mailbox,
  title,
  show,
}: {
  api: ConsoleApi;
  id: string;
  mailbox: string;
  title: string;
  show: boolean;
}) {
  const ui = useCopy();
  const [expanded, toggle] = useState(show);
  const [message, set] = useState<Message>();
  const [offset, next] = useState(0);
  const [attempt, retry] = useState(0);
  const [error, fail] = useFeedback();
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!expanded || (message && offset !== message.nextOffset)) return;
    const controller = new AbortController();
    wait(true);
    fail("");
    api
      .read({ mailbox, id, format: "text", offset }, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted)
          set((previous) => ({
            ...page,
            content: (previous?.content ?? "") + page.content,
          }));
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [api, id, mailbox, expanded, offset, attempt]);
  return (
    <details
      className="review-source"
      open={expanded}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        {title}
        <ChevronDown aria-hidden />
      </summary>
      {message && (
        <>
          <p>
            <bdi>{message.sender}</bdi> · {ui.stamp(message.received)}
          </p>
          <strong dir="auto">{message.subject}</strong>
          {message.bodyConflict && <p className="notice">{ui.bodyConflict}</p>}
          <div className="draft-text" dir="auto">
            {message.content}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        ui.loading
      ) : error ? (
        <button onClick={() => retry((n) => n + 1)}>{ui.reload}</button>
      ) : (
        message?.nextOffset && (
          <button onClick={() => next(message.nextOffset!)}>
            {ui.loadMore}
          </button>
        )
      )}
    </details>
  );
}

export function Context({ api, draft }: { api: ConsoleApi; draft: Draft }) {
  const ui = useCopy();
  const c = draft.context;
  if (!draft.parent) return null;
  const pending = draft.state === "pending";
  const changed = c?.latest !== draft.parent && !!c;
  const blocked = c?.result === "sending" || c?.result === "unknown";
  return (
    <>
      {c && (c.stale || c.replied) && pending && (
        <div className="review-warning" role="status">
          <TriangleAlert />
          <div>
            {c.result && (
              <strong>
                {ui.lastReply} ·{" "}
                {c.result === "external"
                  ? ui.outsideReply
                  : c.result === "sent"
                    ? ui.accepted
                    : c.result === "simulated"
                      ? ui.simulated
                      : c.result === "sending"
                        ? ui.sending
                        : ui.unknownResult}
                {c.responder && (
                  <>
                    {" "}
                    · <bdi>{c.responder}</bdi>
                  </>
                )}{" "}
                {c.replied && <> · {ui.stamp(c.replied)}</>}
              </strong>
            )}
            {c.stale && <p>{blocked ? ui.reviewBlocked : ui.reviewStale}</p>}
          </div>
        </div>
      )}
      {changed && c.replyTo !== draft.to && (
        <p className="notice">
          {ui.newReplyAddress} · <bdi>{c.replyTo ?? "—"}</bdi>
        </p>
      )}
      {changed && (
        <SourceMessage
          key={c.latest}
          api={api}
          id={c.latest}
          mailbox={draft.mailbox}
          title={ui.latestInbound}
          show={pending}
        />
      )}
      <SourceMessage
        key={draft.parent}
        api={api}
        id={draft.parent}
        mailbox={draft.mailbox}
        title={ui.originalMail}
        show={!!(pending && c?.stale && !changed)}
      />
    </>
  );
}
