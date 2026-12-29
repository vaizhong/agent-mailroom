import { useEffect, useState } from "react";
import type { Message, Draft } from "../../packages/core/contracts";
import { Attachments } from "./attachments";
import { ConsoleApi, describe, stamp } from "./api";

type Source = { api: ConsoleApi; mailbox: string; id: string };
export function Incoming({
  api,
  mailbox,
  id,
  header = false,
}: Source & { header?: boolean }) {
  const [message, set] = useState<Message>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api
      .read({ mailbox, id, format: "text" }, controller.signal)
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, mailbox, id]);
  async function more() {
    if (message?.nextOffset == null) return;
    wait(true);
    fail("");
    try {
      const next = await api.read({
        mailbox,
        id,
        format: "text",
        offset: message.nextOffset,
      });
      set({ ...next, content: message.content + next.content });
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {message ? (
        <>
          {header && (
            <>
              <h2>{message.subject}</h2>
              <p>
                {message.sender} · {stamp(message.received)}
              </p>
            </>
          )}
          {!!message.attachments?.length && (
            <Attachments
              api={api}
              mailbox={mailbox}
              id={id}
              files={message.attachments}
            />
          )}
          <div dir="auto" className="body">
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
    </>
  );
}
export function Outgoing({ api, id }: Pick<Source, "api" | "id">) {
  const [draft, set] = useState<Draft>();
  const [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    api
      .request<Draft>("admin/outbox/" + id, {}, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, id]);
  if (error) return <p role="alert">{error}</p>;
  return draft ? (
    <>
      <small>
        {draft.automation
          ? "自动回复 · " + draft.automation
          : draft.name + " 拟稿"}{" "}
        · {draft.mailbox} → {draft.to}
      </small>
      <div dir="auto" className="body">
        {draft.text}
      </div>
      {draft.reason && <p>{draft.reason}</p>}
    </>
  ) : (
    "加载中…"
  );
}
