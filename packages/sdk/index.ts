import type {
  AutomationConfig,
  AutomationSettings,
  AutomationMode,
  RunPage,
  Task,
  TaskEvent,
  TaskChange,
  TaskQuery,
  TaskPage,
  FileData,
  Compose,
  Reply,
  Draft,
  DraftPage,
  OutboxQuery,
  Outbound,
  Mailbox,
  Message,
  Page,
  Query,
  Read,
  Scope,
} from "../core/contracts";
import type {
  SourceOverview,
  SourceDiagnostics,
  SourceCheck,
} from "../core/sources";
export type * from "../core/contracts";
export type {
  SourceOverview,
  SourceDiagnostics,
  SourceCheck,
  MailSource,
  Provider,
} from "../core/sources";
export { verifyWebhook, type ReceivedEvent } from "./webhook";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export abstract class MailroomClient {
  private readonly origin: string;
  protected abstract authHeaders(): Record<string, string>;

  protected constructor(endpoint: string) {
    const url = new URL(endpoint);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    ) {
      throw new Error("Use an HTTPS origin or HTTP on loopback");
    }
    this.origin = url.origin;
  }

  async request<T>(
    path: string,
    params: object = {},
    signal?: AbortSignal,
  ): Promise<T> {
    return this.send<T>(path, params, signal, {});
  }
  protected async send<T>(
    path: string,
    params: object,
    signal: AbortSignal | undefined,
    init: RequestInit,
  ): Promise<T> {
    const url = new URL(this.origin + "/v1/" + path);
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    // Account verification can include a TLS handshake or multiple OAuth calls.
    const verifying =
      path === "admin/sources/check" || path === "admin/sources/connect";
    const timeout = AbortSignal.timeout(verifying ? 40000 : 15000);
    const res = await fetch(url, {
      ...init,
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok)
      throw new ApiError(
        res.status,
        "Mailroom API returned HTTP " + res.status,
      );
    return res.json() as Promise<T>;
  }
  me(signal?: AbortSignal) {
    return this.request<{
      id: string;
      scope: Scope | "admin";
      attachments: boolean;
      tasks: boolean;
      outbound: Outbound;
    }>("me", {}, signal);
  }
  private postDraft(path: string, data: object, signal?: AbortSignal) {
    return this.send<Draft>(path, {}, signal, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  async compose(input: Compose, signal?: AbortSignal) {
    if (Object.hasOwn(input, "replyToId"))
      throw new ApiError(400, "Use reply for a threaded message");
    return this.postDraft("outbox", input, signal);
  }
  async reply(input: Reply, signal?: AbortSignal) {
    if (!input.replyToId)
      throw new ApiError(400, "A reply needs an original message ID");
    return this.postDraft("outbox", input, signal);
  }
  outbox(params: OutboxQuery = {}, signal?: AbortSignal) {
    return this.request<DraftPage>("outbox", params, signal);
  }
  draft(id: string, signal?: AbortSignal) {
    return this.request<Draft>("outbox/" + encodeURIComponent(id), {}, signal);
  }
  cancel(id: string, revision: string, signal?: AbortSignal) {
    return this.postDraft(
      "outbox/" + encodeURIComponent(id) + "/cancel",
      { revision },
      signal,
    );
  }
  thread(
    { mailbox, id, before }: { mailbox: string; id: string; before?: string },
    signal?: AbortSignal,
  ) {
    return this.request<{
      items: Pick<
        import("../core/threads").MailEntry,
        "id" | "subject" | "at" | "peer" | "state"
      >[];
      next: string | null;
    }>("threads/" + encodeURIComponent(id), { mailbox, before }, signal);
  }
  tasks(query: TaskQuery, signal?: AbortSignal) {
    return this.request<TaskPage>("tasks", query, signal);
  }
  task(mailbox: string, id: string, signal?: AbortSignal) {
    return this.request<{ task: Task; events: TaskEvent[] }>(
      "tasks/" + encodeURIComponent(id),
      { mailbox },
      signal,
    );
  }
  changeTask({ mailbox, id, ...data }: TaskChange, signal?: AbortSignal) {
    return this.send<Task>(
      "tasks/" + encodeURIComponent(id),
      { mailbox },
      signal,
      { method: "POST", body: JSON.stringify(data) },
    );
  }
  mailboxes(signal?: AbortSignal) {
    return this.request<Mailbox[]>("mailboxes", {}, signal);
  }
  sources(signal?: AbortSignal) {
    return this.request<SourceOverview>("admin/sources", {}, signal);
  }
  sourceDiagnostics(signal?: AbortSignal) {
    return this.request<SourceDiagnostics>(
      "admin/sources/diagnostics",
      {},
      signal,
    );
  }
  checkSource(mailbox: string, signal?: AbortSignal) {
    return this.send<SourceCheck>("admin/sources/check", {}, signal, {
      method: "POST",
      body: JSON.stringify({ mailbox }),
    });
  }
  automation(mailbox: string, signal?: AbortSignal) {
    return this.request<AutomationSettings>(
      "admin/automation",
      { mailbox },
      signal,
    );
  }
  configureAutomation(
    mailbox: string,
    { enabled, rules, revision }: AutomationConfig,
    confirmMode?: Exclude<AutomationMode, "disabled">,
  ) {
    return this.send<AutomationSettings>(
      "admin/automation",
      { mailbox },
      undefined,
      {
        method: "POST",
        body: JSON.stringify({ enabled, rules, revision, confirmMode }),
      },
    );
  }
  automationRuns(
    params: { mailbox: string; view?: "waiting" | "all"; before?: number },
    signal?: AbortSignal,
  ) {
    return this.request<RunPage>("admin/automation/runs", params, signal);
  }
  cancelTransition(mailbox: string, id: string) {
    return this.send<{ cancelled: boolean }>(
      "admin/automation/runs/" + encodeURIComponent(id) + "/cancel",
      { mailbox },
      undefined,
      { method: "POST", body: "{}" },
    );
  }
  list(params: Query, signal?: AbortSignal) {
    return this.request<Page>("messages", params, signal);
  }
  attachment(
    { id, mailbox, part }: { id: string; mailbox: string; part: number },
    signal?: AbortSignal,
  ) {
    return this.request<FileData>(
      "messages/" + encodeURIComponent(id) + "/attachments/" + part,
      { mailbox },
      signal,
    );
  }
  read({ id, ...params }: Read, signal?: AbortSignal) {
    return this.request<Message>(
      "messages/" + encodeURIComponent(id),
      params,
      signal,
    );
  }
}

export class Mailroom extends MailroomClient {
  readonly #key: string;
  constructor(endpoint: string, key: string) {
    super(endpoint);
    if (!key) throw new Error("Set MAILROOM_KEY");
    this.#key = key;
  }
  protected authHeaders() {
    return { Authorization: "Bearer " + this.#key };
  }
}
