import { useCopy } from "./i18n";
import { LanguageSelector } from "./i18n/selector";
import { usePreference } from "./preferences";
import { useState } from "react";
import "./workspace-nav.css";
import {
  BookOpen,
  Bot,
  Ellipsis,
  Inbox,
  ListChecks,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  ScrollText,
  Settings2,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { Brand } from "./login";
import { Modal } from "./forms";
import { unified } from "../../packages/core/sources";
import type { Mailbox } from "../../packages/core/contracts";
import { AccountDot } from "./mail/identity";

export const pages = {
  boxes: { label: "navMail", icon: Inbox },
  tasks: { label: "navTasks", icon: ListChecks },
  outbox: { label: "navReviews", icon: Send },
  agents: { label: "navAgents", icon: Bot },
  automation: { label: "navRules", icon: Workflow },
  events: { label: "navActivity", icon: ScrollText },
  connect: { label: "navGuide", icon: BookOpen },
} as const;
export type Page = keyof typeof pages;
const primary: Page[] = ["boxes", "tasks", "outbox"];
const tools: Page[] = ["agents", "automation"];
const resources: Page[] = ["events", "connect"];

export function WorkspaceNav({
  tab,
  mailbox,
  boxes,
  agentCount,
  managing,
  linked,
  navigate,
  select,
  manage,
  exit,
}: {
  tab: Page;
  mailbox?: string;
  boxes: Mailbox[];
  agentCount?: number;
  managing: boolean;
  linked: boolean;
  navigate: (key: Page) => void;
  select: (address: string) => void;
  manage: () => void;
  exit: () => void;
}) {
  const ui = useCopy();
  const [collapsed, toggleSidebar] = usePreference("collapsedSidebar");
  const collapseLabel = collapsed ? ui.expandSidebar : ui.collapseSidebar;
  const inboxLabel = boxes.length > 1 ? ui.unified : ui.inbox;
  const [more, menu] = useState(false);
  function link(key: Page, secondary = false) {
    const { icon: Icon, label } = pages[key];
    const isMail = key === "boxes";
    const current =
      key === tab &&
      (!isMail || (!managing && (mailbox === unified || boxes.length < 2)));
    return (
      <button
        key={key}
        aria-label={isMail ? undefined : ui[label]}
        title={collapsed ? (isMail ? inboxLabel : ui[label]) : undefined}
        className={secondary ? "secondary-nav" : undefined}
        data-active={(isMail && tab === "boxes") || undefined}
        aria-current={current ? "page" : undefined}
        onClick={() => {
          menu(false);
          if (
            isMail &&
            boxes.length > 1 &&
            matchMedia("(min-width: 901px)").matches
          )
            select(unified);
          else navigate(key);
        }}
      >
        <Icon />
        {isMail ? (
          <>
            <span className="nav-desktop">{inboxLabel}</span>
            <span className="nav-mobile">{ui.navMail}</span>
          </>
        ) : (
          <span>{ui[label]}</span>
        )}
        {key === "agents" && agentCount !== undefined && (
          <small>{agentCount}</small>
        )}
      </button>
    );
  }
  return (
    <>
      <aside
        className="workspace-nav"
        inert={linked}
        data-collapsed={collapsed}
      >
        <header className="nav-brand">
          <Brand />
          <button
            type="button"
            aria-label={collapseLabel}
            title={collapseLabel}
            onClick={toggleSidebar}
            className="nav-toggle"
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
        </header>
        <div className="nav-scroll">
          <div className="section">{ui.workspace}</div>
          <nav aria-label={ui.workspace}>
            {primary.map((key) => link(key))}
            {tools.map((key) => link(key, true))}
            <button
              className="mobile-more"
              aria-current={!primary.includes(tab) ? "page" : undefined}
              onClick={() => menu(true)}
            >
              <Ellipsis />
              {ui.more}
            </button>
          </nav>
          <section className="nav-accounts" aria-label={ui.myMailboxes}>
            <div className="section">
              <span>{ui.myMailboxes}</span>
              <button
                className="nav-manage"
                aria-label={ui.manageMailboxes}
                title={ui.manageMailboxes}
                aria-current={managing ? "page" : undefined}
                onClick={manage}
              >
                <Settings2 />
                <span>{ui.manage}</span>
              </button>
            </div>
            {boxes.map((box) => (
              <button
                className="nav-account"
                key={box.address}
                title={box.address}
                aria-label={box.address}
                aria-current={
                  tab === "boxes" &&
                  !managing &&
                  box.address === mailbox &&
                  boxes.length > 1
                    ? "page"
                    : undefined
                }
                onClick={() => select(box.address)}
              >
                <AccountDot address={box.address} />
                <span aria-hidden="true" className="account-initial">
                  {Array.from(box.label)[0]?.toUpperCase()}
                </span>
                <span>
                  <b>{box.label}</b>
                  {box.label !== box.address && <small>{box.address}</small>}
                </span>
              </button>
            ))}
          </section>
        </div>
        <div className="nav-support">
          {resources.map((key) => link(key))}
          <LanguageSelector />
        </div>
        <div className="nav-user">
          <span className="admin-icon">
            <ShieldCheck />
          </span>
          <span>
            {ui.admin}
            <small title={location.host}>{location.host}</small>
          </span>
          <button
            className="logout"
            aria-label={ui.signOut}
            title={ui.signOut}
            onClick={exit}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      {more && (
        <Modal title={ui.more} close={() => menu(false)}>
          <div className="extra-links">
            <button
              onClick={() => {
                menu(false);
                manage();
              }}
            >
              <Settings2 />
              {ui.manageMailboxes}
            </button>
            {[...tools, ...resources].map((key) => link(key))}
            <LanguageSelector />
            <button
              onClick={() => {
                menu(false);
                exit();
              }}
            >
              <LogOut />
              {ui.signOut}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
