import { useCopy, useFeedback } from "./i18n";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import type { Mailbox } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";

export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ui = useCopy();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
      aria-label={title}
    >
      <header>
        <h2>{title}</h2>
        <button disabled={busy} aria-label={ui.close} onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const ui = useCopy();
  const [state, set] = useState<"copied" | "copyManually">();
  return (
    <button
      type="button"
      className="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("copied");
        } catch {
          set("copyManually");
        }
      }}
    >
      {state === "copied" ? <Check /> : <Copy />}
      {state ? ui[state] : label}
    </button>
  );
}

export function Connect({ secret }: { secret?: string }) {
  const ui = useCopy();
  const config = JSON.stringify(
    {
      mcpServers: {
        mailroom: {
          command: "node",
          args: ["/absolute/path/agent-mailroom/dist/mcp.mjs"],
          env: { MAILROOM_URL: location.origin, MAILROOM_KEY: "<AGENT_KEY>" },
        },
      },
    },
    null,
    2,
  );
  return (
    <div className="stack">
      {secret && (
        <>
          <p className="notice">{ui.secretWarning}</p>
          <code className="key">{secret}</code>
          <CopyValue value={secret} label={ui.copyKey} />
        </>
      )}
      <h3>{ui.connectMcp}</h3>
      <p>
        {ui.connectCommand} <code>node setup.mjs connect</code>
        <br />
        {ui.connectNext}
      </p>
      <code className="key">{location.origin}</code>
      <details>
        <summary>{ui.draftGuide}</summary>
        <p>{ui.draftGuideText}</p>
      </details>
      <details>
        <summary>{ui.teamGuide}</summary>
        <p>{ui.teamGuideText}</p>
      </details>
      <details>
        <summary>{ui.flowGuide}</summary>
        <p>{ui.flowGuideText}</p>
      </details>
      <details>
        <summary>{ui.manualConfig}</summary>
        <p>{ui.manualHint}</p>
        <pre>{config}</pre>
        <CopyValue value={config} label={ui.copyConfig} />
      </details>
    </div>
  );
}

export function NewItem({
  api,
  boxes,
  kind,
  done,
  close,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  kind: "boxes" | "agents" | "taskAgent";
  done: () => void;
  close: () => void;
}) {
  const ui = useCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFeedback();
  const agent = kind !== "boxes";
  const taskAgent = kind === "taskAgent";
  const [canWrite, allowWrite] = useState(taskAgent);
  const [secret, setSecret] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      if (agent) {
        const grant = await api.change<{ key: string }>("agents", {
          name: data.get("name"),
          mailboxes: data.getAll("boxes"),
          scope: data.get("scope") === "files" ? "read" : data.get("scope"),
          outbound: data.get("outbound") ?? "none",
          tasks: data.has("tasks"),
          attachments: data.get("scope") === "files",
          days: Number(data.get("days")),
        });
        setSecret(grant.key);
      } else {
        await api.change("mailboxes", {
          address: data.get("address"),
          label: data.get("label"),
        });
        close();
      }
      done();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        secret
          ? ui.saveAgentKey
          : taskAgent
            ? ui.newTaskAgent
            : agent
              ? ui.newAgent
              : ui.newMailbox
      }
      close={close}
    >
      {secret ? (
        <Connect secret={secret} />
      ) : (
        <form className="stack" onSubmit={submit}>
          {agent ? (
            <>
              <label>
                {ui.agentName}{" "}
                <input
                  name="name"
                  autoFocus
                  required
                  maxLength={60}
                  placeholder={ui.agentExample}
                />
              </label>
              <fieldset>
                <legend>{ui.agentMailboxes}</legend>
                {boxes.map((b) => (
                  <label key={b.address} className="check">
                    <input
                      type="checkbox"
                      name="boxes"
                      value={b.address}
                      disabled={b.agentRestricted}
                      defaultChecked={!b.agentRestricted && boxes.length === 1}
                    />
                    {b.address}
                    {b.agentRestricted && <small> · {ui.googleHuman}</small>}
                  </label>
                ))}
              </fieldset>
              <div className="duo">
                <label>
                  {ui.readAccess}{" "}
                  <select
                    name="scope"
                    defaultValue={taskAgent ? "read" : "headers"}
                    onChange={(e) => allowWrite(e.target.value !== "headers")}
                  >
                    <option value="headers">{ui.headersOnly}</option>
                    <option value="read">{ui.headersBody}</option>
                    <option value="files">{ui.canReadFiles}</option>
                  </select>
                </label>
                <label>
                  {ui.validFor}{" "}
                  <select name="days">
                    {[7, 30, 90, 365].map((n) => (
                      <option key={n} value={n}>
                        {ui.days(n)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                {ui.draftAccess}{" "}
                <select
                  key={String(canWrite)}
                  name="outbound"
                  disabled={!canWrite}
                >
                  <option value="none">
                    {canWrite ? ui.off : ui.needsBody}
                  </option>
                  <option value="reply">{ui.replyOnly}</option>
                  <option value="compose">{ui.composeAndReply}</option>
                </select>
              </label>
              <label className="check">
                <input
                  key={String(canWrite)}
                  type="checkbox"
                  name="tasks"
                  defaultChecked={taskAgent && canWrite}
                  disabled={!canWrite}
                />
                {ui.taskPermission}
                {!canWrite && ui.requiresRead}
              </label>
              <p>{ui.approvalHint}</p>
            </>
          ) : (
            <>
              <label>
                {ui.emailAddress}{" "}
                <input
                  name="address"
                  type="email"
                  autoFocus
                  required
                  placeholder="support@example.com"
                />
              </label>
              <label>
                {ui.displayName}{" "}
                <input
                  name="label"
                  maxLength={60}
                  placeholder={ui.supportExample}
                />
              </label>
              <p>{ui.newMailboxHelp}</p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="primary">
            {agent ? (
              <>
                <KeyRound />
                {ui.generateKey}
              </>
            ) : (
              ui.createMailbox
            )}
          </button>
        </form>
      )}
    </Modal>
  );
}
