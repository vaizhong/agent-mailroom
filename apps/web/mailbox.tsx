import { unified } from "../../packages/core/sources";
import { MailboxPicker } from "./mailbox-picker";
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
  combined,
  active,
  open,
  star,
}: {
  item: Conversation;
  combined: boolean;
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
          {combined && (
            <small className="source-address" title={item.mailbox}>
              {item.mailbox}
            </small>
          )}
          {item.count > 1 && <small>{item.count} 封</small>}
          {item.files && <Paperclip />}
          {!!item.pending && (
            <small className="waiting">待审批 {item.pending}</small>
          )}
          {!incoming && item.state !== "pending" && (
            <small>{labels[item.state as keyof typeof labels]}</small>
          )}
          {!!item.taskCount && (
            <small
              className="has-task"
              title={
                item.ownerName
                  ? "最近更新的在办任务负责人 · " + item.ownerName
                  : undefined
              }
            >
              {item.ownerName
                ? item.ownerName +
                  (item.taskCount > 1 ? " · " + item.taskCount : "")
                : "任务 " + item.taskCount}
            </small>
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
  mailbox,
  agents,
  selectBox,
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
    if (!q && word) previous.current = folder;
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
    (t) => folder !== "unread" || t.unread || t.id === target?.id,
  );
  const index = rows.findIndex((r) => r.id === target?.id);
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
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        document.getElementById("mail-search")?.focus();
      }
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        if (!target && rows[0])
          select({ mailbox: rows[0].mailbox, id: rows[0].id });
        else step(e.key === "j" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [target, visible, page, folder]);
  return (
    <div className={"mail-layout" + (target ? " reading" : "")}>
      <header className="mail-head">
        <MailboxPicker
          combine
          boxes={boxes}
          value={mailbox}
          select={selectBox}
        />
        <button onClick={manage} title="管理邮箱">
          <Settings2 />
          <span>管理邮箱</span>
        </button>
        <form
          className="mail-search"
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
            value={input}
            onChange={(e) => type(e.target.value)}
            maxLength={150}
            id="mail-search"
            aria-label={combined ? "搜索所有邮箱" : "搜索当前邮箱"}
            placeholder={
              combined
                ? "搜索所有邮箱的地址、主题、正文或 Agent"
                : "搜索地址、主题、正文或 Agent"
            }
          />
          {(q || input) && (
            <button
              type="button"
              title="清除搜索"
              onClick={() =>
                filter(label ? "all" : q ? previous.current : folder, label)
              }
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
              <span>
                {[label && "标签 · " + label, q && "搜索 · " + q]
                  .filter(Boolean)
                  .join(" / ")}
              </span>
              <button title="返回收件箱" onClick={() => filter("inbox")}>
                <X />
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {rows.map((item) => (
            <Row
              key={item.id}
              item={item}
              combined={combined}
              active={item.id === target?.id}
              star={() => star(item)}
              open={() => select({ mailbox: item.mailbox, id: item.id })}
            />
          ))}
          {busy ? (
            <p className="center">加载中…</p>
          ) : page && !rows.length && !page.next ? (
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
            step={step}
            position={index}
            length={rows.length}
          />
        ) : (
          <div className="empty mail-placeholder">
            <MailOpen />
            <h2>选择一个会话</h2>
            <p>查看往来邮件、任务和审批记录</p>
            <div className="key-hints">
              <kbd>J</kbd>
              <kbd>K</kbd> 切换会话 <kbd>/</kbd> 搜索
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
