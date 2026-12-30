import { useCopy, useFeedback } from "./i18n";
import { type ReactNode, useEffect, useState } from "react";
import type { Message, Draft } from "../../packages/core/contracts";
import { Attachments } from "./attachments";
import { ConsoleApi, describe } from "./api";

type Source = { api: ConsoleApi; mailbox: string; id: string };
export function Incoming({
  api,
  mailbox,
  id,
  header = false,
  children,
}: Source & { header?: boolean; children?: ReactNode }) {
  const ui = useCopy();
  const [message, set] = useState<Message>();
  const [error, fail] = useFeedback();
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
                {message.sender} · {ui.stamp(message.received)}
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
            {message.content || ui.emptyBody}
          </div>
          {message.nextOffset !== null && (
            <button className="outline" disabled={busy} onClick={more}>
              {ui.readMore}
            </button>
          )}
          {children}
        </>
      ) : (
        !error && ui.loading
      )}
    </>
  );
}
export function Outgoing({ api, id }: Pick<Source, "api" | "id">) {
  const ui = useCopy();
  const [draft, set] = useState<Draft>();
  const [error, fail] = useFeedback();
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
          ? ui.autoReply + " · " + draft.automation
          : ui.draftBy(draft.name)}{" "}
        · {draft.mailbox} → {draft.to}
      </small>
      <div dir="auto" className="body">
        {draft.text}
      </div>
      {draft.reason && <p>{draft.reason}</p>}
    </>
  ) : (
    ui.loading
  );
}
