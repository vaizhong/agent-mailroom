import "./mailbox.css";
import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Inbox,
  Star,
  Send,
  Search,
  RefreshCw,
  Settings2,
  MailOpen,
  Mail,
  PenLine,
  ListChecks,
  Tag,
  Paperclip,
  MessagesSquare,
  X,
} from "lucide-react";
import type { Agent, Mailbox } from "../../packages/core/contracts";
import type {
  Folder,
  MailFlags,
  MailTarget,
  ThreadPage,
  Conversation,
} from "../../packages/core/threads";
import { ConsoleApi, describe, stamp } from "./api";
import { ConversationView } from "./conversation";
import { labels } from "./outbox";

const folders = [
  ["inbox", "收件箱", Inbox],
  ["unread", "未读", Mail],
  ["starred", "星标", Star],
  ["sent", "已发送", Send],
  ["pending", "待审批", PenLine],
  ["tasks", "有任务", ListChecks],
  ["archive", "归档", Archive],
  ["all", "全部", MessagesSquare],
] as const;

const mainFolders: Folder[] = ["inbox", "sent", "pending", "unread"];

function Row({
  item,
  active,
  open,
  star,
}: {
  item: Conversation;
  active: boolean;
  open: () => void;
  star: () => void;
}) {
  const incoming = item.state === "received";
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
        <span className="mail-peer">
          <b>{incoming ? item.peer : "发给 " + item.peer}</b>
          <time>{stamp(item.at)}</time>
        </span>
        <strong>{item.subject}</strong>
        <span className="excerpt">{item.preview || "无文本正文"}</span>
        <span className="chips">
          {item.count > 1 && <small>{item.count} 封</small>}
          {item.files && <Paperclip />}
          {!!item.pending && (
            <small className="waiting">待审批 {item.pending}</small>
          )}
          {!incoming && item.state !== "pending" && (
            <small>{labels[item.state as keyof typeof labels]}</small>
          )}
          {!!item.taskCount && (
            <small className="has-task">任务 {item.taskCount}</small>
          )}
          {item.labels.map((name) => (
            <small key={name}>{name}</small>
          ))}
        </span>
      </button>
      <button
        className={"row-star " + (item.starred ? "gold" : "")}
        title={item.starred ? "取消星标" : "添加星标"}
        onClick={star}
      >
        <Star />
      </button>
    </div>
  );
}

