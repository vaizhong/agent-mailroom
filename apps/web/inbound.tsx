import { useEffect, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { Modal } from "./forms";
import type { InboundSettings } from "../../packages/core/contracts";
import { ConsoleApi, describe, stamp } from "./api";
const states = {
  pending: "待投递",
  delivered: "已送达",
  failed: "失败",
  cancelled: "已取消",
};

export function Inbound({
  api,
  mailbox,
  close,
}: {
  api: ConsoleApi;
  mailbox: string;
  close: () => void;
}) {
  const [data, set] = useState<InboundSettings>();
  const [error, fail] = useState("");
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
          ? "通知目标已变更，请重新打开设置并确认"
          : describe(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="收信设置" close={close}>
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
                保存新邮件附件
              </label>
              <p>
                单个文件上限 512 KiB，每封合计 2
                MiB。关闭后已保存的附件仍可访问。
              </p>
            </section>
            <section>
              <label className="check">
                <input
                  type="checkbox"
                  name="notify"
                  disabled={!data.host}
                  defaultChecked={data.notify}
                />
                Webhook 新邮件通知
              </label>
              <p>
                {data.host
                  ? "仅向 " +
                    data.host +
                    " 发送邮箱、邮件 ID 和收件时间。关闭会取消待投递的通知。"
                  : "请在 Worker 中配置 WEBHOOK_URL 和 WEBHOOK_SECRET 后再启用。"}
              </p>
            </section>
            {data.deliveries.length > 0 && (
              <section>
                <header>
                  <strong>最近投递</strong>
                  <button
                    type="button"
                    title="刷新记录"
                    onClick={() => refresh((n) => n + 1)}
                  >
                    <RefreshCw />
                  </button>
                </header>
                <div className="delivery-log">
                  {data.deliveries.map((d) => (
                    <div key={d.message} title={d.message}>
                      <time>{stamp(d.received)}</time>
                      <span>{states[d.state]}</span>
                      <span>{d.attempts} 次</span>
                      <span>
                        {d.status === 0 ? "网络异常" : (d.status ?? "—")}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <button disabled={busy} className="primary">
              {busy ? "保存中…" : "保存设置"}
            </button>
          </form>
        ) : (
          !error && "加载中…"
        )}
      </div>
    </Modal>
  );
}
