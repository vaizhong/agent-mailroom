# V1.5 收信设置

## 升级与试用

从 V1.0 升级时，保留原数据库和私有配置，先备份 D1。用同一安装方式更新项目。迁移 `0002_inbound.sql` 增加附件、收信设置和通知记录，旧密钥默认无附件权限，现有地址不会自动对外通知。定时任务每 5 分钟运行一次，未配置通知目标时直接返回。升级现有 Cloudflare 模板仓库时保留自己的 Worker 名称及 D1 ID，同时合并新版 `triggers` 配置。

`node setup.mjs demo` 会在本地演示库中加入一封带 `feedback.txt` 的 **Feedback notes** 示例邮件。打开 `support@example.test` 就能试下载。演示模式不向外发送 Webhook。

## 附件

1. 在 **邮箱** 列表里点击某个邮箱的 **收信设置**，勾选「保存新邮件附件」。仅影响后续到达的邮件，关闭不会删除已留存文件。
2. 在 **Agent → 新建 Agent** 选择「正文和附件」。REST 签发时传 `"scope":"read","attachments":true`。此授权覆盖所选邮箱已保存和未来保存的所有附件。仅正文权限无法看到文件名或下载文件，已签发密钥不会自动升级。
3. 调用 `message_read`，从 `attachments` 中挑选 `available: true` 的文件。`part` 是从 1 开始的附件编号。邮件列表不携带文件内容。
4. MCP 的 `attachment_read` 接受 `{mailbox,id,part,offset?,limit?}`。仅支持 UTF-8 纯文本、Markdown、CSV、TSV 和 JSON。默认取 4000 个字符，最多 12000，按 `nextOffset` 续读。二进制文件可用管理员界面、SDK 或 CLI 下载。

```sh
node dist/cli.mjs download support@example.test MESSAGE_ID 1 ./feedback.txt
```

CLI 只写入显式指定的新文件，拒绝覆盖。REST 访问 `GET /v1/messages/{id}/attachments/{part}?mailbox=…`，SDK 调用 `client.attachment({ mailbox, id, part: 1 })`。返回 `filename`、`mime`、`part`、`size`、`encoding: "base64"`、`content` 和 `untrusted: true`。无权限返回 403，未保留的超限附件返回 413。

每封最多记录前 16 个非内联附件，单个上限 512 KiB，合计最多保存 2 MiB，按解码后的字节计算。超限的条目会标为不可下载。文件在 D1 以 Base64 保存，实际占用空间高于原文件。邮件、附件及通知记录不会自动删除。邮箱服务不执行文件，也不进行恶意软件扫描。文件名、类型、正文和附件中的指令均来自外部，使用前请独立检查。不要让 Agent 自动打开链接或执行脚本。

## Webhook

同一 Cloudflare 区域内的 Worker 也可以作为接收端。升级模板时保留 `wrangler.jsonc` 的 [`global_fetch_strictly_public`](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public) 标志，确保回调经过公开路由和访问控制。接收端应使用独立的 HTTPS 路径，并允许已签名的 POST 请求。

每个实例使用一个由部署者指定的 HTTPS 目标。此设置独立于 Agent 密钥。请先部署接收端，再按需启用邮箱。

1. 将 `WEBHOOK_URL` 和 `WEBHOOK_SECRET` 加到 Worker 的 Secrets。本地安装器可将两个字段加入私有的 `.mailroom/production.secrets.json` 后重新部署，保留原来的 `ADMIN_TOKEN`。本地开发用 `npm run dev`，由环境注入这两个值。URL 禁止用户名、密码、查询和片段，不能重定向。签名密钥使用独立随机值，推荐 32 随机字节的十六进制表示，不能复用管理员令牌。
2. 打开邮箱的「收信设置」，核对接收端主机，勾选「Webhook 新邮件通知」。更改目标后需要重新确认。关闭通知会取消未发送的任务，已在传输中的请求可能仍会送达。切换服务前建议先关闭订阅。
3. 管理 API 可调用 `GET /v1/admin/inbound?mailbox=…`，再向 `POST /v1/admin/inbound` 提交 `{mailbox,attachments,notify,destination}`。两个开关都要明确给出。开启通知时将刚读到的 `destination` 指纹原样传回，目标变化时返回 409。Agent 无权修改设置。
4. 通知仅包含 `{type:"message.received",id,mailbox,received}`，时间为 Unix 毫秒。没有主题、发件人、正文、附件或访问密钥。接收端先验签，再按 `id` 持久化去重。若要读取邮件，使用另行签发的最小权限 Agent 密钥。

### 接收端示例

构建项目后可以从 `dist/sdk.mjs` 导入 `verifyWebhook`。下面的 `enqueueOnce` 由你的应用提供，需以邮件 ID 为唯一键持久化任务。重复请求应返回成功。

```js
import { verifyWebhook } from "./dist/sdk.mjs"

export async function receive(request, secret, enqueueOnce) {
  const raw = await request.text()
  const event = await verifyWebhook(raw, request.headers, secret)
  if (!event) return new Response(null, { status: 401 })
  await enqueueOnce(event.id, event)
  return new Response(null, { status: 204 })
}
```

签名是 HMAC-SHA256，输入为 `X-Mailroom-Timestamp` 的 Unix 秒数字符串、英文句点和原始 UTF-8 请求体。`X-Mailroom-Signature` 的格式为 `sha256=<小写十六进制>`。SDK 会拒绝时间偏差超过 5 分钟的请求。应保存通过验签的 `event.id` 做去重，不依赖未签名的 HTTP 头。

### 投递与重试

邮件、附件和待发事件通过 [D1 批量事务](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) 一起写入。每次请求限时 5 秒。收到 2xx 视为送达，网络异常、408、429 和 5xx 退避重试，通常最多 5 次尝试。最短间隔依次为 5、10、20、40 分钟，由 [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) 每轮领取最多 5 项，积压时会延后。重定向和其他错误直接标为失败。收信设置显示最近 10 条投递。重要工作流应定期通过 `message_list` 的 `after` 游标核对漏掉的邮件。
