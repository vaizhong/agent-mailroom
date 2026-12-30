import { providerName, sourceErrors } from "../i18n/domain";
import { useCopy, useFeedback } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  RefreshCw,
  Activity,
} from "lucide-react";
import {
  type Provider,
  type MailSource,
  type SourceDiagnostics,
  type SourceCheck,
} from "../../../packages/core/sources";
import { type ConsoleApi, describe } from "../api";
import { CopyValue, Modal } from "../forms";
import { ProviderPicker } from "./connect";
import { sourceStatus } from "./controls";

function Check({
  title,
  pass,
  children,
}: {
  title: string;
  pass?: boolean;
  children: ReactNode;
}) {
  const Icon =
    pass === undefined ? CircleDashed : pass ? CircleCheck : CircleAlert;
  return (
    <li data-pass={pass}>
      <Icon aria-hidden="true" />
      <div>
        <b>{title}</b>
        <p>{children}</p>
      </div>
    </li>
  );
}

function Scheduler({ health }: { health: SourceDiagnostics }) {
  const ui = useCopy();
  const { lastTick, pending, overdue } = health.scheduler;
  if (health.demo || health.key !== "ready") return null;
  const fresh = !!lastTick && Date.now() - lastTick < 3 * 60000;
  return (
    <Check
      title={ui.autoSync}
      pass={lastTick ? fresh && overdue === 0 : undefined}
    >
      {!lastTick
        ? ui.noTick
        : !fresh
          ? ui.staleTick(ui.stamp(lastTick))
          : overdue
            ? ui.overdueSync(overdue)
            : ui.lastTick(ui.stamp(lastTick)) +
              " · " +
              (pending ? ui.pendingSync(pending) : ui.emptyQueue)}
    </Check>
  );
}

export function Diagnostics({
  api,
  initial,
  source,
  assigned,
  close,
  connect,
  refresh,
}: {
  api: ConsoleApi;
  initial?: Provider;
  source?: MailSource;
  assigned: boolean;
  close: () => void;
  connect: (provider: Provider) => void;
  refresh: () => void;
}) {
  const ui = useCopy();
  const [provider, choose] = useState<Provider>(
    source?.provider ?? initial ?? "gmail",
  );
  const [health, set] = useState<SourceDiagnostics>();
  const [result, report] = useState<SourceCheck>();
  const [error, fail] = useFeedback();
  const [busy, wait] = useState(false);
  const [tick, rerun] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fail("");
    api
      .sourceDiagnostics(c.signal)
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, tick]);
  async function test(source: MailSource) {
    wait(true);
    fail("");
    report(undefined);
    try {
      report(await api.checkSource(source.mailbox));
    } catch (e) {
      const status = (e as { status?: number }).status;
      fail(
        status === 409
          ? "sourceBusy"
          : status === 429
            ? "waitProvider"
            : describe(e),
      );
    } finally {
      wait(false);
      refresh();
    }
  }
  const config = health?.providers[provider];
  const oauth = provider === "gmail" || provider === "outlook";
  const callbackOK = !oauth || health?.callback === location.origin + "/oauth";
  const ready = config?.ready && callbackOK;
  const showSetup = !source || !ready;
  const ownerInvalid = source && health?.invalidOwners.includes(source.mailbox);
  const blocked = source?.retryAfter && source.retryAfter > Date.now();
  return (
    <Modal
      title={source ? ui.connectionChecks : ui.diagnostics}
      close={close}
      busy={busy}
    >
      <div className="stack source-check">
        {source ? (
          <p className="check-address">
            {providerName(provider, ui)} · {source.mailbox}
          </p>
        ) : (
          <ProviderPicker provider={provider} choose={choose} />
        )}
        {!health && !error && <p role="status">{ui.checkingServer}</p>}
        {health && config && (
          <>
            <ul>
              {showSetup && (
                <>
                  {health.demo ? (
                    <Check title={ui.demoMode}>{ui.isolatedDemo}</Check>
                  ) : (
                    <Check title={ui.encryption} pass={health.key === "ready"}>
                      {health.key === "ready"
                        ? ui.validKey
                        : health.key === "missing"
                          ? ui.missingKey
                          : ui.invalidKey}
                    </Check>
                  )}
                  {oauth ? (
                    <>
                      <Check
                        title={ui.oauthApp(providerName(provider, ui))}
                        pass={
                          health.demo ? undefined : config.missing.length === 0
                        }
                      >
                        {config.missing.length
                          ? ui.needsConfig(ui.list(config.missing))
                          : ui.validConfig}
                      </Check>
                      <Check title={ui.callback} pass={callbackOK}>
                        {!callbackOK ? ui.useHttps : ui.verifyCallback}
                      </Check>
                    </>
                  ) : (
                    <Check title={ui.imapRead}>
                      {ui.imapDetail(
                        providerName(provider, ui),
                        provider === "qq"
                          ? "imap.qq.com:993"
                          : "imap.163.com:993",
                      )}
                    </Check>
                  )}
                </>
              )}
              {provider === "gmail" && (
                <>
                  <Check
                    title={ui.googlePilot}
                    pass={health.googleMcpReady && callbackOK}
                  >
                    {health.googleMcpReady && callbackOK
                      ? ui.googleReady
                      : ui.googleSetup}
                  </Check>
                  <Check title="Gmail OAuth">{ui.googleTesting}</Check>
                </>
              )}
              <Scheduler health={health} />
              {source && (
                <>
                  <Check
                    title={ui.routing}
                    pass={assigned ? !ownerInvalid : undefined}
                  >
                    {ownerInvalid
                      ? ui.lostAccess
                      : assigned
                        ? ui.validOwner
                        : ui.missingOwner}
                  </Check>
                  <Check
                    title={ui.syncState}
                    pass={
                      source.error
                        ? false
                        : source.paused || !source.synced
                          ? undefined
                          : true
                    }
                  >
                    {sourceStatus(source, ui)}
                    {source.attempted &&
                      source.error &&
                      " · " + ui.lastAttempt(ui.stamp(source.attempted))}
                  </Check>
                </>
              )}
              {!source && health.invalidOwners.length > 0 && (
                <Check title={ui.routing} pass={false}>
                  {ui.lostOwners(ui.list(health.invalidOwners))}
                </Check>
              )}
            </ul>
            {showSetup && oauth && health.callback && (
              <div className="callback">
                <code>{health.callback}</code>
                <CopyValue value={health.callback} label={ui.copy} />
              </div>
            )}
            {source && !result && <p className="probe-note">{ui.probeHelp}</p>}
            {result && (
              <p className="probe-result" role="status" data-pass={result.ok}>
                {result.ok
                  ? ui.probeOK + " · " + ui.stamp(result.checkedAt)
                  : ui[sourceErrors[result.error]]}
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="check-actions">
          {source ? (
            <>
              <button
                disabled={busy || !ready || !!blocked || source.syncing}
                onClick={() => connect(provider)}
              >
                {ui.reconnect}
              </button>
              <button
                className="primary"
                disabled={busy || !ready || !!blocked || source.syncing}
                onClick={() => test(source)}
              >
                <Activity />
                {busy ? ui.testing : ui.testConnection}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  set(undefined);
                  rerun((n) => n + 1);
                }}
                disabled={!health && !error}
              >
                <RefreshCw />
                {ui.checkAgain}
              </button>
              <button
                className="primary"
                disabled={!ready}
                onClick={() => connect(provider)}
              >
                {ui.connectProvider(providerName(provider, ui))}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
