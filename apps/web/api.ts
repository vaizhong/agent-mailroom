import type { MailAction, MailFlags } from "../../packages/core/threads";
import type { Agent, Entry } from "../../packages/core/contracts";
import { Mailroom } from "../../packages/sdk";

export class ConsoleApi extends Mailroom {
  async change<T>(path: string, data?: object): Promise<T> {
    return this.send<T>("admin/" + path, {}, undefined, {
      method: data ? "POST" : "DELETE",
      body: data ? JSON.stringify(data) : undefined,
    });
  }
  mark(mailbox: string, id: string, change: MailAction) {
    return this.send<MailFlags>(
      "threads/" + encodeURIComponent(id),
      { mailbox },
      undefined,
      { method: "POST", body: JSON.stringify(change) },
    );
  }
  taskAction(mailbox: string, id: string, data: object) {
    return this.send<unknown>(
      "tasks/" + encodeURIComponent(id),
      { mailbox },
      undefined,
      { method: "POST", body: JSON.stringify(data) },
    );
  }
  agents() {
    return this.request<Agent[]>("admin/agents");
  }
  events() {
    return this.request<Entry[]>("admin/audit");
  }
}
export const stamp = (time: number) =>
  new Date(time).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function describe(error: unknown) {
  const code = (error as { status?: number }).status;
  if (code === 401 || code === 403) return "访问未获授权，请检查密钥与有效期";
  if (code === 409) return "该邮箱已存在";
  if (code === 400) return "请检查邮箱地址和表单内容";
  return "请求失败，请检查服务连接后重试";
}
