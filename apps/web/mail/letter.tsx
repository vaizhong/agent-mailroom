import { useCopy } from "../i18n";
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

function ExternalReply({
  at,
  mark,
  busy,
}: {
  at: number | null;
  mark: () => void;
  busy: boolean;
}) {
  const ui = useCopy();
  const [confirm, show] = useState(false);
  return (
    <div className="external-record">
      {at ? (
        <span>
          {ui.outsideReply} · {ui.stamp(at)}
        </span>
      ) : confirm ? (
        <>
          <p>{ui.outsideHelp}</p>
          <button disabled={busy} onClick={() => show(false)}>
            {ui.reviewAgain}
          </button>
          <button disabled={busy} className="primary" onClick={mark}>
            {ui.recordOutside}
          </button>
        </>
      ) : (
        <button disabled={busy} onClick={() => show(true)}>
          {ui.markOutside}
        </button>
      )}
    </div>
  );
}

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
  answered,
  record,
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
  answered: number | null;
  record?: () => void;
}) {
  const ui = useCopy();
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
        title={expanded ? ui.hideDetails : ui.showDetails}
        className="letter-head"
        onClick={() => toggle(!expanded)}
      >
        <Correspondent address={item.peer} outgoing={!incoming} />
        <span className="letter-who">
          <b dir="auto">{incoming ? item.peer : ui.toPeer(item.peer)}</b>
          <small>
            {incoming
              ? ui.recipient
              : ui[labels[item.state as keyof typeof labels]]}
            <AccountDot address={mailbox} />
            <span className="conversation-mailbox" title={mailbox}>
              {mailbox}
            </span>
            {item.task && !expanded && (
              <span className="collapsed-task">
                <ClipboardCheck />
                {ui.hasTask}
              </span>
            )}
            {item.files && <Paperclip aria-label={ui.hasAttachment} />}
          </small>
        </span>
        <MessageTime at={item.at} full />
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </button>
      {expanded && (
        <>
          <div className="letter-body">
            {item.bodyConflict && (
              <div className="mail-versions">{ui.bodyConflict}</div>
            )}
            {incoming ? (
              <Incoming api={api} mailbox={mailbox} id={item.id}>
                {record && (
                  <ExternalReply at={answered} mark={record} busy={busy} />
                )}
              </Incoming>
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
                    {ui.createTask}
                  </button>
                ) : (
                  <button
                    className={item.state === "pending" ? "primary" : "outline"}
                    onClick={review}
                  >
                    <Send />
                    {item.state === "pending"
                      ? ui.reviewDraft
                      : ui.approvalHistory}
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
