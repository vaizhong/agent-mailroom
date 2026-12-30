import { useCopy, useFeedback } from "./i18n";
import { useEffect, useState } from "react";
import { Plus, Trash2, ArrowUp } from "lucide-react";
import { Modal } from "./forms";
import type { TaskRule, TaskSettings } from "../../packages/core/tasks";
import { ConsoleApi, describe } from "./api";

export function Rules({
  api,
  mailbox,
  close,
}: {
  api: ConsoleApi;
  mailbox: string;
  close: () => void;
}) {
  const ui = useCopy();
  const [settings, set] = useState<TaskSettings>();
  const [error, fail] = useFeedback();
  const [busy, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api
      .request<TaskSettings>("tasks/rules", { mailbox }, controller.signal)
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) fail(describe(e));
      });
    return () => controller.abort();
  }, [api, mailbox]);
  function update(rules: TaskRule[]) {
    if (settings) set({ ...settings, rules });
  }
  return (
    <Modal title={ui.classify} busy={busy} close={close}>
      <div className="stack task-detail">
        <b>{mailbox}</b>
        {settings ? (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              fail("");
              try {
                await api.taskAction(mailbox, "rules", settings);
                close();
              } catch (e) {
                fail(
                  (e as { status?: number }).status === 409
                    ? "staleRules"
                    : describe(e),
                );
              } finally {
                wait(false);
              }
            }}
          >
            <label className="check">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) =>
                  set({ ...settings, enabled: e.target.checked })
                }
              />
              {ui.autoQueue}
            </label>
            <p>{ui.classifyHint}</p>
            {settings.rules.map((rule, i) => {
              function patch(change: Partial<TaskRule>) {
                update(
                  settings!.rules.map((r, j) =>
                    i === j ? { ...r, ...change } : r,
                  ),
                );
              }
              return (
                <div className="rule" key={i}>
                  <select
                    aria-label={ui.matchField}
                    value={rule.field}
                    onChange={(e) =>
                      patch({ field: e.target.value as TaskRule["field"] })
                    }
                  >
                    <option value="subject">{ui.subjectContains}</option>
                    <option value="sender">{ui.senderContains}</option>
                  </select>
                  <input
                    aria-label={ui.keyword}
                    placeholder={ui.keyword}
                    maxLength={100}
                    required
                    value={rule.contains}
                    onChange={(e) => patch({ contains: e.target.value })}
                  />
                  <input
                    aria-label={ui.category}
                    placeholder={ui.categoryName}
                    maxLength={32}
                    required
                    value={rule.category}
                    onChange={(e) => patch({ category: e.target.value })}
                  />
                  <button
                    type="button"
                    title={ui.moveUp}
                    disabled={i === 0}
                    onClick={() => {
                      const list = [...settings.rules];
                      [list[i - 1], list[i]] = [list[i], list[i - 1]];
                      update(list);
                    }}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    title={ui.deleteRule}
                    onClick={() =>
                      update(settings.rules.filter((_, j) => i !== j))
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className="outline"
              disabled={settings.rules.length >= 20}
              onClick={() =>
                update([
                  ...settings.rules,
                  { field: "subject", contains: "", category: "" },
                ])
              }
            >
              <Plus />
              {ui.addRule}
            </button>
            <button className="primary" disabled={busy}>
              {ui.saveSettings}
            </button>
          </form>
        ) : (
          !error && ui.loading
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
