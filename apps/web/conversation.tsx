import { useEffect, useState, useRef } from "react";
import { Send, X } from "lucide-react";
import { Toolbar } from "./mail/toolbar";
import { ConsoleApi, describe } from "./api";
import type { Agent } from "../../packages/core/contracts";
import type {
  MailAction,
  MailEntry,
  MailFlags,
  MailTarget,
  ThreadDetail,
} from "../../packages/core/threads";
import { Modal } from "./forms";
import { TaskDialog } from "./tasks";
import { labels, Review } from "./outbox";
import { Letter } from "./mail/letter";
import "./mail/conversation.css";

function TagEditor({
  active,
  options,
  change,
  busy,
  close,
  error,
}: {
  active: string[];
  options: string[];
  change: (action: MailAction) => void;
  busy: boolean;
  close: () => void;
  error: string;
}) {
  const [value, set] = useState("");
  return (
    <Modal title="会话标签" busy={busy} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) {
            change({ action: "label", label: value.trim() });
            set("");
          }
        }}
      >
        <div className="tag-form">
          <input
            placeholder="输入新标签"
            aria-label="标签名称"
            autoFocus
            maxLength={32}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <button className="primary" disabled={busy || !value.trim()}>
            添加
          </button>
        </div>
        <div className="tag-list">
          {Array.from(new Set([...active, ...options])).map((name) => (
            <button
              type="button"
              key={name}
              disabled={busy}
              aria-pressed={active.includes(name)}
              onClick={() =>
                change({
                  action: active.includes(name) ? "unlabel" : "label",
                  label: name,
                })
              }
            >
              {name}
              {active.includes(name) && <X />}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <button
          type="button"
          className="outline"
          onClick={close}
          disabled={busy}
        >
          完成
        </button>
      </form>
    </Modal>
  );
}

export function ConversationView({
  api,
  agents,
  target,
  options,
  back,
  origin,
  autoRead = true,
  refresh,
  updateList,
  tick,
  step,
  position = -1,
  length = 0,
}: {
  api: ConsoleApi;
  agents: Agent[];
  target: MailTarget;
  options: string[];
  back: () => void;
  origin?: string;
  autoRead?: boolean;
  refresh: () => void;
  updateList: (flags: MailFlags) => void;
  tick: number;
  step?: (direction: number) => void;
  position?: number;
  length?: number;
}) {
  const { id, mailbox } = target;
  const [data, set] = useState<ThreadDetail>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [modal, open] = useState<
    "labels" | { type: "task" | "draft"; id: string; assign?: boolean }
  >();
  const [version, bump] = useState(0);
  const opened = useRef(false);
  const [notice, notify] = useState("");
  const url = "threads/" + id;
  useEffect(() => {
    const c = new AbortController();
    wait(false);
    api
      .request<ThreadDetail>(url, { mailbox }, c.signal)
      .then(async (page) => {
        if (c.signal.aborted) return;
        set(page);
        const first = autoRead && !opened.current;
        if (autoRead) opened.current = true;
        if (page.unread && first) {
          wait(true);
          try {
            const flags = await api.mark(mailbox, id, {
              action: "read",
              through: page.through,
            });
            if (!c.signal.aborted) {
              set((prev) => prev && { ...prev, ...flags });
              updateList(flags);
            }
          } finally {
            if (!c.signal.aborted) wait(false);
          }
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, url, mailbox, id, version, tick, autoRead]);
  function sync() {
    open(undefined);
    bump((n) => n + 1);
    refresh();
  }
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  async function change(action: MailAction) {
    if (!data || busy) return;
    wait(true);
    fail("");
    try {
      const flags = await api.mark(mailbox, id, {
        ...action,
        through: data.through,
      });
      set({ ...data, ...flags });
      updateList(flags);
      if (["archive", "restore", "unread"].includes(action.action)) {
        back();
        refresh();
      } else if (["label", "unlabel", "star", "unstar"].includes(action.action))
        refresh();
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  async function task(item: MailEntry, assign = false) {
    if (!item.task) {
      wait(true);
      fail("");
      try {
        await api.taskAction(mailbox, item.id, {
          action: "create",
          category: "未分类",
        });
        set(
          (prev) =>
            prev && {
              ...prev,
              items: prev.items.map((m) =>
                m.id === item.id ? { ...m, task: true } : m,
              ),
            },
        );
        refresh();
      } catch (e) {
        if ((e as { status?: number }).status === 409) {
          fail("请先处理待审回复，或刷新查看已有任务。");
          bump((n) => n + 1);
        } else fail(describe(e));
        return;
      } finally {
        wait(false);
      }
    }
    open({ type: "task", id: item.id, assign });
  }
  async function older() {
    if (!data?.next) return;
    wait(true);
    try {
      const prev = await api.request<ThreadDetail>(url, {
        mailbox,
        before: data.next,
      });
      set({
        ...data,
        next: prev.next,
        items: [...data.items, ...prev.items.filter((item) => item.id !== id)],
      });
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  const pending = data?.items.find((item) => item.state === "pending");
  const current = data?.items.find((i) => i.id === id) ?? data?.items[0];
  return (
    <section className="conversation" aria-label="会话详情">
      <Toolbar
        origin={origin}
        back={back}
        step={step}
        position={position}
        length={length}
        data={data}
        busy={busy}
        change={change}
        editTags={() => open("labels")}
      />
      <div className="thread-scroll">
        {error && <p role="alert">{error}</p>}
        {notice && (
          <p role="status" className="thread-notice">
            {notice}
          </p>
        )}
        {data && current ? (
          <div className="timeline">
            <h2 dir="auto">{current.subject}</h2>
            {(pending || data.labels.length > 0) && (
              <div className="thread-shortcuts">
                {pending && (
                  <button
                    className="primary"
                    onClick={() => open({ type: "draft", id: pending.id })}
                  >
                    <Send />
                    审阅草稿
                  </button>
                )}
                {data.labels.length > 0 && (
                  <div className="tag-list">
                    {data.labels.map((t) => (
                      <button key={t} onClick={() => open("labels")}>
                        {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {data.items.map((item) => (
              <Letter
                key={item.id}
                api={api}
                mailbox={mailbox}
                item={item}
                busy={busy}
                initial={item.id === current.id}
                shortcut={item.id === pending?.id}
                agents={agents}
                version={version + tick}
                task={(assign) => task(item, assign)}
                review={() => open({ type: "draft", id: item.id })}
              />
            ))}
            {data.next && (
              <button className="more" disabled={busy} onClick={older}>
                查看更早的邮件
              </button>
            )}
          </div>
        ) : (
          !error && <p className="center">正在打开会话…</p>
        )}
      </div>
      {modal === "labels" && data ? (
        <TagEditor
          active={data.labels}
          options={options}
          change={change}
          busy={busy}
          close={() => open(undefined)}
          error={error}
        />
      ) : typeof modal === "object" && modal.type === "task" ? (
        <TaskDialog
          api={api}
          agents={agents}
          task={{ mailbox, id: modal.id }}
          assignOnly={modal.assign}
          close={() => open(undefined)}
          changed={() => {
            notify("任务与审批状态已更新");
            sync();
          }}
        />
      ) : typeof modal === "object" && modal.type === "draft" ? (
        <Review
          api={api}
          id={modal.id}
          finish={(result) => {
            if (result) {
              notify(labels[result.state]);
              sync();
            } else open(undefined);
          }}
        />
      ) : null}
    </section>
  );
}
