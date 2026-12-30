import { useCopy } from "./i18n";
import { unified } from "../../packages/core/sources";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Inbox,
  Search,
} from "lucide-react";
import { Modal } from "./forms";
import type { Mailbox } from "../../packages/core/contracts";

export function matchingBoxes(boxes: Mailbox[], query: string) {
  const needle = query.trim().toLowerCase();
  return boxes.filter((box) =>
    [box.address, box.label].some((field) =>
      field.toLowerCase().includes(needle),
    ),
  );
}

export function MailboxPicker({
  boxes,
  combine = false,
  value,
  select,
}: {
  boxes: Mailbox[];
  combine?: boolean;
  value: string;
  select: (address: string) => void;
}) {
  const ui = useCopy();
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const [cursor, point] = useState(0);
  const caption = value === unified ? ui.unified : value;
  const results = matchingBoxes(boxes, query);
  if (
    combine &&
    boxes.length > 1 &&
    (!query.trim() ||
      ui.unified.toLowerCase().includes(query.trim().toLowerCase()))
  )
    results.unshift({
      address: unified,
      label: ui.unified,
      count: boxes.reduce((n, b) => n + b.count, 0),
      latest: null,
    });
  function choose(address: string) {
    show(false);
    if (address !== value) select(address);
  }
  return (
    <>
      <button
        className="box-switch"
        title={ui.switchMailbox + " · " + caption}
        aria-label={ui.switchMailbox + " " + caption}
        aria-haspopup="dialog"
        onClick={() => {
          search("");
          point(0);
          show(true);
        }}
      >
        {!combine && <Inbox />}
        <b>{caption}</b>
        {combine ? <ChevronDown /> : <ChevronsUpDown />}
      </button>
      {open && (
        <Modal title={ui.switchMailbox} close={() => show(false)}>
          <form
            className="switch-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (results[cursor]) choose(results[cursor].address);
            }}
          >
            <Search />
            <input
              type="search"
              placeholder={ui.searchBoxes}
              aria-label={ui.findMailbox}
              value={query}
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                search(e.target.value);
                point(0);
              }}
              onKeyDown={(e) => {
                if (
                  !["ArrowDown", "ArrowUp"].includes(e.key) ||
                  !results.length
                )
                  return;
                e.preventDefault();
                const next =
                  (cursor + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                  results.length;
                point(next);
                document
                  .getElementById("switch-" + next)
                  ?.scrollIntoView({ block: "nearest" });
              }}
            />
          </form>
          <div className="switch-list">
            {!results.length && <p className="center">{ui.noMailboxMatch}</p>}
            {results.map((b, i) => (
              <button
                id={"switch-" + i}
                key={b.address}
                className={cursor === i ? "highlight" : ""}
                onClick={() => choose(b.address)}
                aria-current={b.address === value ? "true" : undefined}
              >
                <span>
                  <b>{b.address === unified ? b.label : b.address}</b>
                  <small>
                    {b.address === unified
                      ? ui.mailboxCount(boxes.length) + " · "
                      : b.label === b.address
                        ? ""
                        : b.label + " · "}
                    {ui.receivedCount(b.count)}
                  </small>
                </span>
                {b.address === value && <Check />}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
