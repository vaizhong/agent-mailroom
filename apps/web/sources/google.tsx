import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ExternalLink, FilePenLine, Search } from "lucide-react";
import type { SourceOverview } from "../../../packages/core/sources";
import type {
  GoogleOperation,
  GoogleResult,
  GoogleSession,
} from "../../../packages/core/google";
import { type ConsoleApi, describe } from "../api";
import { Modal } from "../forms";
import { useCopy, useFeedback, type TextKey } from "../i18n";
import { authorize, ConsentError } from "./authorize";
import "./google.css";

type Thread = Extract<GoogleResult, { type: "thread" }>;
type Prompt = Extract<GoogleResult, { type: "prompt" }>;
const failures: Partial<Record<number, TextKey>> = {
  409: "googleStale",
  410: "googleExpired",
  412: "googleCheckDrafts",
  422: "accountMismatch",
  424: "googleDenied",
  429: "rateLimit",
  503: "keyMissing",
};

function ReplyDraft({
  thread,
  run,
  busy,
  created,
  blocked,
}: {
  thread: Thread;
  run: (op: GoogleOperation) => void;
  busy: boolean;
  created: boolean;
  blocked: boolean;
}) {
  const ui = useCopy();
  const [text, edit] = useState("");
  const [confirmed, check] = useState(false);
  const last = thread.items.at(-1)!,
    to = thread.replyTo;
  if (created)
    return (
      <p className="demo-note" role="status">
        {ui.googleSaved}
      </p>
    );
  if (!to) return <p className="notice">{ui.googleLocked}</p>;
  return (
    <section className="stack">
      <label>
        {ui.editBody}
        <textarea
          dir="auto"
          rows={5}
          value={text}
          maxLength={30000}
          readOnly={blocked}
          disabled={busy}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      {!blocked && (
        <>
          <label className="google-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={confirmed}
              onChange={(e) => check(e.target.checked)}
            />
            <span>
              {ui.actualRecipient} · <bdi>{to}</bdi>
            </span>
          </label>
          <button
            className="primary"
            disabled={busy || !text.trim() || !confirmed}
            onClick={() =>
              run({
                type: "draft",
                threadId: thread.threadId,
                messageId: last.id,
                text,
                confirmedTo: to,
                subject: last.subject,
              })
            }
          >
            <FilePenLine />
            {ui.googleDraft}
          </button>
        </>
      )}
    </section>
  );
}

function Approval({
  prompt,
  answer,
  busy,
}: {
  prompt: Prompt;
  answer: (allow: boolean) => void;
  busy: boolean;
}) {
  const ui = useCopy();
  return (
    <section
      className="google-prompt stack"
      role="group"
      aria-label={ui.googleApproval}
    >
      <strong>{ui.googleApproval}</strong>
      <div dir="auto">
        {prompt.message
          .split("**")
          .map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s))}
      </div>
      <p>{prompt.question}</p>
      <div className="source-entry">
        <button
          className="outline"
          disabled={busy}
          onClick={() => answer(false)}
        >
          {prompt.deny}
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => answer(true)}
        >
          {prompt.allow}
        </button>
      </div>
    </section>
  );
}

