import { useEffect, useState } from "react";
import { ChevronRight, Clock3, History } from "lucide-react";
import type {
  AutomationRun,
  FlowState,
  RunPage,
  SkipReason,
} from "../../../packages/core/automation";
import type { MailTarget } from "../../../packages/core/threads";
import { ConsoleApi, describe, stamp } from "../api";
import { Modal } from "../forms";
import { labels } from "../outbox";

const skipped: Record<SkipReason, string> = {
  imported: "外部邮箱只读同步",
  automatic: "自动邮件或邮件列表",
  address: "信封或收发地址不一致",
  thread: "非首封来信或缺少有效邮件编号",
  mode: "发信配置已变化",
  cooldown: "24 小时内已回复此地址",
  limit: "邮箱已达 24 小时限额",
};
const states: Record<Exclude<FlowState, "waiting">, string> = {
  reminded: "已提醒并加星",
  handed_off: "已交接",
  cancelled: "后续安排已取消",
  unavailable: "无法转派，请核对负责人",
  review: "审批中，已跳过",
};
function progress(r: AutomationRun) {
  if (!r.flow) return;
  if (r.flow !== "waiting")
    return (
      states[r.flow] + (r.flow === "handed_off" ? " → " + r.nextOwner : "")
    );
  return (
    (r.due ? stamp(r.due) : "完成后") +
    (r.nextOwner ? " 转给 " + r.nextOwner : " 提醒并加星")
  );
}

export function Runs({
  api,
  mailbox,
  waiting,
  jump,
  changed,
}: {
  api: ConsoleApi;
  mailbox: string;
  waiting: boolean;
  jump: (target: MailTarget) => void;
  changed: () => void;
}) {
  const [list, set] = useState<RunPage>();
  const [before, more] = useState<number>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [cancel, choose] = useState<AutomationRun>();
  useEffect(() => {
    const c = new AbortController();
    wait(true);
    fail("");
    api
      .automationRuns(
        { mailbox, view: waiting ? "waiting" : "all", before },
        c.signal,
      )
      .then((data) => {
        if (!c.signal.aborted)
          set((prev) =>
            before && prev
              ? { ...data, items: [...prev.items, ...data.items] }
              : data,
          );
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      })
      .finally(() => {
        if (!c.signal.aborted) wait(false);
      });
    return () => c.abort();
  }, [mailbox, waiting, before, api]);

  async function stop() {
    if (!cancel) return;
    wait(true);
    try {
      await api.cancelTransition(mailbox, cancel.id);
      choose(undefined);
      changed();
    } catch (e) {
      fail(
        (e as { status?: number }).status === 409
          ? "安排已变化，请刷新运行记录。"
          : describe(e),
      );
      choose(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {list?.items.map((r) => (
        <div key={r.id} className="auto-run">
          <button onClick={() => jump({ mailbox, id: r.message })}>
            <span className="auto-run-copy">
              <span>
                <bdi>{r.subject}</bdi>
                <small>{stamp(r.created)}</small>
              </span>
              <small>
                {[
                  r.rule,
                  r.label && "标签 · " + r.label,
                  r.starred && "加星",
                  r.category,
                  r.firstOwner &&
                    (r.assigned
                      ? "分派给 " + r.firstOwner
                      : "负责人不可用，待认领"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {r.flow && (
                <span className={"auto-progress " + r.flow}>
                  {r.flow === "waiting" && <Clock3 />}
                  {progress(r)}
                  {r.finished && " · " + stamp(r.finished)}
                </span>
              )}
              {r.skipped && (
                <span className="auto-skip">
                  已跳过回复 · {skipped[r.skipped]}
                </span>
              )}
              {r.reply && (
                <span className={"auto-progress " + r.reply}>
                  自动回复 · {labels[r.reply]}
                </span>
              )}
            </span>
            <ChevronRight />
          </button>
          {r.flow === "waiting" && (
            <button className="outline" onClick={() => choose(r)}>
              取消安排
            </button>
          )}
        </div>
      ))}
      {error ? (
        <p role="alert" className="center">
          {error}
        </p>
      ) : busy ? (
        <p className="center">正在读取…</p>
      ) : !list?.items.length ? (
        <div className="empty">
          {waiting ? <Clock3 /> : <History />}
          <h2>{waiting ? "没有待执行的安排" : "还没有运行记录"}</h2>
          <p>
            {waiting
              ? "需要定时跟进或等待 Agent 交接的任务会出现在这里。"
              : "新来信命中规则后，可以在此查看处理结果。"}
          </p>
        </div>
      ) : (
        list.next && (
          <button className="more" onClick={() => more(list.next!)}>
            加载更多
          </button>
        )
      )}
      {cancel && (
        <Modal title="取消后续安排" close={() => choose(undefined)} busy={busy}>
          <div className="stack">
            <b className="auto-wrap">{cancel.subject}</b>
            <p>
              将取消「{progress(cancel)}
              」。保留已创建的任务、当前负责人和邮件记录。
            </p>
            <button disabled={busy} className="primary danger" onClick={stop}>
              确认取消安排
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
