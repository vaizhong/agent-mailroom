import { useState, useEffect } from "react";
import { PencilLine, Send, Undo2 } from "lucide-react";
import type { Draft } from "../../packages/core/contracts";
import type { MailTarget } from "../../packages/core/threads";
import { useCopy, useFeedback } from "./i18n";
import { ConsoleApi, describe } from "./api";
import { Modal } from "./forms";
import { Changes, Context, Versions } from "./review-context";
import { labels } from "./draft-state";
import "./review.css";

type Decision = "approve" | "retry" | "reject" | "revise";

function Details({ draft }: { draft: Draft }) {
  const ui = useCopy();
  return (
    <>
      <h3 dir="auto">{draft.subject}</h3>
      <dl>
        <dt>{draft.automation ? ui.autoReply : ui.submittedBy}</dt>
        <dd>
          <bdi>{draft.name}</bdi> · {ui.stamp(draft.created)}
        </dd>
        <dt>{ui.sender}</dt>
        <dd>
          <bdi>{draft.mailbox}</bdi>
        </dd>
        <dt>{ui.recipient}</dt>
        <dd>
          <strong>
            <bdi>{draft.to}</bdi>
          </strong>
        </dd>
        {draft.parent && (
          <>
            <dt>{ui.originalSender}</dt>
            <dd>
              <bdi>{draft.originalSender}</bdi>
            </dd>
          </>
        )}
        {draft.approvedRevision && (
          <>
            <dt>{ui.reviewedVersion}</dt>
            <dd>
              <code>{draft.approvedRevision.slice(0, 8)}</code>
            </dd>
          </>
        )}
      </dl>
      {draft.confirmRecipient && <p className="notice">{ui.lockedReply}</p>}
      {draft.reason && (
        <p>
          {draft.state === "rejected" ? ui.returnReason : ui.providerResponse} ·{" "}
          {draft.reason}
        </p>
      )}
      {draft.providerId && <p>Resend ID · {draft.providerId}</p>}
      {draft.state === "sent" && (
        <p className="delivery-note">{ui.acceptedNote}</p>
      )}
      {draft.state === "unknown" && (
        <p className="notice">{ui.checkDelivery}</p>
      )}
      {["failed", "unknown"].includes(draft.state) && !draft.retryable && (
        <p>{draft.automation ? ui.noAutoRetry : ui.retryDisabled}</p>
      )}
    </>
  );
}

interface ReviewProps {
  id: string;
  api: ConsoleApi;
  finish: (result?: Draft) => void;
  jump?: (target: MailTarget) => void;
}

