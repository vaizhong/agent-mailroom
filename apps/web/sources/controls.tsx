import { Activity, Pause, Play, RefreshCw } from "lucide-react";
import type { Agent } from "../../../packages/core/contracts";
import { sourceErrors, type MailSource } from "../../../packages/core/sources";
import { taskAgents } from "../agent-access";
import { stamp } from "../api";

export function OwnerPicker({
  agents,
  mailbox,
  owner,
  busy,
  select,
  grant,
}: {
  agents: Agent[];
  mailbox: string;
  owner: string;
  busy: boolean;
  select: (id: string) => void;
  grant: () => void;
}) {
  const options = taskAgents(agents, mailbox);
  const unavailable = owner && !options.some((a) => a.id === owner);
  return (
    <div className="source-assignment">
      <label>
        默认负责人
        <select
          disabled={busy || (!owner && !options.length)}
          value={owner}
          aria-label={mailbox + " 默认负责人"}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">
            {options.length || owner ? "不自动分派" : "暂无可选 Agent"}
          </option>
          {unavailable && (
            <option value={owner} disabled>
              已失效，任务待认领
            </option>
          )}
          {options.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {!options.length && (
        <button className="grant-owner" onClick={grant}>
          新建任务 Agent
        </button>
      )}
    </div>
  );
}
export type SyncAction = "sync" | "pause" | "resume";
export function SourceControls({
  source,
  enabled,
  busy,
  onAction,
  diagnose,
  reconnect,
  disconnect,
}: {
  source: MailSource;
  enabled: boolean;
  busy: boolean;
  onAction: (action: SyncAction) => void;
  diagnose: () => void;
  reconnect: () => void;
  disconnect: () => void;
}) {
  const busyRow = busy || source.syncing;
  const restricted = (source.retryAfter ?? 0) > Date.now();
  return (
    <div className="source-tools">
      {!source.paused && (
        <button
          disabled={busyRow || !enabled || restricted}
          onClick={() => onAction("sync")}
        >
          <RefreshCw />
          {source.error ? "重试" : source.more ? "继续同步" : "同步"}
        </button>
      )}
      {source.error !== "credentials" && (
        <button
          disabled={busyRow || (source.paused && !enabled)}
          onClick={() => onAction(source.paused ? "resume" : "pause")}
        >
          {source.paused ? (
            <>
              <Play />
              {source.synced ? "恢复" : "开始同步"}
            </>
          ) : (
            <>
              <Pause />
              暂停
            </>
          )}
        </button>
      )}
      <button disabled={busyRow} onClick={diagnose}>
        <Activity /> 自检
      </button>
      {source.error === "credentials" && (
        <button
          disabled={busyRow || !enabled || restricted}
          onClick={reconnect}
        >
          重新授权
        </button>
      )}
      <button disabled={busyRow} className="danger" onClick={disconnect}>
        断开
      </button>
    </div>
  );
}
export function sourceStatus(source: MailSource) {
  if (source.syncing) return "正在同步…";
  if (source.paused && source.error !== "credentials")
    return (
      (source.synced ? "已暂停" : "已连接，尚未开始同步") +
      (source.retryAfter
        ? " · 服务商要求等待至 " + stamp(source.retryAfter)
        : "")
    );
  if (source.error) {
    const detail = sourceErrors[source.error];
    if (source.paused) return detail;
    return (
      detail +
      (source.failures > 1 ? " · 连续失败 " + source.failures + " 次" : "") +
      (source.due > Date.now()
        ? " · " + stamp(source.due) + " 后重试"
        : " · 等待自动重试")
    );
  }
  if (source.more) return "还有邮件待同步，可继续同步或等待下一轮";
  return source.synced ? "上次同步 " + stamp(source.synced) : "等待首次同步";
}

export function SourceStatus({ source }: { source: MailSource }) {
  return (
    <small className="sync-status" role="status" data-error={!!source.error}>
      {sourceStatus(source)} · 已导入 {source.imported} 封
      {source.skipped > 0 && " · 已跳过 " + source.skipped + " 封超限邮件"}
    </small>
  );
}
