import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  ListChecks,
  ListFilter,
  MessagesSquare,
  PenLine,
  Send,
  Tag,
} from "lucide-react";
import type { Folder } from "../../../packages/core/threads";

const main = [
  ["inbox", "收件箱"],
  ["unread", "未读"],
  ["starred", "星标"],
] as const;
const other = [
  ["tasks", "有任务", ListChecks],
  ["pending", "待审批", PenLine],
  ["sent", "已发送", Send],
  ["archive", "归档", Archive],
  ["all", "全部邮件", MessagesSquare],
] as const;

export function Folders({
  folder,
  label,
  labels,
  searching,
  filter,
}: {
  folder: Folder;
  label: string;
  labels: string[];
  searching: boolean;
  filter: (key: Folder, label?: string) => void;
}) {
  const [open, show] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = !searching && !label && other.find(([key]) => key === folder);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!menu.current?.contains(e.target as Node)) show(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        dismiss();
      }
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  function dismiss() {
    show(false);
    trigger.current?.focus();
  }
  return (
    <div className="mail-folders" role="group" aria-label="邮件文件夹">
      {main.map(([key, name]) => (
        <button
          key={key}
          aria-pressed={key === folder && !label && !searching}
          onClick={() => filter(key)}
        >
          {name}
        </button>
      ))}
      <div className="filter-menu" ref={menu}>
        <button
          className="filter-trigger"
          ref={trigger}
          aria-expanded={open}
          aria-controls="mail-filters"
          data-filtered={!!(current || label)}
          onClick={() => show(!open)}
        >
          <ListFilter />
          <span>{current ? current[1] : label ? "标签" : "筛选"}</span>
          <ChevronDown />
        </button>
        {open && (
          <div
            className="filter-popup"
            id="mail-filters"
            role="group"
            aria-label="更多文件夹与标签"
          >
            {other.map(([key, name, Icon]) => (
              <button
                key={key}
                aria-pressed={!!current && current[0] === key}
                onClick={() => {
                  dismiss();
                  filter(key);
                }}
              >
                <Icon />
                {name}
                {current && current[0] === key && <Check />}
              </button>
            ))}
            {!!labels.length && (
              <>
                <div className="filter-label">标签</div>
                {labels.map((tag) => (
                  <button
                    key={tag}
                    aria-pressed={label === tag}
                    onClick={() => {
                      dismiss();
                      filter("all", tag);
                    }}
                  >
                    <Tag />
                    <span>{tag}</span>
                    {label === tag && <Check />}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
