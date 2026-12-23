import type { MailAction, MailFlags } from "../../packages/core/threads";
import type { Agent, Entry } from "../../packages/core/contracts";
import { ApiError, MailroomClient } from "../../packages/sdk";

export class ConsoleApi extends MailroomClient {
  readonly #token?: string;
  constructor(token?: string) {
    super(location.origin);
    this.#token = token;
  }
  protected authHeaders(): Record<string, string> {
    return this.#token
      ? { Authorization: "Bearer " + this.#token }
      : { "X-Mailroom-Console": "1" };
  }
  get remembered() {
    return !this.#token;
  }
  onExpire?: () => void;
  protected async send<T>(
    path: string,
    params: object,
    signal: AbortSignal | undefined,
    init: RequestInit,
  ): Promise<T> {
    try {
      return await super.send<T>(path, params, signal, init);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) this.onExpire?.();
      throw e;
    }
  }
  async session(method: "POST" | "DELETE") {
    const response = await fetch("/v1/session", {
      method,
      redirect: "error",
      headers: { ...this.authHeaders(), "X-Mailroom-Console": "1" },
    });
    if (!response.ok)
      throw new ApiError(response.status, "Console session failed");
  }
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
