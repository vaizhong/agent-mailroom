import { useCopy } from "../i18n";
import { Bot, ClipboardCheck, Paperclip, Star } from "lucide-react";
import type { Conversation } from "../../../packages/core/threads";
import { labels } from "../outbox";
import { AccountDot, Correspondent, MessageTime } from "./identity";

export function Row({
  item,
  account,
  active,
  open,
  star,
}: {
  item: Conversation;
  account?: string;
  active: boolean;
  open: () => void;
  star: () => void;
}) {
  const ui = useCopy();
  const incoming = item.state === "received";
  const state =
    !incoming && item.state !== "pending"
      ? ui[labels[item.state as keyof typeof labels]]
      : undefined;
  const flag = item.starred ? ui.unstar : ui.star;
  return (
    <div
      className={
        "mail-row" + (active ? " current" : "") + (item.unread ? " unread" : "")
      }
    >
      <button
        className="mail-open"
        onClick={open}
        aria-current={active ? "true" : undefined}
      >
        <span className="sender-mark">
          <Correspondent address={item.peer} outgoing={!incoming} />
          {item.unread && (
            <i className="unread-dot" role="img" aria-label={ui.unread} />
          )}
        </span>
        <span className="mail-copy">
          <span className="mail-peer">
            <b dir="auto">{incoming ? item.peer : ui.toPeer(item.peer)}</b>
            {item.count > 1 && (
              <span
                className="thread-count"
                title={ui.messageCount(item.count)}
              >
                {item.count}
              </span>
            )}
            <MessageTime at={item.at} />
          </span>
          <strong dir="auto">{item.subject}</strong>
          <span dir="auto" className="excerpt">
            {item.preview || ui.noPreview}
          </span>
          <span className="chips">
            {item.bodyConflict && (
              <small className="waiting" title={ui.bodyConflict}>
                {ui.reviewNeeded}
              </small>
            )}
            {account && (
              <small
                className="source-address"
                aria-label={item.mailbox}
                title={item.mailbox}
              >
                <AccountDot address={item.mailbox} />
                <span>{account}</span>
              </small>
            )}
            {item.files && <Paperclip aria-label={ui.hasAttachment} />}
            {!!item.pending && (
              <small className="waiting">
                {ui.pending}
                {item.pending > 1 ? " " + item.pending : ""}
              </small>
            )}
            {state && <small>{state}</small>}
            {!!item.taskCount && (
              <small
                className="has-task"
                title={
                  item.ownerName
                    ? ui.ownerHint(item.ownerName)
                    : ui.taskCount(item.taskCount)
                }
              >
                {item.ownerName ? <Bot /> : <ClipboardCheck />}
                <span>
                  {item.ownerName || ui.task}
                  {item.taskCount > 1 ? " · " + item.taskCount : ""}
                </span>
              </small>
            )}
            {!!item.labels.length && (
              <small className="row-label" title={ui.list(item.labels)}>
                <span>{item.labels[0]}</span>
                {item.labels.length > 1 && "+" + (item.labels.length - 1)}
              </small>
            )}
          </span>
        </span>
      </button>
      <button
        className={"row-star" + (item.starred ? " gold" : "")}
        title={flag}
        aria-label={flag}
        aria-pressed={item.starred}
        onClick={star}
      >
        <Star />
      </button>
    </div>
  );
}
