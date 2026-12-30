import { providerName } from "../i18n/domain";
import { useCopy, useFeedback } from "../i18n";
import "./style.css";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  Copy,
  Inbox,
  Link2,
  SlidersHorizontal,
} from "lucide-react";
import type { Agent, Mailbox } from "../../../packages/core/contracts";
import {
  unified,
  type MailSource,
  type Provider,
  type SourceOverview,
} from "../../../packages/core/sources";
import { type ConsoleApi, describe } from "../api";
import { matchingBoxes } from "../mailbox-picker";
import { Inbound } from "../inbound";
import { Modal, NewItem } from "../forms";
import { ConnectMailbox } from "./connect";
import { Diagnostics } from "./diagnostics";
import { GooglePanel } from "./google";
import {
  OwnerPicker,
  SourceControls,
  SourceStatus,
  type SyncAction,
} from "./controls";

type Notice = { mailbox: string } & (
  | { action: "owner"; name: string | undefined }
  | {
      action:
        | "disconnect"
        | "googleRemoved"
        | "reconnectedPaused"
        | "reconnected"
        | "connected"
        | "connectedDeferred";
    }
);
function NoticeText({ notice }: { notice: Notice }) {
  const ui = useCopy();
  const { mailbox } = notice;
  if (notice.action === "owner")
    return notice.name
      ? ui.assignedNewMail(mailbox, notice.name)
      : ui.assignmentRemoved(mailbox);
  if (notice.action === "disconnect") return ui.disconnected(mailbox);
  return mailbox + " · " + ui[notice.action];
}
type Dialog =
  | { kind: "google" }
  | { kind: "connect"; source?: MailSource; provider?: Provider }
  | { kind: "diagnostics"; mailbox?: string; provider?: Provider }
  | {
      kind: "disconnect" | "settings" | "grant" | "remove-google";
      mailbox: string;
    };
