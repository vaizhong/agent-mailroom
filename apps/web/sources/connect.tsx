import { providerName } from "../i18n/domain";
import { useCopy, useFeedback, type TextKey } from "../i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, LockKeyhole } from "lucide-react";
import { Modal } from "../forms";
import { hasMailboxAccess } from "../agent-access";
import { type ConsoleApi, describe } from "../api";
import type { Agent, Mailbox } from "../../../packages/core/contracts";
import {
  imapDomains,
  workspaceDomain,
  providerOrder,
  type MailSource,
  type Provider,
  type SourceOverview,
} from "../../../packages/core/sources";
import { authorize, ConsentError } from "./authorize";

export function ProviderPicker({
  provider,
  choose,
  disabled,
}: {
  provider: Provider;
  choose: (value: Provider) => void;
  disabled?: boolean;
}) {
  const ui = useCopy();
  return (
    <div className="providers" role="group" aria-label={ui.providers}>
      {providerOrder.map((p) => (
        <button
          type="button"
          key={p}
          aria-pressed={p === provider}
          disabled={disabled}
          onClick={() => choose(p)}
        >
          {providerName(p, ui)}
        </button>
      ))}
    </div>
  );
}
const hints = {
  gmail: "name@gmail.com",
  outlook: "name@outlook.com",
  qq: "name@qq.com",
  "163": "name@163.com",
};
const failure: Partial<Record<number, TextKey>> = {
  400: "badSource",
  409: "sourceExists",
  422: "accountMismatch",
  424: "permissionDenied",
  429: "rateLimit",
  502: "inboxUnreachable",
  503: "keyMissing",
};