export function GooglePanel({
  api,
  overview,
  close,
}: {
  api: ConsoleApi;
  overview: SourceOverview;
  close: () => void;
}) {
  const ui = useCopy();
  const [account, accountName] = useState("");
  const [drafts, allowDrafts] = useState(false);
  const [session, store] = useState<GoogleSession>();
  const [query, write] = useState("");
  const [list, results] = useState<Extract<GoogleResult, { type: "search" }>>();
  const [thread, view] = useState<Thread>();
  const [created, done] = useState(false);
  const [blocked, block] = useState(false);
  const [prompt, ask] = useState<{ dialog: Prompt; op: GoogleOperation }>();
  const [busy, wait] = useState<"oauth" | "request">();
  const [error, fail] = useFeedback();
  const controller = useRef<AbortController>(null);
  const client = overview.googleMcp;
  const ready =
    !!client &&
    overview.enabled &&
    overview.callback === location.origin + "/oauth";
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => {
      store(undefined);
      results(undefined);
      view(undefined);
      ask(undefined);
      write("");
      accountName("");
      fail("googleExpired");
    }, session.expires - Date.now());
    return () => window.clearTimeout(timer);
  }, [session]);
  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!client || busy || !ready) return;
    const abort = new AbortController();
    controller.current = abort;
    const mailbox = account.trim().toLowerCase();
    wait("oauth");
    fail("");
    try {
      const auth = await authorize(
        "gmail",
        client,
        mailbox,
        AbortSignal.any([abort.signal, AbortSignal.timeout(10 * 60 * 1000)]),
        drafts ? "draft" : "read",
      );
      if (abort.signal.aborted) return;
      wait("request");
      store(
        await api.change<GoogleSession>("google/session", {
          mailbox,
          ...auth,
          drafts,
        }),
      );
    } catch (e) {
      if (abort.signal.aborted) return;
      fail(
        e instanceof ConsentError
          ? e.key
          : (failures[(e as { status: number }).status] ?? describe(e)),
      );
    } finally {
      controller.current = null;
      wait(undefined);
    }
  }
  async function call(op: GoogleOperation, allow?: boolean) {
    if (!session || busy) return;
    wait("request");
    fail("");
    try {
      const res = await api.change<GoogleResult>("google/call", {
        session: session.session,
        mailbox: session.mailbox,
        operation: op,
        ...(prompt ? { answer: { ticket: prompt.dialog.ticket, allow } } : {}),
      });
      if (Date.now() >= session.expires) return;
      ask(undefined);
      if (res.type === "prompt") ask({ dialog: res, op });
      if (res.type === "denied") fail("googleDenied");
      if (res.type === "search") {
        results(res);
        view(undefined);
      }
      if (res.type === "thread") {
        view(res);
        done(false);
        block(false);
      }
      if (res.type === "draft") done(true);
    } catch (e) {
      const status = (e as { status: number }).status;
      ask(undefined);
      if (status === 410) {
        store(undefined);
        results(undefined);
        view(undefined);
        write("");
        accountName("");
      }
      if (
        op.type === "draft" &&
        (status === 409 || status === 412 || !status || status >= 500)
      )
        block(true);
      fail(
        failures[status] ??
          (op.type === "draft" ? "googleOutcome" : describe(e)),
      );
    } finally {
      wait(undefined);
    }
  }
  const locked = !!busy || !!prompt;
  return (
    <Modal title={ui.googlePilot} busy={busy === "request"} close={close}>
      <div className="google-panel stack">
        {!session ? (
          <>
            <p>{ui.googlePurpose}</p>
            {!ready && (
              <div className="notice stack">
                <p>
                  {overview.demo
                    ? ui.demoSource
                    : !overview.enabled
                      ? ui.setupKey
                      : overview.callback !== location.origin + "/oauth"
                        ? ui.callbackMismatch
                        : ui.googleSetup}
                </p>
                {!client && (
                  <code>GOOGLE_MCP_CLIENT_ID · GOOGLE_MCP_CLIENT_SECRET</code>
                )}
                <a
                  href="https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {ui.googleDocs} <ExternalLink />
                </a>
              </div>
            )}
            <form className="stack" onSubmit={connect}>
              <label>
                {ui.emailAddress}
                <input
                  type="email"
                  autoComplete="off"
                  placeholder="name@gmail.com"
                  value={account}
                  onChange={(e) => accountName(e.target.value)}
                  disabled={!ready || locked}
                  required
                />
              </label>
              <label className="google-check">
                <input
                  type="checkbox"
                  checked={drafts}
                  onChange={(e) => allowDrafts(e.target.checked)}
                  disabled={!ready || locked}
                />
                {ui.googleDraftOpt}
              </label>
              {drafts && <p className="notice">{ui.googleDraftAccess}</p>}
              {busy === "oauth" ? (
                <>
                  <p role="status">{ui.googleWaiting}</p>
                  <button
                    type="button"
                    className="outline"
                    onClick={() => controller.current?.abort()}
                  >
                    {ui.googleCancelWait}
                  </button>
                </>
              ) : (
                <button className="primary" disabled={!ready || locked}>
                  {ui.googleStart}
                </button>
              )}
            </form>
          </>
        ) : (
          <>
            <div className="google-account">
              <bdi>{session.mailbox}</bdi>
              <button onClick={close} disabled={!!busy}>
                {ui.googleEnd}
              </button>
            </div>
            <div hidden={!!prompt}>
              {thread ? (
                <section className="stack">
                  <button
                    disabled={locked}
                    onClick={() => {
                      view(undefined);
                      fail("");
                    }}
                  >
                    <ArrowLeft />
                    {ui.googleResults}
                  </button>
                  {thread.items.map((m) => (
                    <article key={m.id}>
                      <small>
                        <bdi>{m.sender}</bdi>
                      </small>
                      <h4 dir="auto">{m.subject}</h4>
                      {m.conflict && (
                        <p className="notice">{ui.bodyConflict}</p>
                      )}
                      <div dir="auto">{m.text}</div>
                    </article>
                  ))}
                  {session.drafts && (
                    <ReplyDraft
                      key={thread.threadId}
                      thread={thread}
                      run={call}
                      busy={locked}
                      created={created}
                      blocked={blocked}
                    />
                  )}
                </section>
              ) : (
                <div className="stack">
                  <form
                    className="google-search"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (query.trim() && !locked)
                        void call({ type: "search", query: query.trim() });
                    }}
                  >
                    <input
                      type="search"
                      aria-label={ui.googleFind}
                      placeholder={ui.googleSearchHint}
                      value={query}
                      onChange={(e) => write(e.target.value)}
                      maxLength={250}
                      disabled={locked}
                      required
                    />
                    <button
                      className="primary"
                      aria-label={ui.googleFind}
                      disabled={locked || !query.trim()}
                    >
                      <Search />
                    </button>
                  </form>
                  {list?.items.length === 0 && <p>{ui.googleEmpty}</p>}
                  {list?.items.map((row) => (
                    <button
                      className="google-match"
                      key={row.threadId}
                      disabled={locked}
                      onClick={() =>
                        call({ type: "thread", threadId: row.threadId })
                      }
                    >
                      <small>
                        <bdi>{row.sender}</bdi>
                      </small>
                      <b dir="auto">{row.subject}</b>
                      <span dir="auto">{row.snippet}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {prompt && (
              <Approval
                prompt={prompt.dialog}
                busy={!!busy}
                answer={(allow) => call(prompt.op, allow)}
              />
            )}
          </>
        )}
        {busy === "request" && <p role="status">{ui.processing}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
