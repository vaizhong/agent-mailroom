import { useState } from "react";
import "./workspace-nav.css";
import {
  BookOpen,
  Bot,
  Ellipsis,
  Inbox,
  ListChecks,
  LogOut,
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
  boxes: { label: "邮件", icon: Inbox },
  tasks: { label: "任务中心", icon: ListChecks },
  outbox: { label: "发信审批", icon: Send },
  agents: { label: "Agent", icon: Bot },
  automation: { label: "智能自动化", icon: Workflow },
  events: { label: "访问记录", icon: ScrollText },
  connect: { label: "接入指南", icon: BookOpen },
};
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
            <span className="nav-desktop">
              {boxes.length > 1 ? "统一收件箱" : "收件箱"}
            </span>
            <span className="nav-mobile">邮件</span>
          </>
        ) : (
          label
        )}
        {key === "agents" && agentCount !== undefined && (
          <small>{agentCount}</small>
        )}
      </button>
    );
  }
  return (
    <>
      <aside className="workspace-nav" inert={linked}>
        <Brand />
        <div className="nav-scroll">
          <div className="section">工作空间</div>
          <nav aria-label="工作空间">
            {primary.map((key) => link(key))}
            {tools.map((key) => link(key, true))}
            <button
              className="mobile-more"
              aria-current={!primary.includes(tab) ? "page" : undefined}
              onClick={() => menu(true)}
            >
              <Ellipsis />
              更多
            </button>
          </nav>
          <section className="nav-accounts" aria-label="我的邮箱">
            <div className="section">
              我的邮箱
              <button
                className="nav-manage"
                aria-label="管理邮箱"
                title="管理邮箱"
                aria-current={managing ? "page" : undefined}
                onClick={manage}
              >
                <Settings2 />
                管理
              </button>
            </div>
            {boxes.map((box) => (
              <button
                className="nav-account"
                key={box.address}
                title={box.address}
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
                <span>
                  <b>{box.label}</b>
                  {box.label !== box.address && <small>{box.address}</small>}
                </span>
              </button>
            ))}
          </section>
        </div>
        <div className="nav-support">{resources.map((key) => link(key))}</div>
        <div className="nav-user">
          <span className="admin-icon">
            <ShieldCheck />
          </span>
          <span>
            管理员<small title={location.host}>{location.host}</small>
          </span>
          <button
            className="logout"
            aria-label="退出登录"
            title="退出登录"
            onClick={exit}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      {more && (
        <Modal title="更多" close={() => menu(false)}>
          <div className="extra-links">
            <button
              onClick={() => {
                menu(false);
                manage();
              }}
            >
              <Settings2 />
              管理邮箱
            </button>
            {[...tools, ...resources].map((key) => link(key))}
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
    </>
  );
}
