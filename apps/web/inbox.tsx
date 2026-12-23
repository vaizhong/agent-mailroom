import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Inbox,
  RefreshCw,
  Search,
} from "lucide-react";
import type { Mailbox, Page, Message } from "../../packages/core/contracts";
import { Attachments } from "./attachments";
import { ConsoleApi, describe, stamp } from "./api";

export function Reader({
  queue = true,
  api,
  mailbox,
  id,
  back,
}: {
  api: ConsoleApi;
  queue?: boolean;
  mailbox: string;
  id: string;
  back: () => void;
}) {
  const [queued, markQueued] = useState(false);
  const [message, setMessage] = useState<Message>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api
      .read({ mailbox, id, format: "text" }, controller.signal)
      .then(setMessage)
      .catch((e) => {
        if (!controller.signal.aborted) setError(describe(e));
      });
    return () => controller.abort();
  }, [api, mailbox, id]);
  async function more() {
    if (message?.nextOffset == null) return;
    setBusy(true);
    try {
      const next = await api.read({
        mailbox,
        id,
        offset: message.nextOffset,
        format: "text",
      });
      setMessage({ ...next, content: message.content + next.content });
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="reader">
      <button onClick={back}>
        <ArrowLeft />
        返回列表
      </button>
      {error && <p role="alert">{error}</p>}
      {message ? (
        <>
          {queue && (
            <button
              className="outline enqueue"
              disabled={busy || queued}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await api.taskAction(mailbox, id, {
                    action: "create",
                    category: "未分类",
                  });
                  markQueued(true);
                } catch (e) {
                  setError(
                    (e as { status?: number }).status === 409
                      ? "邮件已在任务中心或仍有回复待审批"
                      : describe(e),
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {queued ? "已加入任务中心" : "加入任务中心"}
            </button>
          )}
          <h2>{message.subject}</h2>
          <p>
            {message.sender} · {stamp(message.received)}
          </p>
          {!!message.attachments?.length && (
            <Attachments
              api={api}
              id={id}
              mailbox={mailbox}
              files={message.attachments}
            />
          )}
          <div className="body">
            {message.content || "没有可显示的文本正文"}
          </div>
          {message.nextOffset !== null && (
            <button className="outline" disabled={busy} onClick={more}>
              继续阅读
            </button>
          )}
        </>
      ) : (
        !error && "加载中…"
      )}
    </article>
  );
}

export function InboxView({
  api,
  box,
  back,
}: {
  api: ConsoleApi;
  box: Mailbox;
  back: () => void;
}) {
  const [page, setPage] = useState<Page>();
  const [id, select] = useState("");
  const [q, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [version, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setError("");
    api
      .list({ mailbox: box.address, q }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setPage(data);
          select("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(describe(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [api, box.address, q, version]);
  async function more() {
    if (!page?.next) return;
    setPending(true);
    try {
      const next = await api.list({
        mailbox: box.address,
        q,
        before: page.next,
      });
      setPage({ ...next, items: [...page.items, ...next.items] });
    } catch (e) {
      setError(describe(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <header className="mail-title">
        <button onClick={back}>
          <ArrowLeft />
          全部邮箱
        </button>
        <h2>{box.address}</h2>
      </header>
      <div className={"panel split " + (id ? "chosen" : "")}>
        <div className="messages">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(String(new FormData(e.currentTarget).get("q")));
              refresh((n) => n + 1);
            }}
          >
            <input
              name="q"
              type="search"
              placeholder="搜索邮件"
              aria-label="搜索邮件"
              maxLength={150}
            />
            <button disabled={pending} aria-label="搜索">
              <Search />
            </button>
            <button
              type="button"
              disabled={pending}
              aria-label="刷新"
              onClick={() => refresh((n) => n + 1)}
            >
              <RefreshCw />
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
          {page?.items.map((m) => (
            <button
              className={"message " + (id === m.id ? "selected" : "")}
              key={m.id}
              onClick={() => select(m.id)}
            >
              <span>
                <b>{m.sender}</b>
                <time>{stamp(m.received)}</time>
              </span>
              <span>
                {m.subject}
                <ChevronRight />
              </span>
            </button>
          ))}
          {pending ? (
            <p className="center">正在加载…</p>
          ) : page && !page.items.length ? (
            <p className="center">暂无邮件</p>
          ) : (
            page?.next && (
              <button className="more" onClick={more}>
                加载更多
              </button>
            )
          )}
        </div>
        {id ? (
          <Reader
            key={id}
            api={api}
            mailbox={box.address}
            id={id}
            back={() => select("")}
          />
        ) : (
          <div className="empty">
            <Inbox />
            选择邮件阅读
          </div>
        )}
      </div>
    </>
  );
}
