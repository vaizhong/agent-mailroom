import { displayCategory } from "../i18n/domain";
import { useCopy, useFeedback, type Copy, type TextKey } from "../i18n";
import { useEffect, useState } from "react";
import { ChevronRight, Clock3, History } from "lucide-react";
import type {
  AutomationRun,
  FlowState,
  RunPage,
  SkipReason,
} from "../../../packages/core/automation";
import type { MailTarget } from "../../../packages/core/threads";
import { ConsoleApi, describe } from "../api";
import { Modal } from "../forms";
import { labels } from "../outbox";

const skipped: Record<SkipReason, TextKey> = {
  conflict: "skipConflict",
  imported: "skipImported",
  automatic: "skipAutomatic",
  address: "skipAddress",
  thread: "skipThread",
  mode: "skipMode",
  cooldown: "skipCooldown",
  limit: "skipLimit",
};
const states: Record<Exclude<FlowState, "waiting">, TextKey> = {
  reminded: "reminded",
  handed_off: "handedOff",
  cancelled: "scheduleCancelled",
  unavailable: "transferUnavailable",
  review: "skipReview",
};
function progress(r: AutomationRun, ui: Copy) {
  if (!r.flow) return;
  if (r.flow !== "waiting")
    return (
      ui[states[r.flow]] + (r.flow === "handed_off" ? " → " + r.nextOwner : "")
    );
  return (
    (r.due ? ui.stamp(r.due) : ui.afterDone) +
    (r.nextOwner
      ? " · " + ui.handoffOwner(r.nextOwner)
      : " · " + ui.remindAndStar)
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
  const ui = useCopy();
  const [list, set] = useState<RunPage>();
  const [before, more] = useState<number>();
  const [error, fail] = useFeedback();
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
          ? "scheduleChanged"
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
                <small>{ui.stamp(r.created)}</small>
              </span>
              <small>
                {[
                  r.rule,
                  r.label && ui.labels + " · " + r.label,
                  r.starred && ui.starAction,
                  r.category && displayCategory(r.category, ui),
                  r.firstOwner &&
                    (r.assigned
                      ? ui.assignedTo + " " + r.firstOwner
                      : ui.ownerUnavailable),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {r.flow && (
                <span className={"auto-progress " + r.flow}>
                  {r.flow === "waiting" && <Clock3 />}
                  {progress(r, ui)}
                  {r.finished && " · " + ui.stamp(r.finished)}
                </span>
              )}
              {r.skipped && (
                <span className="auto-skip">
                  {ui.replySkipped} · {ui[skipped[r.skipped]]}
                </span>
              )}
              {r.reply && (
                <span className={"auto-progress " + r.reply}>
                  {ui.autoReply} · {ui[labels[r.reply]]}
                </span>
              )}
            </span>
            <ChevronRight />
          </button>
          {r.flow === "waiting" && (
            <button className="outline" onClick={() => choose(r)}>
              {ui.cancelSchedule}
            </button>
          )}
        </div>
      ))}
      {error ? (
        <p role="alert" className="center">
          {error}
        </p>
      ) : busy ? (
        <p className="center">{ui.loading}</p>
      ) : !list?.items.length ? (
        <div className="empty">
          {waiting ? <Clock3 /> : <History />}
          <h2>{waiting ? ui.noSchedule : ui.noRuns}</h2>
          <p>{waiting ? ui.emptySchedule : ui.emptyRuns}</p>
        </div>
      ) : (
        list.next && (
          <button className="more" onClick={() => more(list.next!)}>
            {ui.loadMore}
          </button>
        )
      )}
      {cancel && (
        <Modal
          title={ui.cancelFollowUp}
          close={() => choose(undefined)}
          busy={busy}
        >
          <div className="stack">
            <b className="auto-wrap">{cancel.subject}</b>
            <p>{ui.cancelDetails(progress(cancel, ui)!)}</p>
            <button disabled={busy} className="primary danger" onClick={stop}>
              {ui.confirmCancel}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
