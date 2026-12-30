# 发信与人工审批

V2.6 新增[会话变化复核、版本记录和待回复检查](trusted-collaboration.md)。当前发送链路不支持附加文件。需要发送发票等文件时，在原邮箱确认附件并发送，随后手动登记，避免同一封信在两边重复回复。

V2.3 保留本页的逐封拟稿审批。独立的[模板回复](automation.md)由管理员预先确认收件人、主题和全文。管理员的发信列表中，系统回复的 `agent` 和 `approved` 为空，`automation` 为规则名。这些记录不允许 Agent 查看或重试。人工拟稿时 `automation` 为空。

## 本机试用

在独立的项目副本安装依赖（`npm ci`），运行 `node scripts/start.mjs --demo --preview`。打开 [本地控制台](http://127.0.0.1:8800/)，用 `.mailroom/preview-v2/admin-token` 登录。预览使用自己的本地数据库，模拟模式不会请求 Resend。首次启动会生成两封待审邮件，重启保留处理结果。

1. 在「发信审批」打开回复，展开原邮件，核对原发件人与实际收件人，点击「批准模拟发送」并确认。
2. 打开另一封新邮件，点「退回」并填写修改意见。在「处理记录」核对结果。
3. 要让自己的 Agent 拟稿，在「Agent → 新建 Agent」中勾选 `support@example.test`，选择正文读取权限，再选择「仅提交回复」或「提交新邮件和回复」。按[接入参考](integration.md)配置本机 URL 和刚签发的密钥。预览地址使用端口 8800。

## 权限和内容

- 签发接口 `POST /v1/admin/agents` 新增 `outbound`。默认 `none`。`reply` 允许回复，`compose` 同时允许新邮件和回复。两者均要求 `scope: "read"`，附件权限独立。每个 Agent 只能查看、撤回自己的待审稿及查询自己的历史。
- 单收件人、纯文本，正文最多 30,000 个 UTF-16 单元，主题最多 512 个。使用常规 ASCII 邮箱地址。暂不支持 HTML、附件、抄送或群发。发件人固定为已授权的邮箱地址。
- 回复前读取原邮件并检查 `canReply`。回复仅指定同一邮箱的邮件 ID。服务端优先选择唯一的 `Reply-To`，没有该字段时使用唯一的 `From`。无法确定地址或缺少有效 `Message-ID` 时返回 422。主题保留或添加 `Re:`，服务端设置 `In-Reply-To` 和 `References`。[Resend 回复说明](https://resend.com/docs/dashboard/receiving/reply-to-emails)
- 审批人必须核对实际地址、内容与业务授权。可单独修改正文并保存新版本，收件地址和主题保持锁定。也可退回后让 Agent 按意见使用新的 `requestId` 重新提交。批准请求不能修改稿件。撤权、过期或移除邮箱授权将阻止尚未开始的发送。已交给服务商的请求无法撤回。

## Agent 接口

| MCP | SDK | REST | CLI |
| --- | --- | --- | --- |
| `message_compose` | `compose(input)` | `POST /v1/outbox` | `compose new.json` |
| `message_reply` | `reply(input)` | `POST /v1/outbox` | `reply response.json` |
| `outbox_list` | `outbox({view,before})` | `GET /v1/outbox` | `outbox` |
| `outbox_get` | `draft(id)` | `GET /v1/outbox/{id}` | `draft <id>` |
| `outbox_cancel` | `cancel(id,revision)` | `POST /v1/outbox/{id}/cancel` | `cancel <id> <revision>` |

CLI 用 `node dist/cli.mjs` 加表中参数。REST 使用 Bearer Agent 密钥和 JSON。撤回时提交 `{"revision":"当前版本"}`。列表支持 `view=pending|history|all`，按提交顺序倒序，每页最多 25 条，下一页传 `before=next`。`pending` 是当前可处理总数。CLI 的列表命令返回第一页。

新邮件输入示例

```json
{
  "mailbox": "support@example.test",
  "requestId": "case-72-intro-v1",
  "to": "alex@example.test",
  "subject": "Meeting time",
  "text": "Would Friday at 10 AM UTC work for you?"
}
```

回复输入示例（将占位符替换为 64 位的 Mailroom 邮件 ID）

```json
{
  "mailbox": "support@example.test",
  "requestId": "case-72-reply-v1",
  "replyToId": "<message.id>",
  "text": "Friday at 10 AM UTC works for us."
}
```

`requestId` 在同一 Agent 内唯一，长度 1–96，只接受英文字母、数字、点、下划线和短横线。网络中断重提同一内容时必须复用该值，返回原记录及当前状态。换内容复用会返回 409。提交只产生待审稿。

## 独立 Worker 的真实发送配置

先备份目标 D1 并核对 Worker 和数据库归属。按[部署说明](deployment.md)应用 `0003_outbox.sql`，已有密钥保持 `none`，历史邮件缺少原始会话信息时仅可阅读。无需变更现有邮箱路由或 MX。开源包不包含任何实际凭据。

在 Resend 验证专用发件域名，创建仅限该域的发信密钥。只在目标 Worker 配置以下两项。[Resend 发信接口](https://resend.com/docs/api-reference/emails/send-email)

| 名称 | 内容 |
| --- | --- |
| `RESEND_API_KEY` | Worker Secret，独立的 Resend 发信密钥 |
| `OUTBOUND_FROM` | 允许的完整发件地址，多个用半角逗号分隔，例如 `support@your-domain.example`。不支持通配符 |

正式实例不要设置 `MAILROOM_DEMO`。缺少密钥或地址未获准时仍可审阅和退回，但批准按钮禁用。只把管理员令牌交给可信审批人。控制台用 `GET /v1/admin/outbox` 和 `GET /v1/admin/outbox/{id}` 读取全部稿件。决定通过 `POST /v1/admin/outbox/{id}/{approve|reject|retry}` 提交。批准或重试需当前 `revision` 与 `mode`，退回需 `revision` 与 1–500 字的 `reason`。409 时重新查看详情。管理员令牌就是审批权限，服务无法识别持有人是否为人类。

## 对账与重试

`pending` 待审，`inactive` 授权失效，`cancelled` 已撤回，`rejected` 已退回，`simulated` 仅本地模拟。`sending` 表示已开始处理。`sent` 代表 Resend 已返回接收 ID，送达情况须在服务商处核实。

`failed` 表示请求失败。超时、服务端错误、无法确认响应或超过 60 秒未完成的发送标记为 `unknown`。先核对服务商记录，避免重新创建草稿。系统不会后台补发。仅当 `retryable=true` 时，管理员可在首次批准后 23 小时内再次确认相同稿件，复用同一个 `Idempotency-Key`。Resend 的幂等记录保留 24 小时。重试期间保持同一个服务商账户。[Resend 幂等规则](https://resend.com/docs/dashboard/emails/idempotency-keys)

D1 保留稿件全文、审批意见、发送结果和审计记录。访问记录可按稿件 ID 关联，审批人统一记为 `admin`。自行设置保留及清理策略。
