import { useEffect, useState, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Paperclip,
  Send,
  UserPlus,
} from "lucide-react";
import { ConsoleApi } from "../api";
import type { Agent } from "../../../packages/core/contracts";
import type { MailEntry } from "../../../packages/core/threads";
import { Incoming, Outgoing } from "../inbox";
import { labels } from "../outbox";
import { AccountDot, Correspondent, MessageTime } from "./identity";
import { TaskStrip } from "./task-strip";

export function Letter({
  api,
  item,
  mailbox,
  agents,
  initial,
  shortcut,
  task,
  review,
  busy,
  version,
}: {
  api: ConsoleApi;
  item: MailEntry;
  mailbox: string;
  agents: Agent[];
  initial: boolean;
  shortcut: boolean;
  task: (assign?: boolean) => void;
  review: () => void;
  busy: boolean;
  version: number;
}) {
  const [expanded, toggle] = useState(initial);
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    if (
      initial &&
      article.current &&
      article.current.getBoundingClientRect().top > window.innerHeight * 0.7
    )
      article.current.scrollIntoView({ block: "start" });
  }, [initial]);
  const incoming = item.state === "received";
  return (
    <article
      ref={article}
      className={"letter " + (incoming ? "received" : "outgoing")}
    >
      <button
        aria-expanded={expanded}
        className="letter-head"
        onClick={() => toggle(!expanded)}
      >
        <Correspondent address={item.peer} outgoing={!incoming} />
        <span className="letter-who">
          <b dir="auto">{incoming ? item.peer : "发给 " + item.peer}</b>
          <small>
            {incoming ? "收件人" : labels[item.state as keyof typeof labels]}
            <AccountDot address={mailbox} />
            <span className="conversation-mailbox" title={mailbox}>
              {mailbox}
            </span>
            {item.task && !expanded && (
              <span className="collapsed-task">
                <ClipboardCheck />
                有任务
              </span>
            )}
            {item.files && <Paperclip aria-label="有附件" />}
          </small>
        </span>
        <MessageTime at={item.at} full />
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </button>
      {expanded && (
        <>
          <div className="letter-body">
            {incoming ? (
              <Incoming api={api} mailbox={mailbox} id={item.id} />
            ) : (
              <Outgoing key={item.state} api={api} id={item.id} />
            )}
          </div>
          {incoming && item.task ? (
            <TaskStrip
              api={api}
              mailbox={mailbox}
              id={item.id}
              agents={agents}
              version={version}
              open={task}
              busy={busy}
            />
          ) : (
            !shortcut && (
              <footer>
                {incoming ? (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => task()}
                  >
                    <UserPlus />
                    创建任务并分派
                  </button>
                ) : (
                  <button
                    className={item.state === "pending" ? "primary" : "outline"}
                    onClick={review}
                  >
                    <Send />
                    {item.state === "pending" ? "审阅草稿" : "审批记录"}
                  </button>
                )}
              </footer>
            )
          )}
        </>
      )}
    </article>
  );
}
