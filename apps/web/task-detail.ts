import { useEffect, useState } from "react";
import { ConsoleApi, describe } from "./api";
import type { Task, TaskEvent } from "../../packages/core/contracts";

export const taskViews = {
  all: "全部",
  open: "待认领",
  working: "处理中",
  reminded: "需跟进",
  done: "已完成",
};

type Detail = { task: Task; events: TaskEvent[]; pending?: string | null };

export function useTaskDetail(
  api: ConsoleApi,
  mailbox: string,
  id: string,
  version = 0,
) {
  const [detail, set] = useState<Detail>();
  const [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    fail("");
    api
      .task(mailbox, id, c.signal)
      .then((data) => {
        if (!c.signal.aborted) set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(describe(e));
      });
    return () => c.abort();
  }, [api, mailbox, id, version]);
  return { detail, error, fail };
}
