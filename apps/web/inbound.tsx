import { useCopy, useFeedback } from "./i18n";
import { useEffect, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { Modal } from "./forms";
import type { InboundSettings } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";
const states = {
  pending: "queued",
  delivered: "delivered",
  failed: "failed",
  cancelled: "cancelled",
} as const;

export function Inbound({
  api,
  mailbox,
  close,
}: {
  api: ConsoleApi;
  mailbox: string;
  close: () => void;
}) {
  const ui = useCopy();
  const [data, set] = useState<InboundSettings>();
  const [error, fail] = useFeedback();
  const [tick, refresh] = useState(0);
  const [busy, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    api
      .request<InboundSettings>("admin/inbound", { mailbox }, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) set(r);
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, mailbox, tick]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    wait(true);
    fail("");
    try {
      await api.change("inbound", {
        mailbox,
        attachments: form.has("attachments"),
        notify: form.has("notify"),
        destination: data?.destination,
      });
      close();
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "destinationChanged"
          : describe(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={ui.inboundSettings} close={close}>
      <div className="stack inbound">
        <b>{mailbox}</b>
        {error && <p role="alert">{error}</p>}
        {data ? (
          <form className="stack" onSubmit={submit}>
            <section>
              <label className="check">
                <input
                  type="checkbox"
                  name="attachments"
                  defaultChecked={data.attachments}
                />
                {ui.saveFiles}
              </label>
              <p>{ui.fileLimits}</p>
            </section>
            <section>
              <label className="check">
                <input
                  type="checkbox"
                  name="notify"
                  disabled={!data.host}
                  defaultChecked={data.notify}
                />
                {ui.webhook}
              </label>
              <p>{data.host ? ui.webhookData(data.host) : ui.webhookSetup}</p>
            </section>
            {data.deliveries.length > 0 && (
              <section>
                <header>
                  <strong>{ui.recentDeliveries}</strong>
                  <button
                    type="button"
                    title={ui.refreshLog}
                    onClick={() => refresh((n) => n + 1)}
                  >
                    <RefreshCw />
                  </button>
                </header>
                <div className="delivery-log">
                  {data.deliveries.map((d) => (
                    <div key={d.message} title={d.message}>
                      <time>{ui.stamp(d.received)}</time>
                      <span>{ui[states[d.state]]}</span>
                      <span>{ui.attempts(d.attempts)}</span>
                      <span>
                        {d.status === 0 ? ui.networkError : (d.status ?? "—")}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <button disabled={busy} className="primary">
              {busy ? ui.saving : ui.saveSettings}
            </button>
          </form>
        ) : (
          !error && ui.loading
        )}
      </div>
    </Modal>
  );
}
