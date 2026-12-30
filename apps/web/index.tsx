import { useCopy, useFeedback, LanguageProvider } from "./i18n";
import "./style.css";
import { SignIn, lastBox } from "./login";
import { pages, WorkspaceNav, type Page } from "./workspace-nav";
import { MailboxManager } from "./sources/manager";
import { unified } from "../../packages/core/sources";
import { ConversationView } from "./conversation";
import "./navigation.css";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, Bot, KeyRound, Plus, RefreshCw } from "lucide-react";
import { ConsoleApi, describe } from "./api";
import { Connect, Modal, NewItem } from "./forms";
import { TaskCenter } from "./tasks";
import { AutomationCenter } from "./automation/center";
import { Outbox } from "./outbox";
import { MailboxView } from "./mailbox";
import type { MailTarget } from "../../packages/core/threads";
import type { Agent, Mailbox, Entry } from "../../packages/core/contracts";

function Agents({
  agents,
  revoke,
}: {
  agents: Agent[];
  revoke: (a: Agent) => void;
}) {
  const ui = useCopy();
  return (
    <div className="panel">
      {agents.map((a) => {
        const inactive = a.revoked
          ? ui.revoked
          : a.expires <= Date.now()
            ? ui.expired
            : "";
        return (
          <div key={a.id} className="record agent">
            <span className="identity">
              <span className="glyph">
                <Bot />
              </span>
              <span>
                <b>{a.name}</b>
                <small>
                  {a.mailboxes.join(" · ")}
                  {a.tasks && " · " + ui.taskAccess}
                  {a.outbound === "reply"
                    ? " · " + ui.canReply
                    : a.outbound === "compose"
                      ? " · " + ui.canCompose
                      : ""}
                </small>
              </span>
            </span>
            <span className="count">
              {a.attachments
                ? ui.canReadFiles
                : a.scope === "headers"
                  ? ui.headersOnly
                  : ui.canReadBody}
            </span>
            <time title={ui.dateTime(a.expires)}>
              {inactive || ui.expires(ui.dateTime(a.expires))}
            </time>
            <button
              className="danger"
              disabled={!!inactive}
              onClick={() => revoke(a)}
            >
              {ui.revoke}
            </button>
          </div>
        );
      })}
    </div>
  );
}
function Events({ events, agents }: { events: Entry[]; agents: Agent[] }) {
  const ui = useCopy();
  const names = new Map(agents.map((a) => [a.id, a.name]));
  return (
    <div className="panel">
      {events.map((e, i) => (
        <div className="record event" key={i}>
          <time>{ui.stamp(e.at)}</time>
          <strong title={e.actor}>{names.get(e.actor) ?? e.actor}</strong>
          <code>{e.action}</code>
          <span title={e.target ?? undefined}>
            {e.mailbox ?? names.get(e.target ?? "") ?? "—"}
          </span>
        </div>
      ))}
    </div>
  );
}
function Console({ api, exit }: { api: ConsoleApi; exit: () => void }) {
  const ui = useCopy();
  const [tab, change] = useState<Page>("boxes");
  const [manage, settings] = useState(false);
  const [target, focus] = useState<MailTarget>();
  const [box, open] = useState(() => sessionStorage.getItem(lastBox) ?? "");
  const [context, setContext] = useState<string>();
  function selectThread(next?: MailTarget) {
    if (next) setContext(next.mailbox);
    if (next && !target && !history.state?.mail)
      history.pushState({ mail: true }, "");
    if (!next && history.state?.mail) history.replaceState(null, "");
    focus(next);
  }
  useEffect(() => {
    function pop() {
      if (target && !history.state?.mail) focus(undefined);
    }
    function escape(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        !e.isComposing &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement ||
          e.target instanceof HTMLTextAreaElement
        ) &&
        target &&
        !document.querySelector("dialog[open], .filter-popup")
      )
        leaveThread();
    }
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", escape);
    };
  }, [target]);
  function jump(item: MailTarget) {
    selectThread({ mailbox: item.mailbox, id: item.id });
  }
  function leaveThread() {
    if (history.state?.mail) history.back();
    else focus(undefined);
  }
  function navigate(page: Page) {
    settings(false);
    selectThread(undefined);
    change(page);
    if (page === "outbox") refreshQueue((t) => t + 1);
    if (
      page === "events" ||
      page === "agents" ||
      page === "tasks" ||
      page === "automation"
    )
      reload();
  }
  const [data, set] = useState<{
    boxes: Mailbox[];
    agents: Agent[];
    events: Entry[];
  }>();
  const [tick, refresh] = useState(0);
  const [queueTick, refreshQueue] = useState(0);
  const [modal, show] = useState<"boxes" | "agents" | Agent>();
  const [error, fail] = useFeedback();
  const reload = useCallback(() => refresh((t) => t + 1), []);
  useEffect(() => {
    let active = true;
    Promise.all([
      api.mailboxes(),
      api.agents(),
      tab === "events" ? api.events() : [],
    ])
      .then(([boxes, agents, events]) => {
        if (active) {
          set({ boxes, agents, events });
          fail("");
        }
      })
      .catch((e) => {
        if (active) fail(describe(e));
      });
    return () => {
      active = false;
    };
  }, [api, tick]);
  const counts = {
    boxes: data?.boxes.length,
    agents: data?.agents.length,
    events: data?.events.length,
    connect: undefined,
    outbox: undefined,
    tasks: undefined,
    automation: undefined,
  };
  const create = tab === "agents" && data?.boxes.length ? "agents" : "boxes";
  const dismiss = () => show(undefined);
  const mailView = tab === "boxes" && !manage && !!data?.boxes.length;
  const active =
    data?.boxes.find((b) => b.address === (box === unified ? context : box)) ??
    data?.boxes.reduce<Mailbox | undefined>(
      (a, b) => (!a || (a.latest ?? 0) < (b.latest ?? 0) ? b : a),
      undefined,
    );
  const scope =
    data && data.boxes.length > 1 && (!box || box === unified)
      ? unified
      : active?.address;
  useEffect(() => {
    if (scope) {
      open(scope);
      sessionStorage.setItem(lastBox, scope);
    }
  }, [scope]);
  const linked = tab !== "boxes" && target;
  function selectMailbox(address: string) {
    open(address);
    navigate("boxes");
  }
  function manageMailboxes() {
    navigate("boxes");
    settings(true);
    reload();
  }
  return (
    <div className={mailView ? "shell mail-shell" : "shell"}>
      <WorkspaceNav
        tab={tab}
        mailbox={scope}
        boxes={data?.boxes ?? []}
        agentCount={counts.agents}
        linked={!!linked}
        managing={tab === "boxes" && !mailView}
        select={selectMailbox}
        manage={manageMailboxes}
        navigate={navigate}
        exit={exit}
      />
      <main className="workspace">
        <section className="content">
          {scope && data && (
            <div className="mail-container" hidden={!mailView}>
              <MailboxView
                key={scope}
                visible={mailView}
                api={api}
                boxes={data.boxes}
                mailbox={scope}
                agents={data.agents}
                selectBox={selectMailbox}
                previewMailbox={setContext}
                target={mailView ? target : undefined}
                leave={leaveThread}
                select={selectThread}
                manage={manageMailboxes}
              />
            </div>
          )}
          {!mailView && (
            <div inert={!!linked}>
              <header className="title">
                {tab === "boxes" && manage && (
                  <button
                    aria-label={ui.backToMail}
                    className="back-mail"
                    onClick={() => settings(false)}
                  >
                    <ArrowLeft />
                    <span>{ui.backToMail}</span>
                  </button>
                )}
                <h1>
                  {tab === "boxes" ? ui.mailboxSettings : ui[pages[tab].label]}
                </h1>
                {tab !== "connect" && (
                  <button
                    title={ui.refresh}
                    onClick={
                      tab === "outbox"
                        ? () => refreshQueue((t) => t + 1)
                        : reload
                    }
                  >
                    <RefreshCw />
                  </button>
                )}
                {(tab === "boxes" || tab === "agents") && (
                  <button className="primary" onClick={() => show(create)}>
                    <Plus />
                    {create === "boxes" ? ui.newMailbox : ui.newAgent}
                  </button>
                )}
              </header>
              {tab !== "outbox" && error && <p role="alert">{error}</p>}
              {tab === "outbox" ? (
                <Outbox jump={jump} api={api} tick={queueTick} />
              ) : tab === "connect" ? (
                <div className="panel guide">
                  <Connect />
                </div>
              ) : !data ? (
                !error && ui.connecting
              ) : tab === "automation" ? (
                <AutomationCenter
                  key={active?.address}
                  api={api}
                  agents={data.agents}
                  boxes={data.boxes}
                  mailbox={active?.address}
                  tick={tick}
                  select={open}
                  jump={jump}
                />
              ) : tab === "tasks" ? (
                <TaskCenter
                  jump={jump}
                  mailbox={active?.address}
                  select={open}
                  api={api}
                  boxes={data.boxes}
                  agents={data.agents}
                  tick={tick}
                />
              ) : tab === "boxes" ? (
                <MailboxManager
                  api={api}
                  boxes={data.boxes}
                  agents={data.agents}
                  reload={reload}
                  tick={tick}
                  connected={() => {
                    settings(true);
                    reload();
                  }}
                  open={(address) => {
                    open(address);
                    settings(false);
                  }}
                />
              ) : counts[tab] === 0 ? (
                <div className="panel empty">
                  <KeyRound />
                  <h2>{tab === "agents" ? ui.noAgents : ui.noActivity}</h2>
                  <p>
                    {tab === "agents" ? ui.agentAccessHint : ui.activityHint}
                  </p>
                </div>
              ) : tab === "agents" ? (
                <Agents agents={data.agents} revoke={show} />
              ) : (
                <Events events={data.events} agents={data.agents} />
              )}
            </div>
          )}
          {linked && data && (
            <div className="linked-thread">
              <ConversationView
                key={linked.id}
                api={api}
                agents={data.agents}
                target={linked}
                options={[]}
                back={leaveThread}
                origin={ui[pages[tab].label]}
                refresh={() => {
                  if (tab === "outbox") refreshQueue((n) => n + 1);
                  else reload();
                }}
                updateList={() => {}}
                tick={0}
              />
            </div>
          )}
        </section>
      </main>
      {typeof modal === "string" && (
        <NewItem
          boxes={data?.boxes ?? []}
          kind={modal}
          api={api}
          close={dismiss}
          done={reload}
        />
      )}
      {typeof modal === "object" && (
        <Modal title={ui.revokeAccess} close={dismiss}>
          <div className="stack">
            <p>{ui.revokeWarning(modal.name)}</p>
            <button
              className="primary danger"
              onClick={async () => {
                try {
                  await api.change("agents/" + modal.id);
                  reload();
                } catch (e) {
                  fail(describe(e));
                }
                dismiss();
              }}
            >
              {ui.confirmRevoke}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <LanguageProvider>
    <SignIn>{(api, exit) => <Console api={api} exit={exit} />}</SignIn>
  </LanguageProvider>,
);
