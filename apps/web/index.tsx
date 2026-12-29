import "./style.css";
import { Brand, SignIn, lastBox } from "./login";
import { matchingBoxes } from "./mailbox-picker";
import { ConversationView } from "./conversation";
import "./navigation.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Ellipsis,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Check,
  ListChecks,
  CodeXml,
  Copy,
  Inbox,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ScrollText,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Workflow,
} from "lucide-react";
import { ConsoleApi, describe, stamp } from "./api";
import { Connect, Modal, NewItem } from "./forms";
import { TaskCenter } from "./tasks";
import { AutomationCenter } from "./automation/center";
import { Outbox } from "./outbox";
import { Inbound } from "./inbound";
import { MailboxView } from "./mailbox";
import type { MailTarget } from "../../packages/core/threads";
import type { Agent, Mailbox, Entry } from "../../packages/core/contracts";

const pages = {
  boxes: { label: "邮件", icon: Inbox },
  tasks: { label: "任务中心", icon: ListChecks },
  agents: { label: "Agent", icon: Bot },
  outbox: { label: "发信审批", icon: Send },
  automation: { label: "智能自动化", icon: Workflow },
  events: { label: "访问记录", icon: ScrollText },
  connect: { label: "接入指南", icon: CodeXml },
};
type Page = keyof typeof pages;
function Boxes({
  boxes,
  api,
  open,
}: {
  boxes: Mailbox[];
  api: ConsoleApi;
  open: (b: Mailbox) => void;
}) {
  const [settings, configure] = useState<string>();
  const [copied, set] = useState("");
  const [query, search] = useState("");
  const visible = matchingBoxes(boxes, query);
  return (
    <div className="panel">
      <div className="manage-query">
        <input
          type="search"
          aria-label="搜索邮箱"
          placeholder="搜索地址或邮箱名称"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <small>{visible.length} 个邮箱</small>
      </div>
      {!visible.length && <p className="center">没有匹配的邮箱</p>}
      {visible.map((b) => (
        <div key={b.address} className="record box">
          <button className="identity" onClick={() => open(b)}>
            <span className="glyph">
              <Inbox />
            </span>
            <span>
              <b>{b.label}</b>
              <small>{b.address}</small>
            </span>
          </button>
          <span className="count">{b.count} 封</span>
          <time>{b.latest ? stamp(b.latest) : "暂无来信"}</time>
          <button
            title="复制邮箱地址"
            onClick={() =>
              navigator.clipboard
                .writeText(b.address)
                .then(() => set(b.address))
                .catch(() => set("failed"))
            }
          >
            {copied === b.address ? <Check /> : <Copy />}
          </button>
          <button
            onClick={() => configure(b.address)}
            title="收信设置"
            aria-label={"收信设置 " + b.address}
          >
            <SlidersHorizontal />
          </button>
          <button onClick={() => open(b)} title="查看邮件">
            <ArrowUpRight />
          </button>
        </div>
      ))}
      {settings && (
        <Inbound
          api={api}
          mailbox={settings}
          close={() => configure(undefined)}
        />
      )}
      {copied === "failed" && <p role="alert">请直接选中邮箱地址复制</p>}
    </div>
  );
}
function Agents({
  agents,
  revoke,
}: {
  agents: Agent[];
  revoke: (a: Agent) => void;
}) {
  return (
    <div className="panel">
      {agents.map((a) => {
        const inactive = a.revoked
          ? "已撤销"
          : a.expires <= Date.now()
            ? "已过期"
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
                  {a.tasks && " · 任务协作"}
                  {a.outbound === "reply"
                    ? " · 可拟回复"
                    : a.outbound === "compose"
                      ? " · 可拟新邮件和回复"
                      : ""}
                </small>
              </span>
            </span>
            <span className="count">
              {a.attachments
                ? "正文和附件"
                : a.scope === "headers"
                  ? "仅邮件头"
                  : "可读正文"}
            </span>
            <time title={new Date(a.expires).toLocaleString()}>
              {inactive || stamp(a.expires) + " 到期"}
            </time>
            <button
              className="danger"
              disabled={!!inactive}
              onClick={() => revoke(a)}
            >
              撤销
            </button>
          </div>
        );
      })}
    </div>
  );
}
function Events({ events, agents }: { events: Entry[]; agents: Agent[] }) {
  const names = new Map(agents.map((a) => [a.id, a.name]));
  return (
    <div className="panel">
      {events.map((e, i) => (
        <div className="record event" key={i}>
          <time>{stamp(e.at)}</time>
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
  const [tab, change] = useState<Page>("boxes");
  const [manage, settings] = useState(false);
  const [target, focus] = useState<MailTarget>();
  const [more, menu] = useState(false);
  const [box, open] = useState(() => sessionStorage.getItem(lastBox) ?? "");
  function selectThread(next?: MailTarget) {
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
        target &&
        !document.querySelector("dialog[open]")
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
    menu(false);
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
  const [error, fail] = useState("");
  const reload = () => refresh((t) => t + 1);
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
    data?.boxes.find((b) => b.address === box) ??
    data?.boxes.reduce<Mailbox | undefined>(
      (a, b) => (!a || (a.latest ?? 0) < (b.latest ?? 0) ? b : a),
      undefined,
    );
  useEffect(() => {
    if (active?.address) {
      open(active.address);
      sessionStorage.setItem(lastBox, active.address);
    }
  }, [active?.address]);
  const linked = tab !== "boxes" && target;
  const secondary: Page[] = ["automation", "agents", "events", "connect"];
  return (
    <div className={mailView ? "shell mail-shell" : "shell"}>
      <aside inert={!!linked}>
        <Brand />
        <div className="section">工作空间</div>
        <nav>
          {(Object.keys(pages) as Page[]).map((key) => {
            const Icon = pages[key].icon;
            return (
              <button
                key={key}
                aria-current={tab === key ? "page" : undefined}
                className={secondary.includes(key) ? "secondary-nav" : ""}
                onClick={() => navigate(key)}
              >
                <Icon />
                {pages[key].label}
                {key === "boxes" || key === "agents" ? (
                  <small>{counts[key]}</small>
                ) : null}
              </button>
            );
          })}
          <button
            className="mobile-more"
            aria-current={secondary.includes(tab) ? "page" : undefined}
            onClick={() => menu(true)}
          >
            <Ellipsis />
            更多
          </button>
        </nav>
        <button className="logout" onClick={exit}>
          <LogOut />
          退出登录
        </button>
      </aside>
      <main className="workspace">
        <div className="top">
          <span>
            <ShieldCheck />
            管理员
          </span>
          <span className="host">{location.host}</span>
          <button title="退出登录" onClick={exit}>
            <LogOut />
          </button>
        </div>
        <section className="content">
          {active && data && (
            <div className="mail-container" hidden={!mailView}>
              <MailboxView
                key={active.address}
                visible={mailView}
                api={api}
                boxes={data.boxes}
                box={active}
                agents={data.agents}
                selectBox={(address) => {
                  open(address);
                  selectThread(undefined);
                }}
                target={mailView ? target : undefined}
                leave={leaveThread}
                select={selectThread}
                manage={() => {
                  selectThread(undefined);
                  settings(true);
                  reload();
                }}
              />
            </div>
          )}
          {!mailView && (
            <div inert={!!linked}>
              <header className="title">
                {tab === "boxes" && manage && (
                  <button
                    aria-label="返回邮件"
                    className="back-mail"
                    onClick={() => settings(false)}
                  >
                    <ArrowLeft />
                    <span>返回邮件</span>
                  </button>
                )}
                <h1>{tab === "boxes" ? "邮箱管理" : pages[tab].label}</h1>
                {tab !== "connect" && (
                  <button
                    title="刷新"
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
                    新建{create === "boxes" ? "邮箱" : " Agent"}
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
                !error && "正在连接…"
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
              ) : counts[tab] === 0 ? (
                <div className="panel empty">
                  <KeyRound />
                  <h2>
                    {tab === "boxes"
                      ? "创建第一个收件地址"
                      : tab === "agents"
                        ? "还没有 Agent"
                        : "暂无访问记录"}
                  </h2>
                  <p>
                    {tab === "boxes"
                      ? "先添加域名邮箱，再为 Agent 分配访问权限。"
                      : tab === "agents"
                        ? "每个 Agent 使用独立密钥，只能访问获准的邮箱。"
                        : "最近 100 条操作将在这里显示。"}
                  </p>
                </div>
              ) : tab === "boxes" ? (
                <Boxes
                  api={api}
                  boxes={data.boxes}
                  open={(b) => {
                    open(b.address);
                    settings(false);
                  }}
                />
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
                origin={pages[tab].label}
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
      {more && (
        <Modal title="更多" close={() => menu(false)}>
          <div className="extra-links">
            {secondary.map((key) => {
              const Icon = pages[key].icon;
              return (
                <button key={key} onClick={() => navigate(key)}>
                  <Icon />
                  {pages[key].label}
                </button>
              );
            })}
            <button
              onClick={() => {
                menu(false);
                exit();
              }}
            >
              <LogOut />
              退出登录
            </button>
          </div>
        </Modal>
      )}
      {typeof modal === "string" && (
        <NewItem
          boxes={data?.boxes ?? []}
          agent={modal === "agents"}
          api={api}
          close={dismiss}
          done={reload}
        />
      )}
      {typeof modal === "object" && (
        <Modal title="撤销访问权限" close={dismiss}>
          <div className="stack">
            <p>
              撤销后，{modal.name} 的密钥将无法再访问邮箱。该 Agent
              的待审邮件也会失效，未完成的任务将回到待认领列表。
            </p>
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
              确认撤销
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <SignIn>{(api, exit) => <Console api={api} exit={exit} />}</SignIn>,
);
