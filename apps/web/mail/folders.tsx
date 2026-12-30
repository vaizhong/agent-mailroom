import { useCopy } from "../i18n";
import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  ListChecks,
  ListFilter,
  MessagesSquare,
  PenLine,
  MailQuestion,
  Send,
  Tag,
} from "lucide-react";
import type { Folder } from "../../../packages/core/threads";

const main = [
  ["inbox", "inbox"],
  ["unread", "unread"],
  ["starred", "starred"],
] as const;
const other = [
  ["unanswered", "unanswered", MailQuestion],
  ["tasks", "hasTask", ListChecks],
  ["pending", "pending", PenLine],
  ["sent", "sent", Send],
  ["archive", "archiveFolder", Archive],
  ["all", "allMail", MessagesSquare],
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
  const ui = useCopy();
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
    <div className="mail-folders" role="group" aria-label={ui.folders}>
      {main.map(([key, name]) => (
        <button
          key={key}
          aria-pressed={key === folder && !label && !searching}
          onClick={() => filter(key)}
        >
          {ui[name]}
        </button>
      ))}
      <div className="filter-menu" ref={menu}>
        <button
          className="filter-trigger"
          aria-label={current ? ui[current[1]] : label ? ui.labels : ui.filters}
          title={
            current && current[0] === "unanswered"
              ? ui.unansweredTip
              : current
                ? ui[current[1]]
                : label || ui.filters
          }
          ref={trigger}
          aria-expanded={open}
          aria-controls="mail-filters"
          data-filtered={!!(current || label)}
          onClick={() => show(!open)}
        >
          <ListFilter />
          <span>
            {current ? ui[current[1]] : label ? ui.labels : ui.filters}
          </span>
          <ChevronDown />
        </button>
        {open && (
          <div
            className="filter-popup"
            id="mail-filters"
            role="group"
            aria-label={ui.otherFolders}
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
                {ui[name]}
                {current && current[0] === key && <Check />}
              </button>
            ))}
            {!!labels.length && (
              <>
                <div className="filter-label">{ui.labels}</div>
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
