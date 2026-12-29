import { useEffect, useMemo, useRef, useState } from "react";
import { Inbox, MailOpen, RefreshCw, Search, Settings2, X } from "lucide-react";
import { unified } from "../../packages/core/sources";
import type { Agent, Mailbox } from "../../packages/core/contracts";
import type {
  Folder,
  MailFlags,
  MailTarget,
  ThreadPage,
  Conversation,
} from "../../packages/core/threads";
import { ConsoleApi, describe } from "./api";
import { MailboxPicker } from "./mailbox-picker";
import { ConversationView } from "./conversation";
import { Folders } from "./mail/folders";
import { Row } from "./mail/row";
import "./mailbox.css";

const splitView = "(min-width: 781px)";

function mailboxNames(boxes: Mailbox[]) {
  const labels = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of boxes) {
    if (labels.has(label)) duplicates.add(label);
    labels.add(label);
  }
  return new Map(
    boxes.map((b) => [
      b.address,
      duplicates.has(b.label) ? b.address : b.label,
    ]),
  );
}

export function MailboxView({
  api,
  boxes,
  mailbox,
  agents,
  selectBox,
  previewMailbox,
  target,
  leave,
  select,
  visible,
  manage,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  mailbox: string;
  agents: Agent[];
  selectBox: (address: string) => void;
  previewMailbox: (address: string) => void;
  target?: MailTarget;
  leave: () => void;
  select: (target: MailTarget | undefined) => void;
  visible: boolean;
  manage: () => void;
}) {
  const combined = mailbox === unified;
  const [folder, choose] = useState<Folder>("inbox");
  const [label, tag] = useState("");
  const [input, type] = useState("");
  const [q, search] = useState("");
  const [page, set] = useState<ThreadPage>();
  const [error, fail] = useState("");
  const [version, bump] = useState(0);
  const [tick, refreshDetail] = useState(0);
  const [before, older] = useState<string>();
  const [busy, wait] = useState(false);
  const previous = useRef<Folder>("inbox");
  const last = useRef<string | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const accounts = useMemo(() => mailboxNames(boxes), [boxes]);
  const [wide, resize] = useState(() => matchMedia(splitView).matches);
  useEffect(() => {
    const screen = matchMedia(splitView);
    const change = () => resize(screen.matches);
    screen.addEventListener("change", change);
    return () => screen.removeEventListener("change", change);
  }, []);
  // Only explicit selections enter history and mark messages as read.
  const [preview, showPreview] = useState<string | null>();
  const candidate =
    !target && wide && visible && preview !== null
      ? (page?.items.find((t) => t.id === preview) ?? page?.items[0])
      : undefined;
  const current = target ?? candidate;
  useEffect(() => {
    if (target) showPreview(null);
    else if (candidate) {
      showPreview(candidate.id);
      previewMailbox(candidate.mailbox);
    }
  }, [target, candidate?.id, candidate?.mailbox, previewMailbox]);
  const selected = useRef<MailTarget | undefined>(current);
  selected.current = current;
  function refresh() {
    older(undefined);
    bump((v) => v + 1);
  }
  function reload() {
    refresh();
    refreshDetail((n) => n + 1);
  }
  function filter(next: Folder, name = "", word = "") {
    if (!q && word) previous.current = folder;
    choose(next);
    tag(name);
    type(word);
    search(word);
    select(undefined);
    showPreview(undefined);
    set(undefined);
    refresh();
    if (list.current) list.current.scrollTop = 0;
  }
  function clearSearch() {
    if (q) filter(label ? "all" : previous.current, label);
    else type("");
  }
  useEffect(() => {
    const c = new AbortController();
    wait(true);
    fail("");
    api
      .request<ThreadPage>(
        "threads",
        { mailbox, folder, label, q, before },
        c.signal,
      )
      .then((result) => {
        if (c.signal.aborted) return;
        set((prev) =>
          before && prev
            ? { ...result, items: [...prev.items, ...result.items] }
            : result,
        );
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      })
      .finally(() => {
        if (!c.signal.aborted) wait(false);
      });
    return () => c.abort();
  }, [api, mailbox, folder, q, label, before, version]);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    async function poll() {
      if (document.hidden) return;
      try {
        const { latest } = await api.request<{ latest: string }>(
          "threads/latest",
          { mailbox },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (last.current !== undefined && latest !== last.current) reload();
        last.current = latest;
      } catch {
        /* Keep the current reading position during transient network outages. */
      }
    }
    void poll();
    const timer = setInterval(poll, 45000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [api, mailbox, visible]);
  function patch(id: string, flags: MailFlags) {
    if (folder === "starred" && !flags.starred) {
      if (id === selected.current?.id) {
        select(undefined);
        showPreview(undefined);
      }
      set((p) => p && { ...p, items: p.items.filter((t) => t.id !== id) });
      return;
    }
    set(
      (p) =>
        p && {
          ...p,
          items: p.items.map((t) => (t.id === id ? { ...t, ...flags } : t)),
        },
    );
  }
  async function star(item: Conversation) {
    try {
      const flags = await api.mark(item.mailbox, item.id, {
        action: item.starred ? "unstar" : "star",
      });
      patch(item.id, flags);
      if (item.id === selected.current?.id) refreshDetail((n) => n + 1);
      if (folder === "starred") refresh();
    } catch (e) {
      fail(describe(e));
    }
  }
  // Keep the open item navigable while automatic read receipts arrive.
  const rows = (page?.items ?? []).filter(
    (t) => folder !== "unread" || t.unread || t.id === current?.id,
  );
  const index = rows.findIndex((r) => r.id === current?.id);
  function step(direction: number) {
    const item = rows[index + direction];
    if (!item || index < 0) return;
    select({ mailbox: item.mailbox, id: item.id });
    list.current
      ?.querySelectorAll(".mail-row")
      [index + direction]?.scrollIntoView({ block: "nearest" });
  }
  useEffect(() => {
    if (!visible) return;
    const move = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        document.querySelector("dialog[open], .filter-popup")
      )
        return;
      if (e.key === "Escape" && !target && current) showPreview(null);
      if (e.key === "/" && (wide || !current)) {
        e.preventDefault();
        document.getElementById("mail-search")?.focus();
      }
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        if (index < 0 && rows[0])
          select({ mailbox: rows[0].mailbox, id: rows[0].id });
        else step(e.key === "j" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [target, current, visible, page, folder, wide]);
  return (
    <div className={"mail-layout" + (current ? " reading" : "")}>
      <section className="mail-column" aria-label="邮件列表">
        <header className="mail-head">
          <MailboxPicker
            combine
            boxes={boxes}
            value={mailbox}
            select={selectBox}
          />
          <button
            className="mail-refresh"
            onClick={reload}
            disabled={busy}
            title="刷新邮件"
            aria-label="刷新邮件"
          >
            <RefreshCw />
          </button>
          <button
            className="mail-manage"
            onClick={manage}
            title="管理邮箱"
            aria-label="管理邮箱"
          >
            <Settings2 />
          </button>
        </header>
        <form
          className="mail-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            filter(
              input.trim() || label ? "all" : q ? previous.current : folder,
              label,
              input.trim(),
            );
            document.getElementById("mail-search")?.blur();
          }}
        >
          <button aria-label="搜索邮件">
            <Search />
          </button>
          <input
            type="search"
            enterKeyHint="search"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (input || q) clearSearch();
                else e.currentTarget.blur();
              }
            }}
            value={input}
            onChange={(e) => type(e.target.value)}
            maxLength={150}
            id="mail-search"
            aria-label={combined ? "搜索所有邮箱" : "搜索当前邮箱"}
            placeholder="搜索邮件、地址或 Agent"
            aria-keyshortcuts="/"
          />
          {q || input ? (
            <button
              type="button"
              aria-label="清除搜索"
              title="清除搜索"
              onClick={clearSearch}
            >
              <X />
            </button>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </form>
        <Folders
          folder={folder}
          label={label}
          labels={page?.labels ?? []}
          searching={!!q}
          filter={filter}
        />
        <div className="mail-list" ref={list} aria-busy={busy}>
          {(q || label) && page && (
            <div className="search-summary" role="status">
              <span>{label ? "标签 · " + label : "搜索结果"}</span>
              <small>
                {rows.length}
                {page.next ? "+" : ""} 个会话
              </small>
              {label && (
                <button
                  title="清除标签筛选"
                  onClick={() => filter(q ? "all" : "inbox", "", q)}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {rows.map((item) => (
            <Row
              key={item.id}
              item={item}
              account={combined ? accounts.get(item.mailbox) : undefined}
              active={item.id === current?.id}
              star={() => star(item)}
              open={() => select({ mailbox: item.mailbox, id: item.id })}
            />
          ))}
          {busy ? (
            <p role="status" className="center">
              加载中…
            </p>
          ) : page && !rows.length && !page.next ? (
            <div className="empty">
              <Inbox />
              {q || label ? "未找到匹配的会话" : "这里还没有邮件"}
              {(folder !== "inbox" || label || q) && (
                <button className="outline" onClick={() => filter("inbox")}>
                  返回收件箱
                </button>
              )}
            </div>
          ) : (
            page?.next && (
              <button className="more" onClick={() => older(page.next!)}>
                加载更多
              </button>
            )
          )}
        </div>
      </section>
      {current ? (
        <ConversationView
          key={current.id}
          api={api}
          target={current}
          autoRead={!!target}
          options={page?.labels ?? []}
          agents={agents}
          refresh={refresh}
          updateList={(flags) => patch(current.id, flags)}
          tick={tick}
          back={target ? leave : () => showPreview(null)}
          step={step}
          position={index}
          length={rows.length}
        />
      ) : (
        <div className="empty mail-placeholder">
          <MailOpen />
          <h2>选择一封邮件</h2>
          <p>查看会话、分派任务或审批回复</p>
          <div className="key-hints">
            <kbd>J</kbd>
            <kbd>K</kbd> 切换会话 <kbd>/</kbd> 搜索
          </div>
        </div>
      )}
    </div>
  );
}
