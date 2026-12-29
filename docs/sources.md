# V2.4 多邮箱聚合预览

一个管理员可以把 Gmail、Outlook、QQ 邮箱、网易 163 和原有的域名邮箱放在同一个收件箱里。每个地址独立设置负责人。不同地址收到同一封邮件时，两个会话各自保留已读、标签、归档和任务状态。

## 先用两个示例邮箱试一遍

运行 `node setup.mjs demo:unified`，打开[本地演示](http://127.0.0.1:8804/)，用 `.mailroom/preview-v24/admin-token` 里的令牌登录。这里使用虚构邮件，禁止连接真实账号。

1. 在 **统一收件箱** 搜索 `1056`。财务助手处理补开发票，售后助手处理变更送货时间。
2. 打开变更送货时间的来信，在正文下方点 **转交**，选择物流助手并确认。只有其他 Agent 具备该邮箱的任务权限，且任务未完成、没有待审回复时，才会显示转交按钮。返回列表即可看到更新后的负责人。未建任务的来信可以在会话里直接创建任务并分派。
3. 在侧栏「我的邮箱」旁点 **管理**，手机端从 **更多 → 管理邮箱** 进入。分别选择两个地址的默认负责人。修改只影响后续接收或导入的邮件，已有任务保持原负责人。

![跨邮箱查找订单和负责人](screenshots/unified.png)

[手机端统一收件箱](screenshots/unified-mobile.png) · [手机阅读与转交](screenshots/unified-reader.png) · [四种服务商的模拟接入与分派界面](screenshots/sources.png)

## 启用真实接入

使用独立的非演示实例。已有 V2.3 实例请先备份 D1，按[原部署方式](deployment.md)应用 `0008_sources.sql`，保留原数据库、管理员令牌和定时触发器。连接已有邮箱无需修改 MX、转发规则或开启 Cloudflare Email Routing。

1. 生成一份独立的 32 字节随机密钥。仅在自己的终端执行下列命令，把结果保存在密码管理器中。
2. 本地开发时将需要的配置写入项目根目录的 `.dev.vars`，变量名见 [示例文件](../.dev.vars.example)。运行 `node setup.mjs dev`，从 [127.0.0.1](http://127.0.0.1:8797/) 打开控制台。登录令牌使用 `.mailroom/local/admin-token`。不要用 `localhost` 替换回调地址中的 IP。
3. 云端请把对应的值设为该实例的 [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。不要将真实值写进示例、前端代码、仓库或聊天记录。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| 变量 | 适用范围 |
| --- | --- |
| `MAILROOM_SOURCE_KEY` | 所有外部连接共用的本实例密钥，64 个十六进制字符。与 `ADMIN_TOKEN` 分开生成 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 接入 Gmail 时设置 |
| `MICROSOFT_CLIENT_ID`、`MICROSOFT_CLIENT_SECRET` | 接入 Outlook 时设置 |

未配置接入密钥时，现有域名邮箱、统一视图和任务分派仍可用。密钥用于加密保存刷新令牌和客户端授权码。备份 D1 时单独保管密钥。更换密钥后，旧连接需要重新授权。

### Gmail 和 Outlook

用 Web 应用的授权码流程注册客户端，允许控制台弹出授权窗口。回调地址是控制台完整来源加 `/oauth`，例如 `https://mailroom.example.org/oauth`。本机默认使用 `http://127.0.0.1:8797/oauth`。地址、端口和路径要与打开控制台时一致，末尾不加斜线。保留 [Worker 静态资源的 HTML 路由](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/)，让 `/oauth` 能打开授权结果页。

- **Gmail** 在 Google Cloud 启用 Gmail API，配置同意屏幕、测试用户和 Web 客户端。请求 `https://www.googleapis.com/auth/gmail.readonly` 和离线访问。面向外部用户上线前，请核对受限权限的验证要求。[Google Web 授权流程](https://developers.google.com/identity/protocols/oauth2/web-server) · [Gmail 权限说明](https://developers.google.com/workspace/gmail/api/auth/scopes)
- **Outlook** 在 Microsoft Entra 注册 Web 应用，选择包含目标账号类型的多租户配置。连接器使用 `common` 端点和委派权限 `User.Read`、`Mail.Read`、`offline_access`。组织策略可能要求管理员同意。使用 HTTP 的 `127.0.0.1` 回调时须按微软说明在应用清单中登记。[微软授权流程](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) · [回调地址限制](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url)

在 **管理邮箱 → 接入已有邮箱** 选择服务商，填写主邮箱地址。授权返回后服务端核对账号，地址不匹配时不会创建连接。当前每次授权接入一个主邮箱。

### QQ 邮箱和网易 163

在原邮箱的网页设置中开启 IMAP，完成服务商要求的身份验证，生成客户端授权码。只在自己的控制台中填写授权码，请勿填写邮箱登录密码。[QQ 邮箱帮助](https://service.mail.qq.com/) · [网易邮箱帮助](https://help.mail.163.com/)

| 服务商 | 支持的地址域 | 固定 TLS 目标 |
| --- | --- | --- |
| QQ 邮箱 | `qq.com`、`foxmail.com`、`vip.qq.com` | `imap.qq.com:993` |
| 网易 163 | `163.com` | `imap.163.com:993` |

运行实例须能连接对应的 [TLS 套接字](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)。连接器通过 `EXAMINE INBOX` 和 `BODY.PEEK[]` 只读获取邮件，不向原邮箱写已读状态。[IMAP 协议](https://www.rfc-editor.org/rfc/rfc9051.html)

## 分给不同的 Agent

- 在 **Agent → 新建 Agent** 中勾选其负责的地址，授予正文读取和任务协作权限。一个地址可以授权多个 Agent，也可以让同一个 Agent 负责多个邮箱。密钥只交给对应的客户端。
- 在 **管理邮箱** 为每个地址设置一名默认负责人。匹配的[自动化规则](automation.md)若创建任务，按规则处理。其他来信可按原分类规则生成分类，由默认负责人处理。默认负责人失效时，未完成任务和后续任务进入待认领队列。
- 如需从首批历史邮件开始自动分派，接入时勾选 **先配置负责人，暂不同步**。在该邮箱行点 **新建任务 Agent**，核对邮箱、正文读取和任务协作权限，创建并保存密钥。选好默认负责人后点 **开始同步**。合并已有地址前请核对页面列出的授权，导入的历史邮件也会对有权限的 Agent 可见。
- 每封来信最多一个任务。列表显示最近更新且有有效负责人的在办任务，完整分工见会话中的各封邮件。执行端用 `mailbox_list` 列出获准地址，再对每个地址调用 `task_list`，传入 `view=mine`。外部 Agent 需要自行运行并读取任务。[Agent 接入](integration.md)

## 同步范围与故障处理

- 首次连接选择只接收后续来信、最近 7 天或最近 30 天，时间从授权时算起。默认连接或恢复后立即发起一批同步。后台每 5 分钟检查一次，每轮最多处理两个到期邮箱，每个邮箱每批最多 5 条。积压时可点 **继续同步**。这是分批轮询，邮箱较多时每个地址的间隔会变长。
- 只导入收件箱。来源已读、删除、移动、标签不做双向同步。导入后按原收信时间展示，初始为本地未读。历史导入也可触发本地规则和任务，计时从导入时开始。同步不会发自动回执、投递 Webhook 或通过原账号发信。原有审批和发信白名单保持独立。
- 单封原始邮件上限 8 MiB，纯文本和 Markdown 合计上限 1,500,000 字节。超限会计入跳过数。附件按各地址的[保留设置与授权](inbound.md)处理。
- Gmail 使用[历史记录](https://developers.google.com/workspace/gmail/api/guides/sync)，Outlook 使用 [Graph 增量链接](https://learn.microsoft.com/en-us/graph/api/message-delta?view=graph-rest-1.0)，IMAP 使用 UID 与 UIDVALIDITY。每封邮件的导入记录与任务一起提交。整批成功才推进进度，重试时跳过已有记录。同一邮箱中原始内容完全一致的邮件只保存一次。
- 暂时不可用时将在后续轮次重试。遇到限流时，若响应给出 `Retry-After` 秒数就按该时间延后，否则延后 15 分钟。[Gmail 错误处理](https://developers.google.com/workspace/gmail/api/guides/handle-errors) · [Graph 限流说明](https://learn.microsoft.com/en-us/graph/throttling)
- 授权失效后会暂停。**重新授权** 保留同步进度。**断开** 删除本地连接凭据并停止拉取，保留邮件、任务、去重记录和 Agent 授权。需要停止 Agent 访问时请另行撤销密钥，并到原服务商撤销相应授权。

## 管理 API

只有管理员可访问以下接口。所有写操作均使用 JSON。OAuth 授权码和 IMAP 客户端授权码只在发起接入时提交。不要把含凭据的请求或回调地址查询串写入日志。

| 方法与路径 | 输入或结果 |
| --- | --- |
| `GET /v1/admin/sources` | 启用状态、公开客户端 ID、同步状态与计数、默认负责人映射。不返回授权码、刷新令牌或进度游标 |
| `POST /v1/admin/sources/connect` | `mailbox`、`provider`、`days`、`code`。服务商取 `gmail`、`outlook`、`qq`、`163`。OAuth 另传 `verifier`。新连接可用 `defer: true` 暂缓导入。合并已有邮箱传 `existing: true`，重新授权还需 `reconnect: true` |
| `POST /v1/admin/sources/owner` | `mailbox` 和 `agent`。传 Agent ID 或用 `null` 清除默认负责人 |
| `POST /v1/admin/sources/{sync,pause,resume,disconnect}` | `mailbox`。同步操作返回成功表示已受理，完成情况在连接列表查看 |
| `GET /v1/threads?mailbox=*` | 跨邮箱列表，支持原有文件夹、标签、搜索及分页。每行返回 `mailbox` 和可空的 `ownerName` |
| `GET /v1/threads/latest?mailbox=*` | 跨邮箱收件、草稿、任务变化标识 |

详情、标记、审批、任务和 Agent 的读取接口都要传具体邮箱地址。通配符只在管理员的两个列表查询中生效。