type Props = {
  api: ConsoleApi;
  boxes: Mailbox[];
  agents: Agent[];
  tick: number;
  reload: () => void;
  connected: () => void;
  open: (address: string) => void;
};
export function MailboxManager({
  api,
  boxes,
  agents,
  tick,
  reload,
  connected,
  open,
}: Props) {
  const ui = useCopy();
  const [overview, set] = useState<SourceOverview>();
  const [query, search] = useState("");
  const [copied, copy] = useState("");
  const [dialog, show] = useState<Dialog>();
  const [error, fail] = useFeedback();
  const [notice, say] = useState<Notice>();
  const [busy, wait] = useState(false);
  const close = () => show(undefined);
  const rows = matchingBoxes(boxes, query);
  useEffect(() => {
    const c = new AbortController();
    let timer: number;
    api
      .sources(c.signal)
      .then((data) => {
        if (c.signal.aborted) return;
        set(data);
        if (data.sources.some((s) => s.syncing))
          timer = window.setTimeout(reload, 2200);
        else if (data.sources.some((s) => !s.paused || s.retryAfter)) {
          const delay = Math.min(
            30000,
            ...data.sources
              .filter((s) => s.retryAfter)
              .map((s) => Math.max(s.retryAfter! - Date.now(), 1000)),
          );
          timer = window.setTimeout(reload, delay);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => {
      c.abort();
      window.clearTimeout(timer);
    };
  }, [api, tick, reload]);

  async function change(
    command: SyncAction | "owner" | "disconnect" | "remove-google",
    mailbox: string,
    agent?: string,
  ) {
    fail("");
    say(undefined);
    wait(true);
    try {
      await api.change("sources/" + command, {
        mailbox,
        ...(command === "remove-google"
          ? {
              confirm: mailbox,
              legacy:
                boxes.find((b) => b.address === mailbox)?.legacyGoogle ?? 0,
            }
          : {}),
        ...(command === "owner" ? { agent: agent || null } : {}),
      });
      if (command === "owner")
        say({
          mailbox,
          action: "owner",
          name: agents.find((a) => a.id === agent)?.name,
        });
      if (command === "disconnect") say({ mailbox, action: "disconnect" });
      if (command === "remove-google")
        say({ mailbox, action: "googleRemoved" });
      reload();
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "retryRefresh"
          : (e as { status?: number }).status === 429
            ? "retryLater"
            : describe(e),
      );
    } finally {
      wait(false);
      close();
    }
  }
  const sources = new Map(overview?.sources.map((s) => [s.mailbox, s]));
  const legacy =
    dialog?.kind === "remove-google"
      ? boxes.find((b) => b.address === dialog.mailbox)?.legacyGoogle
      : 0;
  const inspecting =
    dialog?.kind === "diagnostics" && dialog.mailbox
      ? sources.get(dialog.mailbox)
      : undefined;
  return (
    <div className="source-manager">
      <div className="source-intro">
        <div>
          <h3>{ui.unified}</h3>
          <p>{ui.sourceIntro}</p>
        </div>
        <div className="source-entry">
          <button disabled={!overview} onClick={() => show({ kind: "google" })}>
            {ui.googlePilot}
          </button>
          <button
            onClick={() => show({ kind: "diagnostics" })}
            disabled={!overview}
          >
            <Activity /> {ui.diagnostics}
          </button>
          <button
            className="primary"
            onClick={() => show({ kind: "connect" })}
            disabled={!overview}
          >
            <Link2 />
            {ui.connectMailbox}
          </button>
        </div>
      </div>
      {notice && (
        <p role="status">
          <NoticeText notice={notice} />
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {boxes.length > 0 && (
        <div className="panel">
          <div className="manage-query">
            <input
              type="search"
              aria-label={ui.searchMailboxes}
              placeholder={ui.searchBoxes}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <small>{ui.mailboxCount(rows.length)}</small>
          </div>
          {boxes.length > 1 && (
            <button className="unified-link" onClick={() => open(unified)}>
              <Inbox /> {ui.viewUnified} <ArrowUpRight />
            </button>
          )}
          {!rows.length && <p className="center">{ui.noMailboxMatch}</p>}
          {rows.map((box) => {
            const mailbox = box.address,
              source = sources.get(mailbox);
            return (
              <section
                className="source-row"
                key={mailbox}
                aria-label={mailbox}
              >
                <div className="source-main">
                  <button
                    className="identity"
                    onClick={() => open(mailbox)}
                    title={ui.viewMail}
                  >
                    <span className="glyph">
                      <Inbox />
                    </span>
                    <span>
                      <b>{box.label}</b>
                      <small>{mailbox}</small>
                    </span>
                  </button>
                  <small>
                    {source
                      ? providerName(source.provider, ui)
                      : ui.localMailbox}{" "}
                    · {ui.messageCount(box.count)}
                  </small>
                  <button
                    title={ui.copyAddress}
                    onClick={() =>
                      navigator.clipboard
                        .writeText(mailbox)
                        .then(() => copy(mailbox))
                        .catch(() => fail("copyAddressFailed"))
                    }
                  >
                    {copied === mailbox ? <Check /> : <Copy />}
                  </button>
                  <button
                    title={ui.inboundSettings}
                    aria-label={ui.inboundSettings + " " + mailbox}
                    onClick={() => show({ kind: "settings", mailbox })}
                  >
                    <SlidersHorizontal />
                  </button>
                  <button title={ui.viewMail} onClick={() => open(mailbox)}>
                    <ArrowUpRight />
                  </button>
                </div>
                {overview && (
                  <div className="source-detail">
                    {box.agentRestricted ? (
                      <small>{ui.googleHuman}</small>
                    ) : (
                      <OwnerPicker
                        agents={agents}
                        mailbox={mailbox}
                        owner={overview.owners[mailbox] ?? ""}
                        busy={busy}
                        select={(id) => change("owner", mailbox, id)}
                        grant={() => show({ kind: "grant", mailbox })}
                      />
                    )}
                    {box.agentRestricted && source?.provider !== "gmail" && (
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() => show({ kind: "remove-google", mailbox })}
                      >
                        {ui.googleHistory}
                      </button>
                    )}
                    {!source && (
                      <small>
                        {box.latest
                          ? ui.lastMail(ui.stamp(box.latest))
                          : ui.noIncoming}
                      </small>
                    )}
                    {source && (
                      <SourceControls
                        source={source}
                        enabled={overview.enabled}
                        busy={busy}
                        onAction={(action) => change(action, mailbox)}
                        diagnose={() => show({ kind: "diagnostics", mailbox })}
                        reconnect={() => show({ kind: "connect", source })}
                        disconnect={() =>
                          show({
                            kind:
                              source.provider === "gmail"
                                ? "remove-google"
                                : "disconnect",
                            mailbox,
                          })
                        }
                      />
                    )}
                  </div>
                )}
                {source && <SourceStatus source={source} />}
                {source?.googleInternal && <small>{ui.googleInternal}</small>}
              </section>
            );
          })}
        </div>
      )}
      {boxes.length > 0 && (
        <p className="assignment-help">{ui.assignmentHelp}</p>
      )}
      {dialog?.kind === "google" && overview && (
        <GooglePanel api={api} overview={overview} close={close} />
      )}
      {dialog?.kind === "grant" && (
        <NewItem
          kind="taskAgent"
          boxes={boxes.filter((b) => b.address === dialog.mailbox)}
          api={api}
          done={reload}
          close={close}
        />
      )}
      {dialog?.kind === "settings" && (
        <Inbound api={api} mailbox={dialog.mailbox} close={close} />
      )}
      {dialog?.kind === "diagnostics" && overview && (
        <Diagnostics
          api={api}
          initial={dialog.provider}
          source={inspecting}
          assigned={!!inspecting && !!overview.owners[inspecting.mailbox]}
          close={close}
          refresh={reload}
          connect={(provider) =>
            show({ kind: "connect", provider, source: inspecting })
          }
        />
      )}
      {dialog?.kind === "connect" && overview && (
        <ConnectMailbox
          api={api}
          boxes={boxes}
          agents={agents}
          overview={overview}
          reconnect={dialog.source}
          initial={dialog.provider}
          diagnose={(provider) =>
            show({
              kind: "diagnostics",
              provider,
              mailbox: dialog.source?.mailbox,
            })
          }
          close={close}
          done={(mailbox, defer) => {
            close();
            search("");
            fail("");
            say({
              mailbox,
              action: dialog.source
                ? defer
                  ? "reconnectedPaused"
                  : "reconnected"
                : defer
                  ? "connectedDeferred"
                  : "connected",
            });
            connected();
          }}
        />
      )}
      {dialog?.kind === "disconnect" && (
        <Modal title={ui.disconnectMailbox} close={close} busy={busy}>
          <div className="stack">
            <p>{ui.disconnectWarning(dialog.mailbox)}</p>
            <button
              className="primary danger"
              onClick={() => change("disconnect", dialog.mailbox)}
              disabled={busy}
            >
              {ui.confirmDisconnect}
            </button>
          </div>
        </Modal>
      )}
      {dialog?.kind === "remove-google" && (
        <Modal title={ui.googleHistory} close={close} busy={busy}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void change("remove-google", dialog.mailbox);
            }}
          >
            <bdi>{dialog.mailbox}</bdi>
            <p>{ui.googlePurge}</p>
            <p>{ui.googleRemoveAccess}</p>
            {!!legacy && (
              <label className="confirm-source">
                <input type="checkbox" required />
                <span>
                  {ui.googleLegacy} <strong>{legacy}</strong>
                </span>
              </label>
            )}
            <button className="primary danger" disabled={busy}>
              {ui.confirmDisconnect}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
