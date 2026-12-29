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
  providers,
  unified,
  type MailSource,
  type Provider,
  type SourceOverview,
} from "../../../packages/core/sources";
import { type ConsoleApi, describe, stamp } from "../api";
import { matchingBoxes } from "../mailbox-picker";
import { Inbound } from "../inbound";
import { Modal, NewItem } from "../forms";
import { ConnectMailbox } from "./connect";
import { Diagnostics } from "./diagnostics";
import {
  OwnerPicker,
  SourceControls,
  SourceStatus,
  type SyncAction,
} from "./controls";

type Dialog =
  | { kind: "connect"; source?: MailSource; provider?: Provider }
  | { kind: "diagnostics"; mailbox?: string; provider?: Provider }
  | { kind: "disconnect" | "settings" | "grant"; mailbox: string };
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
  const [overview, set] = useState<SourceOverview>();
  const [query, search] = useState("");
  const [copied, copy] = useState("");
  const [dialog, show] = useState<Dialog>();
  const [error, fail] = useState("");
  const [notice, say] = useState("");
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
    command: SyncAction | "owner" | "disconnect",
    mailbox: string,
    agent?: string,
  ) {
    fail("");
    say("");
    wait(true);
    try {
      await api.change("sources/" + command, {
        mailbox,
        ...(command === "owner" ? { agent: agent || null } : {}),
      });
      if (command === "owner")
        say(
          mailbox +
            (agent
              ? " 的后续来信将分派给 " +
                agents.find((a) => a.id === agent)?.name
              : " 已取消默认分派"),
        );
      if (command === "disconnect")
        say(mailbox + " 已断开，导入的邮件和任务已保留。");
      reload();
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "邮箱正在同步或授权信息已变化，请刷新后再试。"
          : (e as { status?: number }).status === 429
            ? "服务商要求等待，请在限流结束后重试。"
            : describe(e),
      );
    } finally {
      wait(false);
      close();
    }
  }
  const sources = new Map(overview?.sources.map((s) => [s.mailbox, s]));
  const inspecting =
    dialog?.kind === "diagnostics" && dialog.mailbox
      ? sources.get(dialog.mailbox)
      : undefined;
  return (
    <div className="source-manager">
      <div className="source-intro">
        <div>
          <h3>统一收件箱</h3>
          <p>
            接入 Gmail、Outlook、QQ 邮箱或网易 163，按邮箱分派给不同的 Agent。
          </p>
        </div>
        <div className="source-entry">
          <button
            onClick={() => show({ kind: "diagnostics" })}
            disabled={!overview}
          >
            <Activity /> 接入自检
          </button>
          <button
            className="primary"
            onClick={() => show({ kind: "connect" })}
            disabled={!overview}
          >
            <Link2 />
            接入已有邮箱
          </button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {boxes.length > 0 && (
        <div className="panel">
          <div className="manage-query">
            <input
              type="search"
              aria-label="搜索邮箱"
              placeholder="搜索地址或邮箱名称"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <small>{rows.length} 个邮箱</small>
          </div>
          {boxes.length > 1 && (
            <button className="unified-link" onClick={() => open(unified)}>
              <Inbox /> 查看统一收件箱 <ArrowUpRight />
            </button>
          )}
          {!rows.length && <p className="center">没有匹配的邮箱</p>}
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
                    title="查看邮件"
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
                    {source ? providers[source.provider] : "本地邮箱"} ·{" "}
                    {box.count} 封
                  </small>
                  <button
                    title="复制邮箱地址"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(mailbox)
                        .then(() => copy(mailbox))
                        .catch(() => fail("请选中邮箱地址复制。"))
                    }
                  >
                    {copied === mailbox ? <Check /> : <Copy />}
                  </button>
                  <button
                    title="收信设置"
                    aria-label={"收信设置 " + mailbox}
                    onClick={() => show({ kind: "settings", mailbox })}
                  >
                    <SlidersHorizontal />
                  </button>
                  <button title="查看邮件" onClick={() => open(mailbox)}>
                    <ArrowUpRight />
                  </button>
                </div>
                {overview && (
                  <div className="source-detail">
                    <OwnerPicker
                      agents={agents}
                      mailbox={mailbox}
                      owner={overview.owners[mailbox] ?? ""}
                      busy={busy}
                      select={(id) => change("owner", mailbox, id)}
                      grant={() => show({ kind: "grant", mailbox })}
                    />
                    {!source && (
                      <small>
                        {box.latest
                          ? "最近来信 " + stamp(box.latest)
                          : "暂无来信"}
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
                        disconnect={() => show({ kind: "disconnect", mailbox })}
                      />
                    )}
                  </div>
                )}
                {source && <SourceStatus source={source} />}
              </section>
            );
          })}
        </div>
      )}
      {boxes.length > 0 && (
        <p className="assignment-help">
          默认负责人处理后续来信，自动化规则中的任务分派优先。请在「Agent」中为对应邮箱授予正文读取和任务协作权限。
        </p>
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
            say(
              mailbox +
                (dialog.source
                  ? defer
                    ? " 已更新授权，仍保持暂停。"
                    : " 已更新授权，继续同步。"
                  : defer
                    ? " 已连接。选择默认负责人后，点击「开始同步」。"
                    : " 已连接。"),
            );
            connected();
          }}
        />
      )}
      {dialog?.kind === "disconnect" && (
        <Modal title="断开邮箱连接" close={close} busy={busy}>
          <div className="stack">
            <p>
              将删除 {dialog.mailbox}{" "}
              的本地连接凭据并停止同步。已导入的邮件、任务和 Agent
              权限保留。要撤销服务商授权，请另行前往原邮箱设置。
            </p>
            <button
              className="primary danger"
              onClick={() => change("disconnect", dialog.mailbox)}
              disabled={busy}
            >
              确认断开
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
