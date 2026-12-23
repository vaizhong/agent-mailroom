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
  const [settings, set] = useState<TaskSettings>();
  const [error, fail] = useState("");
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
    <Modal title="自动分类" busy={busy} close={close}>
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
                    ? "规则已变更，请重新打开设置"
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
              新邮件自动加入任务中心
            </label>
            <p>
              按顺序匹配第一条规则，忽略大小写。未命中时归入「未分类」。开启后，只有任务负责人可以提交该邮件的回复。
            </p>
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
                    aria-label="匹配字段"
                    value={rule.field}
                    onChange={(e) =>
                      patch({ field: e.target.value as TaskRule["field"] })
                    }
                  >
                    <option value="subject">主题包含</option>
                    <option value="sender">发件人包含</option>
                  </select>
                  <input
                    aria-label="关键词"
                    placeholder="关键词"
                    maxLength={100}
                    required
                    value={rule.contains}
                    onChange={(e) => patch({ contains: e.target.value })}
                  />
                  <input
                    aria-label="分类"
                    placeholder="分类名称"
                    maxLength={32}
                    required
                    value={rule.category}
                    onChange={(e) => patch({ category: e.target.value })}
                  />
                  <button
                    type="button"
                    title="上移"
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
                    title="删除规则"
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
              添加规则
            </button>
            <button className="primary" disabled={busy}>
              保存设置
            </button>
          </form>
        ) : (
          !error && "读取中…"
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