export function MailboxView({
  api,
  boxes,
  box,
  agents,
  selectBox,
  target,
  leave,
  select,
  origin,
  manage,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  box: Mailbox;
  agents: Agent[];
  selectBox: (address: string) => void;
  target?: MailTarget;
  leave: () => void;
  select: (target: MailTarget | undefined) => void;
  origin?: string;
  manage: () => void;
}) {
  const mailbox = box.address;
  const [folder, choose] = useState<Folder>(origin ? "all" : "inbox");
  const [label, tag] = useState("");
  const [input, type] = useState("");
  const [q, search] = useState("");
  const [page, set] = useState<ThreadPage>();
  const [error, fail] = useState("");
  const [version, bump] = useState(0);
  const [tick, refreshDetail] = useState(0);
  const [before, older] = useState<string>();
  const [busy, wait] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const selected = useRef(target);
  selected.current = target;
  function refresh() {
    older(undefined);
    bump((v) => v + 1);
  }
  function reload() {
    refresh();
    refreshDetail((n) => n + 1);
  }
  function filter(next: Folder, name = "", word = "") {
    choose(next);
    tag(name);
    type(word);
    search(word);
    select(undefined);
    set(undefined);
    refresh();
    if (list.current) list.current.scrollTop = 0;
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
    let last: string | undefined;
    const controller = new AbortController();
    async function poll() {
      if (document.hidden) return;
      try {
        const { latest } = await api.request<{ latest: string }>(
          "threads/latest",
          { mailbox },
          controller.signal,
        );
        if (last !== undefined && latest !== last && !controller.signal.aborted)
          reload();
        last = latest;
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
  }, [api, mailbox]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        document.querySelector("dialog[open]") ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "Escape" && target) leave();
      if (e.key === "/" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        document.getElementById("mail-search")?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [leave, target]);
  function patch(id: string, flags: MailFlags) {
    set(
      (p) =>
        p && {
          ...p,
          items: p.items
            .map((t) => (t.id === id ? { ...t, ...flags } : t))
            .filter((t) => folder !== "unread" || t.unread),
        },
    );
  }
  async function star(item: Conversation) {
    try {
      const flags = await api.mark(mailbox, item.id, {
        action: item.starred ? "unstar" : "star",
      });
      patch(item.id, flags);
      if (item.id === selected.current?.id) refreshDetail((n) => n + 1);
      if (folder === "starred") refresh();
    } catch (e) {
      fail(describe(e));
    }
  }
  return (
    <div className={"mail-layout" + (target ? " reading" : "")}>
      <header className="mail-head">
        <select
          value={mailbox}
          onChange={(e) => selectBox(e.target.value)}
          aria-label="切换邮箱"
        >
          {boxes.map((b) => (
            <option key={b.address} value={b.address}>
              {b.address}
            </option>
          ))}
        </select>
        <button onClick={manage} title="管理邮箱">
          <Settings2 />
          <span>管理邮箱</span>
        </button>
        <form
          className="mail-search"
          onSubmit={(e) => {
            e.preventDefault();
            filter(input.trim() ? "all" : "inbox", "", input.trim());
          }}
        >
          <button aria-label="搜索邮件">
            <Search />
          </button>
          <input
            type="search"
            value={input}
            onChange={(e) => type(e.target.value)}
            maxLength={150}
            id="mail-search"
            aria-label="搜索当前邮箱"
            placeholder="搜索地址、主题、正文或 Agent"
          />
          {(q || input) && (
            <button
              type="button"
              title="清除搜索"
              onClick={() => filter("inbox")}
            >
              <X />
            </button>
          )}
        </form>
        <button
          className="mail-refresh"
          onClick={reload}
          disabled={busy}
          title="刷新邮件"
        >
          <RefreshCw />
        </button>
      </header>
      <div className="mail-folders" aria-label="邮件文件夹">
        {folders.map(([key, name, Icon]) => (
          <button
            className={mainFolders.includes(key) ? "" : "secondary-folder"}
            key={key}
            aria-pressed={key === folder && !label}
            onClick={() => filter(key)}
          >
            <Icon />
            {name}
          </button>
        ))}
        <label className={"label-filter" + (label ? " filtered" : "")}>
          <Tag />
          <select
            aria-label="按标签筛选"
            value={label}
            onChange={(e) => filter("all", e.target.value)}
          >
            <option value="">标签</option>
            {Array.from(
              new Set([...(page?.labels ?? []), ...(label ? [label] : [])]),
            ).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <select
          className="more-folders"
          aria-label="更多文件夹与标签"
          value={
            label
              ? "label:" + label
              : mainFolders.includes(folder)
                ? ""
                : folder
          }
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith("label:")) filter("all", value.slice(6));
            else if (value) filter(value as Folder);
          }}
        >
          <option value="" disabled>
            更多
          </option>
          {folders
            .filter(([key]) => !mainFolders.includes(key))
            .map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
          {!!page?.labels.length && (
            <optgroup label="标签">
              {page.labels.map((t) => (
                <option value={"label:" + t} key={t}>
                  {t}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="mail-panes">
        <div className="mail-list" ref={list}>
          {(q || label) && (
            <div className="search-summary">
              <span>{label ? "标签 · " + label : "搜索 · " + q}</span>
              <button title="返回收件箱" onClick={() => filter("inbox")}>
                <X />
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {page?.items.map((item) => (
            <Row
              key={item.id}
              item={item}
              active={item.id === target?.id}
              star={() => star(item)}
              open={() => select({ mailbox, id: item.id })}
            />
          ))}
          {busy ? (
            <p className="center">加载中…</p>
          ) : page && !page.items.length ? (
            <div className="empty">
              <Inbox />
              {q || label ? "未找到匹配的会话" : "这里还没有邮件"}
            </div>
          ) : (
            page?.next && (
              <button className="more" onClick={() => older(page.next!)}>
                加载更多
              </button>
            )
          )}
        </div>
        {target ? (
          <ConversationView
            key={target.id}
            api={api}
            target={target}
            options={page?.labels ?? []}
            agents={agents}
            refresh={refresh}
            updateList={(flags) => patch(target.id, flags)}
            tick={tick}
            back={leave}
            origin={origin}
          />
        ) : (
          <div className="empty mail-placeholder">
            <MailOpen />
            <h2>选择一个会话</h2>
            <p>查看往来邮件、任务和审批记录</p>
          </div>
        )}
      </div>
    </div>
  );
}
