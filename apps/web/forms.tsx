import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import type { Mailbox } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";

export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
      aria-label={title}
    >
      <header>
        <h2>{title}</h2>
        <button disabled={busy} aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [state, set] = useState(label);
  return (
    <button
      type="button"
      className="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("已复制");
        } catch {
          set("请手动复制");
        }
      }}
    >
      {state === "已复制" ? <Check /> : <Copy />}
      {state}
    </button>
  );
}

export function Connect({ secret }: { secret?: string }) {
  const config = JSON.stringify(
    {
      mcpServers: {
        mailroom: {
          command: "node",
          args: ["/absolute/path/agent-mailroom/dist/mcp.mjs"],
          env: { MAILROOM_URL: location.origin, MAILROOM_KEY: "<AGENT_KEY>" },
        },
      },
    },
    null,
    2,
  );
  return (
    <div className="stack">
      {secret && (
        <>
          <p className="notice">
            密钥只显示一次，请立即保存。关闭此窗口后无法再次查看。
          </p>
          <code className="key">{secret}</code>
          <CopyValue value={secret} label="复制密钥" />
        </>
      )}
      <h3>连接 MCP 客户端</h3>
      <p>
        在运行 Agent 的电脑上进入项目目录，执行{" "}
        <code>node setup.mjs connect</code>，按提示输入下方地址和 Agent
        密钥。将生成的配置复制到 MCP 客户端。
      </p>
      <code className="key">{location.origin}</code>
      <details>
        <summary>如何让 Agent 写邮件？</summary>
        <p>
          新建 Agent 时选择正文读取权限并开启拟稿。用 message_reply 回复或用
          message_compose
          新建邮件。管理员在「发信审批」中核对全文，批准或退回。演示模式仅模拟发送。
        </p>
      </details>
      <details>
        <summary>如何让多个 Agent 协作？</summary>
        <p>
          给每个 Agent 单独开启任务协作。在任务中心按邮箱开启自动分类。通过
          task_list 查找待办，task_claim 认领后再处理。需要交接时用 task_release
          写下备注。
        </p>
      </details>
      <details>
        <summary>如何自动分派和跟进？</summary>
        <p>
          打开「智能自动化」，为一个邮箱设置来信条件、首位负责人和下一步。 Agent
          用 task_list 的 mine 查看分派给自己的任务，用 reminded
          查看需跟进的任务。 预设完成交接时，task_complete
          会将任务转给下一位，请核对返回的负责人。
        </p>
      </details>
      <details>
        <summary>手动配置模板</summary>
        <p>将路径改为本机绝对路径，通过客户端密钥存储注入 Agent 密钥。</p>
        <pre>{config}</pre>
        <CopyValue value={config} label="复制配置模板" />
      </details>
    </div>
  );
}

export function NewItem({
  api,
  boxes,
  kind,
  done,
  close,
}: {
  api: ConsoleApi;
  boxes: Mailbox[];
  kind: "boxes" | "agents" | "taskAgent";
  done: () => void;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const agent = kind !== "boxes";
  const taskAgent = kind === "taskAgent";
  const [canWrite, allowWrite] = useState(taskAgent);
  const [secret, setSecret] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      if (agent) {
        const grant = await api.change<{ key: string }>("agents", {
          name: data.get("name"),
          mailboxes: data.getAll("boxes"),
          scope: data.get("scope") === "files" ? "read" : data.get("scope"),
          outbound: data.get("outbound") ?? "none",
          tasks: data.has("tasks"),
          attachments: data.get("scope") === "files",
          days: Number(data.get("days")),
        });
        setSecret(grant.key);
      } else {
        await api.change("mailboxes", {
          address: data.get("address"),
          label: data.get("label"),
        });
        close();
      }
      done();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        secret
          ? "保存 Agent 密钥"
          : taskAgent
            ? "新建任务 Agent"
            : agent
              ? "新建 Agent"
              : "新建邮箱"
      }
      close={close}
    >
      {secret ? (
        <Connect secret={secret} />
      ) : (
        <form className="stack" onSubmit={submit}>
          {agent ? (
            <>
              <label>
                Agent 名称
                <input
                  name="name"
                  autoFocus
                  required
                  maxLength={60}
                  placeholder="例如 客服助手"
                />
              </label>
              <fieldset>
                <legend>授权邮箱</legend>
                {boxes.map((b) => (
                  <label key={b.address} className="check">
                    <input
                      type="checkbox"
                      name="boxes"
                      value={b.address}
                      defaultChecked={boxes.length === 1}
                    />
                    {b.address}
                  </label>
                ))}
              </fieldset>
              <div className="duo">
                <label>
                  读取权限
                  <select
                    name="scope"
                    defaultValue={taskAgent ? "read" : "headers"}
                    onChange={(e) => allowWrite(e.target.value !== "headers")}
                  >
                    <option value="headers">仅邮件头</option>
                    <option value="read">邮件头和正文</option>
                    <option value="files">正文和附件</option>
                  </select>
                </label>
                <label>
                  有效期
                  <select name="days">
                    {[7, 30, 90, 365].map((n) => (
                      <option key={n} value={n}>
                        {n} 天
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                发信权限
                <select
                  key={String(canWrite)}
                  name="outbound"
                  disabled={!canWrite}
                >
                  <option value="none">
                    {canWrite ? "关闭" : "仅邮件头无法拟稿"}
                  </option>
                  <option value="reply">仅提交回复</option>
                  <option value="compose">提交新邮件和回复</option>
                </select>
              </label>
              <label className="check">
                <input
                  key={String(canWrite)}
                  type="checkbox"
                  name="tasks"
                  defaultChecked={taskAgent && canWrite}
                  disabled={!canWrite}
                />
                允许认领、交接和完成任务{!canWrite && "（需读取正文）"}
              </label>
              <p>Agent 拟稿仍需逐封审批。最多授权 32 个邮箱。</p>
            </>
          ) : (
            <>
              <label>
                邮箱地址
                <input
                  name="address"
                  type="email"
                  autoFocus
                  required
                  placeholder="support@example.com"
                />
              </label>
              <label>
                显示名称
                <input name="label" maxLength={60} placeholder="客户支持" />
              </label>
              <p>
                创建后可在「管理邮箱」接入同名的已有账号。自有域名邮箱也可通过
                Cloudflare Email Routing 接收来信。
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="primary">
            {agent ? (
              <>
                <KeyRound />
                创建并生成密钥
              </>
            ) : (
              "创建邮箱"
            )}
          </button>
        </form>
      )}
    </Modal>
  );
}