export function ConnectMailbox({
  api,
  boxes,
  agents,
  overview,
  initial,
  reconnect,
  diagnose,
  close,
  done,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  agents: Agent[];
  overview: SourceOverview;
  initial?: Provider;
  reconnect?: MailSource;
  diagnose: (provider: Provider) => void;
  close: () => void;
  done: (address: string, deferred: boolean) => void;
}) {
  const ui = useCopy();
  const [provider, choose] = useState<Provider>(
    reconnect?.provider ?? initial ?? "gmail",
  );
  const [value, setAddress] = useState(reconnect?.mailbox ?? "");
  const [error, fail] = useFeedback();
  const [busy, wait] = useState<"authorize" | "connect">();
  const controller = useRef<AbortController>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const mailbox = value.trim().toLowerCase();
  const domain = provider === "gmail" ? workspaceDomain(mailbox) : undefined;
  const [internal, certify] = useState(false);
  const exists = boxes.some((b) => b.address === mailbox);
  const connected =
    !reconnect && overview.sources.some((c) => c.mailbox === mailbox);
  const grants = agents.filter((a) => hasMailboxAccess(a, mailbox));
  const oauth = provider === "gmail" || provider === "outlook";
  const mismatch = oauth && overview.callback !== location.origin + "/oauth";
  const configured =
    overview.enabled && !mismatch && (!oauth || !!overview.oauth[provider]);
  const domains = oauth ? undefined : imapDomains[provider];
  const invalidDomain =
    domains &&
    mailbox.includes("@") &&
    !domains.includes(mailbox.split("@")[1]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !configured || connected || invalidDomain) return;
    const fields = new FormData(event.currentTarget);
    const abort = new AbortController();
    controller.current = abort;
    fail("");
    try {
      wait(oauth ? "authorize" : "connect");
      const auth = oauth
        ? await authorize(
            provider,
            overview.oauth[provider]!,
            mailbox,
            AbortSignal.any([abort.signal, AbortSignal.timeout(300000)]),
          )
        : { code: String(fields.get("code")).trim() };
      if (abort.signal.aborted) return;
      wait("connect");
      const defer = fields.has("defer");
      const result = await api.change<{ deferred?: boolean }>(
        "sources/connect",
        {
          mailbox,
          provider,
          ...(internal && domain ? { internalDomain: domain } : {}),
          ...auth,
          days: Number(fields.get("days")),
          existing: exists,
          reconnect: !!reconnect,
          defer,
        },
      );
      done(mailbox, !!result.deferred);
    } catch (e) {
      if (abort.signal.aborted) return;
      const status = (e as { status?: number }).status;
      fail(
        status
          ? (failure[status] ?? describe(e))
          : e instanceof ConsentError
            ? e.key
            : "connectionFailed",
      );
    } finally {
      if (!abort.signal.aborted) wait(undefined);
    }
  }
  return (
    <Modal
      title={reconnect ? ui.reconnect : ui.connectMailbox}
      close={close}
      busy={busy === "connect"}
    >
      <form className="stack connect-source" onSubmit={submit}>
        {!reconnect && (
          <ProviderPicker
            provider={provider}
            disabled={!!busy}
            choose={(p) => {
              choose(p);
              certify(false);
              fail("");
              setAddress("");
            }}
          />
        )}
        <p>
          <LockKeyhole /> {ui.readOnly(providerName(provider, ui))}
        </p>
        {overview.demo ? (
          <p className="notice">{ui.demoSource}</p>
        ) : !overview.enabled ? (
          <p className="notice">{ui.setupKey}</p>
        ) : mismatch ? (
          <p className="notice">{ui.callbackMismatch}</p>
        ) : !configured ? (
          <p className="notice">
            {ui.setupOAuth(provider === "gmail" ? "Google" : "Microsoft")}{" "}
            <code>{location.origin}/oauth</code>
          </p>
        ) : null}
        {!configured && (
          <button
            className="outline"
            type="button"
            onClick={() => diagnose(provider)}
          >
            {ui.viewDiagnostics}
          </button>
        )}
        <label>
          {ui.emailAddress}{" "}
          <input
            type="email"
            name="mailbox"
            autoComplete="off"
            value={value}
            aria-invalid={invalidDomain || undefined}
            placeholder={hints[provider]}
            required
            readOnly={!!reconnect}
            disabled={!!busy || !configured}
            onChange={(e) => {
              setAddress(e.target.value);
              certify(false);
              fail("");
            }}
          />
        </label>
        {invalidDomain && (
          <small role="alert">
            {ui.validDomains(providerName(provider, ui), ui.list(domains))}
          </small>
        )}
        {provider === "gmail" && (
          <>
            <p className="notice">
              {internal && domain ? ui.googleInternal : ui.googleHuman}
            </p>
            {domain && (
              <label className="confirm-source">
                <input
                  type="checkbox"
                  disabled={!!busy || !configured}
                  checked={internal}
                  onChange={(e) => certify(e.target.checked)}
                />
                <span>
                  {ui.googleAttest} <bdi>{domain}</bdi>
                  <br />
                  <small>{ui.googleRecheck}</small>
                </span>
              </label>
            )}
            <small>{ui.googleTesting}</small>
          </>
        )}
        {!oauth && (
          <label key={provider}>
            {ui.appPassword}{" "}
            <input
              type="password"
              name="code"
              required
              autoComplete="new-password"
              minLength={6}
              maxLength={128}
              disabled={!!busy || !configured}
              placeholder={ui.appPassHint}
            />
            <small>{ui.imapHelp(providerName(provider, ui))}</small>
          </label>
        )}
        {!reconnect && (
          <label>
            {ui.firstSync}{" "}
            <select
              name="days"
              defaultValue="7"
              disabled={!!busy || !configured}
            >
              <option value="0">{ui.newOnly}</option>
              <option value="7">{ui.last7}</option>
              <option value="30">{ui.last30}</option>
            </select>
          </label>
        )}
        {!reconnect && (
          <label className="confirm-source">
            <input
              type="checkbox"
              name="defer"
              disabled={!!busy || !configured}
            />
            <span>{ui.deferSync}</span>
          </label>
        )}
        {connected ? (
          <p role="alert">{ui.alreadyConnected}</p>
        ) : (
          exists &&
          !reconnect && (
            <label key={mailbox} className="confirm-source">
              <input type="checkbox" required disabled={!!busy} />
              <span>
                {ui.mergeNotice}{" "}
                {grants.length > 0 &&
                  (provider !== "gmail" || internal) &&
                  " " + ui.grantedTo(ui.list(grants.map((a) => a.name)))}
              </span>
            </label>
          )
        )}
        {reconnect && (
          <small>
            {ui.keepProgress}{" "}
            {reconnect.paused && reconnect.error !== "credentials"
              ? ui.stayPaused
              : ui.willResume}
          </small>
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={!configured || !!busy || connected || invalidDomain}
        >
          {busy === "connect"
            ? ui.checkingMailbox
            : busy === "authorize"
              ? ui.checkPopup
              : oauth
                ? ui.authorizeProvider(providerName(provider, ui))
                : ui.verifyConnect}
          {oauth && !busy && <ArrowUpRight />}
        </button>
      </form>
    </Modal>
  );
}