export function Review({ jump, id, api, finish }: ReviewProps) {
  const ui = useCopy();
  const [draft, set] = useState<Draft>();
  const [decision, choose] = useState<Decision>();
  const [text, edit] = useState("");
  const [reason, write] = useState("");
  const [confirmed, verify] = useState(false);
  const [busy, wait] = useState(false);
  const [saved, record] = useState(false);
  const [error, fail] = useFeedback();
  const [notice, notify] = useFeedback();
  const path = "outbox/" + id;
  useEffect(() => {
    const controller = new AbortController();
    api
      .request<Draft>("admin/" + path, {}, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) set(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, path]);
  const pending = draft?.state === "pending";
  const c = draft?.context,
    blocked = c?.result === "unknown" || c?.result === "sending";
  const demo = draft?.mode === "demo";
  const reject = decision === "reject",
    editing = decision === "revise";
  function select(action?: Decision) {
    choose(action);
    write("");
    verify(false);
    notify("");
    if (action === "revise") edit(draft!.text);
  }
  async function decide() {
    if (!draft || !decision || busy) return;
    wait(true);
    notify("");
    try {
      const data = editing
        ? {
            text,
            reason,
            latest: c?.latest,
            receipt: c?.receipt,
            taskRevision: c?.taskRevision,
            through: c?.through,
          }
        : reject
          ? { reason }
          : {
              mode: draft.mode,
              ...(draft.confirmRecipient && confirmed
                ? { confirmedTo: draft.to }
                : {}),
            };
      const result = await api.change<Draft>(path + "/" + decision, {
        revision: draft.revision,
        ...data,
      });
      if (editing) {
        set(result);
        select();
        record(true);
        notify("versionSaved");
      } else finish(result);
    } catch (e) {
      if ((e as { status?: number }).status !== 409) {
        fail("reviewUnclear");
        return;
      }
      // Re-read before any new decision. A competing save must never erase local edits.
      try {
        const current = await api.request<Draft>("admin/" + path);
        set(current);
        if (!editing) select();
        notify("reviewReloaded");
      } catch {
        fail("reviewChanged");
      }
    } finally {
      wait(false);
    }
  }
  const canAct = pending || draft?.retryable;
  const sendLabel = demo
    ? ui.approveDemo
    : draft?.retryable
      ? ui.resend
      : ui.approveSend;
  return (
    <Modal
      busy={busy}
      title={
        draft
          ? ui[labels[draft.state]] +
            " · " +
            (draft.parent ? ui.reply : ui.newMessage)
          : ui.mailDetails
      }
      close={() => finish(saved ? draft : undefined)}
    >
      {error && <p role="alert">{error}</p>}
      {!draft ? (
        !error && ui.loading
      ) : (
        <div className="review">
          <Details draft={draft} />
          <Context api={api} draft={draft} />
          {notice && (
            <p role="status" className="review-notice">
              {notice}
            </p>
          )}
          {editing ? (
            <>
              <label>
                {ui.editBody}
                <textarea
                  autoFocus
                  value={text}
                  dir="auto"
                  maxLength={30000}
                  rows={6}
                  disabled={busy}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <small>{ui.keptRecipient}</small>
              <details open={!!notice}>
                <summary>{ui.compareEdit}</summary>
                <Changes before={draft.text} after={text} />
              </details>
              <label>
                {ui.editNote}
                {c?.stale ? " *" : ""}
                <textarea
                  value={reason}
                  required={c?.stale}
                  dir="auto"
                  rows={2}
                  maxLength={500}
                  disabled={busy}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <div className="review-actions edit-actions">
                <button disabled={busy} onClick={() => select()}>
                  {ui.discardEdit}
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !!error ||
                    !pending ||
                    blocked ||
                    !text.trim() ||
                    (c?.stale ? !reason.trim() : text === draft.text)
                  }
                  onClick={decide}
                >
                  {busy ? ui.processing : ui.saveVersion}
                </button>
              </div>
            </>
          ) : (
            <section className="outgoing-preview">
              <strong>{pending ? ui.reviewText : ui.bodySent}</strong>
              <div className="draft-text" dir="auto">
                {draft.text}
              </div>
            </section>
          )}
          <Versions draft={draft} />
          {jump && !decision && (
            <button className="outline" onClick={() => jump(draft)}>
              {ui.openThread}
            </button>
          )}
          {!error && canAct && !editing && (
            <>
              {demo && <p className="demo-note">{ui.demoSending}</p>}
              {draft.mode === "disabled" && (
                <p className="notice">{ui.mailReadOnly}</p>
              )}
              {decision ? (
                <>
                  {reject ? (
                    <label>
                      {ui.returnReason}
                      <textarea
                        autoFocus
                        rows={3}
                        value={reason}
                        maxLength={500}
                        onChange={(e) => write(e.target.value)}
                        placeholder={ui.noteToAgent}
                      />
                    </label>
                  ) : (
                    <div
                      className="confirm-to"
                      ref={(el) => el?.scrollIntoView({ block: "nearest" })}
                    >
                      {demo ? ui.confirmDemoTo : ui.confirmSendTo}{" "}
                      <strong>
                        <bdi>{draft.to}</bdi>
                      </strong>
                      {draft.confirmRecipient && (
                        <label className="verify-recipient">
                          <input
                            type="checkbox"
                            checked={confirmed}
                            onChange={(e) => verify(e.target.checked)}
                          />
                          {ui.actualRecipient} · <bdi>{draft.to}</bdi>
                        </label>
                      )}
                    </div>
                  )}
                  <div className="review-actions">
                    <button disabled={busy} onClick={() => select()}>
                      {ui.reviewAgain}
                    </button>
                    <button
                      disabled={
                        busy ||
                        (reject
                          ? !reason.trim()
                          : !!c?.stale ||
                            blocked ||
                            (draft.confirmRecipient && !confirmed))
                      }
                      className={reject ? "primary danger" : "primary"}
                      onClick={decide}
                    >
                      {busy
                        ? ui.processing
                        : reject
                          ? ui.confirmReturn
                          : demo
                            ? ui.confirmDemo
                            : ui.confirmSend}
                    </button>
                  </div>
                </>
              ) : (
                <div className="review-actions first-step">
                  {pending && (
                    <>
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() => select("reject")}
                      >
                        <Undo2 />
                        {ui.returnDraft}
                      </button>
                      <button
                        className={c?.stale ? "primary" : "outline"}
                        disabled={busy || blocked}
                        onClick={() => select("revise")}
                      >
                        <PencilLine />
                        {c?.stale ? ui.reviewNeeded : ui.editBody}
                      </button>
                    </>
                  )}
                  {!c?.stale && (
                    <button
                      className="primary"
                      disabled={busy || blocked || draft.mode === "disabled"}
                      onClick={() =>
                        select(draft.retryable ? "retry" : "approve")
                      }
                    >
                      <Send />
                      {sendLabel}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
