import { useCopy } from "../i18n";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Mail,
  MailOpen,
  Star,
  Tag,
} from "lucide-react";
import type { MailAction, MailFlags } from "../../../packages/core/threads";
import "./toolbar.css";

export function Toolbar({
  origin,
  back,
  step,
  position,
  length,
  data,
  busy,
  change,
  editTags,
}: {
  origin?: string;
  back: () => void;
  step?: (direction: number) => void;
  position: number;
  length: number;
  data?: MailFlags;
  busy: boolean;
  change: (action: MailAction) => void;
  editTags: () => void;
}) {
  const ui = useCopy();
  return (
    <div className="thread-actions">
      <button
        onClick={back}
        title={origin ? ui.backTo(origin) : ui.backList}
        aria-label={origin ? ui.backTo(origin) : ui.backList}
        className="thread-back"
      >
        <ArrowLeft />
        <span>{origin ?? ui.messageList}</span>
      </button>
      {step && position >= 0 && (
        <div className="thread-step">
          <span aria-label={ui.threadPosition(position + 1, length)}>
            {position + 1} / {length}
          </span>
          <button
            title={ui.previous + " (K)"}
            aria-label={ui.previous}
            disabled={position === 0}
            onClick={() => step(-1)}
          >
            <ChevronLeft />
          </button>
          <button
            title={ui.next + " (J)"}
            aria-label={ui.next}
            disabled={position === length - 1}
            onClick={() => step(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {data && (
        <div className="thread-tools" role="group" aria-label={ui.mailActions}>
          <button
            disabled={busy}
            aria-label={data.starred ? ui.unstar : ui.star}
            title={data.starred ? ui.unstar : ui.star}
            aria-pressed={data.starred}
            className={data.starred ? "gold" : ""}
            onClick={() => change({ action: data.starred ? "unstar" : "star" })}
          >
            <Star />
            <span>{data.starred ? ui.starredState : ui.starAction}</span>
          </button>
          <button
            disabled={busy}
            aria-label={ui.editLabels}
            title={ui.editLabels}
            onClick={editTags}
          >
            <Tag />
            <span>{ui.labels}</span>
          </button>
          {!!data.through && (
            <>
              <button
                disabled={busy}
                aria-label={data.unread ? ui.markRead : ui.markUnread}
                title={data.unread ? ui.markRead : ui.markUnread}
                onClick={() =>
                  change({ action: data.unread ? "read" : "unread" })
                }
              >
                {data.unread ? <MailOpen /> : <Mail />}
                <span className="tool-long">
                  {data.unread ? ui.markRead : ui.markUnread}
                </span>
                <span className="tool-short">
                  {data.unread ? ui.readShort : ui.unreadShort}
                </span>
              </button>
              <button
                disabled={busy}
                aria-label={data.archived ? ui.restore : ui.archive}
                title={data.archived ? ui.restore : ui.archive}
                onClick={() =>
                  change({ action: data.archived ? "restore" : "archive" })
                }
              >
                {data.archived ? <ArchiveRestore /> : <Archive />}
                <span className="tool-long">
                  {data.archived ? ui.restore : ui.archive}
                </span>
                <span className="tool-short">
                  {data.archived ? ui.restoreShort : ui.archive}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
