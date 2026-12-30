import { sourceErrors } from "../i18n/domain";
import { useCopy, type Copy } from "../i18n";
import { Activity, Pause, Play, RefreshCw } from "lucide-react";
import type { Agent } from "../../../packages/core/contracts";
import { type MailSource } from "../../../packages/core/sources";
import { taskAgents } from "../agent-access";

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
  const ui = useCopy();
  const options = taskAgents(agents, mailbox);
  const unavailable = owner && !options.some((a) => a.id === owner);
  return (
    <div className="source-assignment">
      <label>
        {ui.defaultOwner}{" "}
        <select
          disabled={busy || (!owner && !options.length)}
          value={owner}
          aria-label={ui.defaultOwner + " · " + mailbox}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">
            {options.length || owner ? ui.noAssignment : ui.noAgent}
          </option>
          {unavailable && (
            <option value={owner} disabled>
              {ui.invalidAssignment}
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
          {ui.newTaskAgent}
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
  const ui = useCopy();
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
          {source.error ? ui.retry : source.more ? ui.continueSync : ui.sync}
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
              {source.synced ? ui.resume : ui.startSync}
            </>
          ) : (
            <>
              <Pause />
              {ui.pause}
            </>
          )}
        </button>
      )}
      <button disabled={busyRow} onClick={diagnose}>
        <Activity /> {ui.check}
      </button>
      {source.error === "credentials" && (
        <button
          disabled={busyRow || !enabled || restricted}
          onClick={reconnect}
        >
          {ui.reconnect}
        </button>
      )}
      <button disabled={busyRow} className="danger" onClick={disconnect}>
        {ui.disconnect}
      </button>
    </div>
  );
}
export function sourceStatus(source: MailSource, ui: Copy) {
  if (source.syncing) return ui.syncing;
  if (source.paused && source.error !== "credentials")
    return (
      (source.synced ? ui.paused : ui.notStarted) +
      (source.retryAfter
        ? " · " + ui.waitUntil(ui.stamp(source.retryAfter))
        : "")
    );
  if (source.error) {
    const detail = ui[sourceErrors[source.error]];
    if (source.paused) return detail;
    return (
      detail +
      (source.failures > 1 ? " · " + ui.syncFailures(source.failures) : "") +
      (source.due > Date.now()
        ? " · " + ui.retryAfter(ui.stamp(source.due))
        : " · " + ui.waitingRetry)
    );
  }
  if (source.more) return ui.remaining;
  return source.synced ? ui.lastSync(ui.stamp(source.synced)) : ui.awaitingSync;
}

export function SourceStatus({ source }: { source: MailSource }) {
  const ui = useCopy();
  return (
    <small className="sync-status" role="status" data-error={!!source.error}>
      {sourceStatus(source, ui)} · {ui.imported(source.imported)}
      {source.skipped > 0 && " · " + ui.oversized(source.skipped)}
    </small>
  );
}
