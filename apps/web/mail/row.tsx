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
  const incoming = item.state === "received";
  const state =
    !incoming && item.state !== "pending"
      ? labels[item.state as keyof typeof labels]
      : undefined;
  const flag = item.starred ? "取消星标" : "添加星标";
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
            <i className="unread-dot" role="img" aria-label="未读" />
          )}
        </span>
        <span className="mail-copy">
          <span className="mail-peer">
            <b dir="auto">{incoming ? item.peer : "发给 " + item.peer}</b>
            {item.count > 1 && (
              <span className="thread-count" title={item.count + " 封邮件"}>
                {item.count}
              </span>
            )}
            <MessageTime at={item.at} />
          </span>
          <strong dir="auto">{item.subject}</strong>
          <span dir="auto" className="excerpt">
            {item.preview || "无文本正文"}
          </span>
          <span className="chips">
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
            {item.files && <Paperclip aria-label="有附件" />}
            {!!item.pending && (
              <small className="waiting">
                待审批{item.pending > 1 ? " " + item.pending : ""}
              </small>
            )}
            {state && <small>{state}</small>}
            {!!item.taskCount && (
              <small
                className="has-task"
                title={
                  item.ownerName
                    ? "在办任务负责人 · " + item.ownerName
                    : "有 " + item.taskCount + " 个任务"
                }
              >
                {item.ownerName ? <Bot /> : <ClipboardCheck />}
                <span>
                  {item.ownerName || "任务"}
                  {item.taskCount > 1 ? " · " + item.taskCount : ""}
                </span>
              </small>
            )}
            {!!item.labels.length && (
              <small className="row-label" title={item.labels.join("、")}>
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
