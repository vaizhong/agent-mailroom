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
  return (
    <div className="thread-actions">
      <button
        onClick={back}
        title={origin ? "返回" + origin : "返回列表"}
        aria-label={origin ? "返回" + origin : "返回列表"}
        className="thread-back"
      >
        <ArrowLeft />
        <span>{origin ?? "邮件列表"}</span>
      </button>
      {step && position >= 0 && (
        <div className="thread-step">
          <span
            aria-label={
              "第 " + (position + 1) + " 个会话，共载入 " + length + " 个"
            }
          >
            {position + 1} / {length}
          </span>
          <button
            title="上一会话 (K)"
            aria-label="上一会话"
            disabled={position === 0}
            onClick={() => step(-1)}
          >
            <ChevronLeft />
          </button>
          <button
            title="下一会话 (J)"
            aria-label="下一会话"
            disabled={position === length - 1}
            onClick={() => step(1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {data && (
        <div className="thread-tools" role="group" aria-label="邮件操作">
          <button
            disabled={busy}
            title={data.starred ? "取消星标" : "添加星标"}
            aria-pressed={data.starred}
            className={data.starred ? "gold" : ""}
            onClick={() => change({ action: data.starred ? "unstar" : "star" })}
          >
            <Star />
            <span>{data.starred ? "已星标" : "星标"}</span>
          </button>
          <button disabled={busy} title="编辑标签" onClick={editTags}>
            <Tag />
            <span>标签</span>
          </button>
          {!!data.through && (
            <>
              <button
                disabled={busy}
                title={data.unread ? "标为已读" : "标为未读"}
                onClick={() =>
                  change({ action: data.unread ? "read" : "unread" })
                }
              >
                {data.unread ? <MailOpen /> : <Mail />}
                <span>{data.unread ? "标为已读" : "标为未读"}</span>
              </button>
              <button
                disabled={busy}
                title={data.archived ? "移回收件箱" : "归档"}
                onClick={() =>
                  change({ action: data.archived ? "restore" : "archive" })
                }
              >
                {data.archived ? <ArchiveRestore /> : <Archive />}
                <span>{data.archived ? "移回收件箱" : "归档"}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
