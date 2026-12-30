# 多邮箱聚合

V2.6 更新了 [Google 授权与断开流程](google.md)。持续同步的 Gmail 地址默认仅供人工查看，即使已有 Agent 密钥也受限。配置为符合条件的组织内部使用后才可重新启用该地址的 Agent 访问。部署时请核对[数据库迁移](deployment.md)。

一个管理员可以把 Gmail、Outlook、QQ 邮箱、网易 163 和原有的域名邮箱放在同一个收件箱里。每个地址独立设置负责人。不同地址收到同一封邮件时，两个会话各自保留已读、标签、归档和任务状态。

## 先用两个示例邮箱试一遍

运行 `node setup.mjs demo:unified`，打开[本地演示](http://127.0.0.1:8804/)，用 `.mailroom/preview-v24/admin-token` 里的令牌登录。这里使用虚构邮件，禁止连接真实账号。

1. 在 **统一收件箱** 搜索 `1056`。财务助手处理补开发票，售后助手处理变更送货时间。
2. 打开变更送货时间的来信，在正文下方点 **转交**，选择物流助手并确认。只有其他 Agent 具备该邮箱的任务权限，且任务未完成、没有待审回复时，才会显示转交按钮。返回列表即可看到更新后的负责人。未建任务的来信可以在会话里直接创建任务并分派。
3. 在侧栏「我的邮箱」旁点 **管理**，手机端从 **更多 → 管理邮箱** 进入。分别选择两个地址的默认负责人。修改只影响后续接收或导入的邮件，已有任务保持原负责人。

![跨邮箱查找订单和负责人](screenshots/unified.png)

[手机端统一收件箱](screenshots/unified-mobile.png) · [手机阅读与转交](screenshots/unified-reader.png) · [四种服务商的模拟接入与分派界面](screenshots/sources.png)

## 启用真实接入

使用独立的非演示实例。已有 V2.3 实例请先备份 D1，按[原部署方式](deployment.md)依次应用 `0008_sources.sql`、`0009_source_health.sql`，保留原数据库与管理员令牌，把收件检查的 Cron 更新为 `* * * * *`。连接已有邮箱无需修改 MX、转发规则或开启 Cloudflare Email Routing。

1. 生成一份独立的 32 字节随机密钥。仅在自己的终端执行下列命令，把结果保存在密码管理器中。
2. 本地开发时将需要的配置写入项目根目录的 `.dev.vars`，变量名见 [示例文件](../.dev.vars.example)。运行 `node setup.mjs dev`，从 [127.0.0.1](http://127.0.0.1:8797/) 打开控制台。登录令牌使用 `.mailroom/local/admin-token`。不要用 `localhost` 替换回调地址中的 IP。
3. 云端请把对应的值设为该实例的 [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。不要将真实值写进示例、前端代码、仓库或聊天记录。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| 变量 | 适用范围 |
| --- | --- |
| `MAILROOM_SOURCE_KEY` | 所有外部连接共用的本实例密钥，64 个十六进制字符。与 `ADMIN_TOKEN` 分开生成 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Gmail 持续只读同步 |
| `GOOGLE_MCP_CLIENT_ID`、`GOOGLE_MCP_CLIENT_SECRET` | 可选的 Gmail 临时访问，单独注册 AI Agent 客户端。可用 `npm run doctor:google` 检查公开工具 |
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

## 接入自检

1. 在 **邮箱管理 → 接入自检** 选择服务商。面板列出密钥格式、未配置的变量名、OAuth 回调地址和最近一次定时触发时间。按提示补充服务器配置，重启本机实例或更新 Worker 后点 **重新检查**。OAuth 回调请逐字比对协议、域名、端口和路径。配置检查不会请求服务商。
2. 填写主邮箱地址并授权。Gmail 和 Outlook 会核对主地址及只读收件请求，QQ 和 163 会用 IMAP 只读打开收件箱。授权失败时不会新建邮箱。想先验证权限再导入，请勾选 **先配置负责人，暂不同步**。
3. 在已连接的邮箱行选择 **自检 → 测试连接**。该操作允许在暂停时执行，不下载正文、不推进进度、不生成任务。服务商要求刷新令牌时会加密保存新令牌。测试成功表示此时能访问收件箱。验证投递和分派还需向测试地址发一封唯一主题的邮件，分别核对收件箱和获授权 Agent 的任务列表。
4. 面板会提示失效的默认负责人。检查 Agent 是否过期、已撤销或缺少该邮箱的正文读取和任务协作权限。已有负责人表示已分派，Agent 是否已读取任务要在对应客户端确认。

[查看手机端连接自检示例](screenshots/source-check.png)

### 命令行检查

本机运行 `npm run dev` 后在另一终端执行以下命令。检查本机时使用 `.mailroom/local/admin-token`，远程检查必须同时设置 `MAILROOM_URL` 和 `MAILROOM_ADMIN_TOKEN`。请通过受信任的环境注入管理令牌，不要把它交给 Agent。

```sh
npm run doctor
npm run doctor -- gmail
```

可指定 `gmail`、`outlook`、`qq` 或 `163`。未指定时检查至少一种服务商的服务端条件是否就绪，列出其他配置缺口。命令只请求管理员状态接口，不打印凭据或邮箱地址。返回非零退出码表示实例不可用、所选服务商未就绪、负责人失效、调度停滞或连接报错。未连接任何邮箱时，`server-ready` 仅表示可以尝试接入。

## 分给不同的 Agent

- 在 **Agent → 新建 Agent** 中勾选其负责的地址，授予正文读取和任务协作权限。一个地址可以授权多个 Agent，也可以让同一个 Agent 负责多个邮箱。密钥只交给对应的客户端。
- 在 **管理邮箱** 为每个地址设置一名默认负责人。匹配的[自动化规则](automation.md)若创建任务，按规则处理。其他来信可按原分类规则生成分类，由默认负责人处理。默认负责人失效时，未完成任务和后续任务进入待认领队列。
- 如需从首批历史邮件开始自动分派，接入时勾选 **先配置负责人，暂不同步**。在该邮箱行点 **新建任务 Agent**，核对邮箱、正文读取和任务协作权限，创建并保存密钥。选好默认负责人后点 **开始同步**。合并已有地址前请核对页面列出的授权，导入的历史邮件也会对有权限的 Agent 可见。
- 每封来信最多一个任务。列表显示最近更新且有有效负责人的在办任务，完整分工见会话中的各封邮件。执行端用 `mailbox_list` 列出获准地址，再对每个地址调用 `task_list`，传入 `view=mine`。外部 Agent 需要自行运行并读取任务。[Agent 接入](integration.md)

## 同步范围与故障处理

- 首次连接选择只接收后续来信、最近 7 天或最近 30 天，时间从授权时算起。默认连接或恢复后立即发起一批同步。后台每分钟检查到期邮箱，按等待时间选出最多 4 个，同时处理最多 2 个，每个邮箱每轮最多 5 条。积压时可点 **继续同步**。调度等待、网络延迟、服务商限流和 [Worker 资源上限](https://developers.cloudflare.com/workers/platform/limits/) 都会影响实际到达时间。
- 只导入收件箱。来源已读、删除、移动、标签不做双向同步。导入后按原收信时间展示，初始为本地未读。历史导入也可触发本地规则和任务，计时从导入时开始。同步不会发自动回执、投递 Webhook 或通过原账号发信。原有审批和发信白名单保持独立。
- 单封原始邮件上限 8 MiB，纯文本和 Markdown 合计上限 1,500,000 字节。超限会计入跳过数。附件按各地址的[保留设置与授权](inbound.md)处理。
- Gmail 使用[历史记录](https://developers.google.com/workspace/gmail/api/guides/sync)，Outlook 使用 [Graph 增量链接](https://learn.microsoft.com/en-us/graph/api/message-delta?view=graph-rest-1.0)，IMAP 使用 UID 与 UIDVALIDITY。每封邮件的导入记录与任务一起提交。整批成功才推进进度，重试时跳过已有记录。同一邮箱中原始内容完全一致的邮件只保存一次。
- Gmail 历史失效和 Outlook 增量链接过期会从已保存的窗口重新读取。云端单页超过批量上限时，保留余下的邮件标识与下一页位置。IMAP 每次缓存最多 100 个匹配 UID，新到邮件按上一轮检索的上界继续查找。UIDVALIDITY 改变后重新检索。
- 临时故障按 1、2、4、8、16、30 分钟逐次延后，最多等待 30 分钟后重新排队，成功后清零。手动 **重试** 可提前检查已恢复的服务。遇到 429、Gmail 配额限制或 503 返回的 `Retry-After` 时，支持秒数和 HTTP 日期，等待期间手动同步与连接测试都会受限。限流未指定等待时间时至少等 15 分钟。[Gmail 错误处理](https://developers.google.com/workspace/gmail/api/guides/handle-errors) · [Graph 限流说明](https://learn.microsoft.com/en-us/graph/throttling)
- 授权失效后会暂停。在 **自检 → 重新授权** 更新凭据会保留同步进度。原先手动暂停的连接会继续暂停。如果执行环境在处理中断，2 分钟的邮箱锁到期后即可继续。
- **断开** Outlook、QQ 或 163 会删除本地连接凭据并停止拉取，保留邮件、任务、去重记录和 Agent 授权。Gmail 须另行确认清理导入副本和关联授权。请同时核查服务商授权及已导出数据。[清理范围](google.md#断开和清理)

## 管理 API

只有管理员可访问以下接口。所有写操作均使用 JSON。OAuth 授权码和 IMAP 客户端授权码只在发起接入时提交。不要把含凭据的请求或回调地址查询串写入日志。

| 方法与路径 | 输入或结果 |
| --- | --- |
| `GET /v1/admin/sources` | 启用状态、公开客户端 ID、同步状态与计数、默认负责人映射。不返回授权码、刷新令牌或进度游标 |
| `GET /v1/admin/sources/diagnostics` | 接入密钥状态、各服务商缺失变量、回调、最近调度时间及待同步数、失效负责人所在邮箱 |
| `POST /v1/admin/sources/check` | 传 `mailbox`。返回 `{ok:true,checkedAt}` 或 `{ok:false,error}`。同步占用时返回 409，服务商冷却中返回 429 |
| `POST /v1/admin/sources/connect` | `mailbox`、`provider`、`days`、`code`。服务商取 `gmail`、`outlook`、`qq`、`163`。OAuth 另传 `verifier`。新连接可用 `defer: true` 暂缓导入。合并已有邮箱传 `existing: true`，重新授权还需 `reconnect: true` |
| `POST /v1/admin/sources/owner` | `mailbox` 和 `agent`。传 Agent ID 或用 `null` 清除默认负责人 |
| `POST /v1/admin/sources/remove-google` | 确认地址与旧版副本数后清理，参见 [Google 指南](google.md)。Gmail 的组织内部使用声明通过 `connect` 的 `internalDomain` 字段传入 |
| `POST /v1/admin/sources/{sync,pause,resume,disconnect}` | `mailbox`。同步操作返回成功表示已受理，完成情况在连接列表查看 |
| `GET /v1/threads?mailbox=*` | 跨邮箱列表，支持原有文件夹、标签、搜索及分页。每行返回 `mailbox` 和可空的 `ownerName` |
| `GET /v1/threads/latest?mailbox=*` | 跨邮箱收件、草稿、任务变化标识 |

同步状态中的 `attempted`、`synced`、`due`、`retryAfter` 分别是最近尝试、最近成功、可再次调度、服务商限制截止的时间戳，单位为毫秒。`failures` 是连续失败次数。暂停期间不拉取新的邮件，原有任务和定时跟进不受影响。TypeScript 客户端提供 `sources()`、`sourceDiagnostics()` 与 `checkSource(mailbox)`。

详情、标记、审批、任务和 Agent 的读取接口都要传具体邮箱地址。通配符只在管理员的两个列表查询中生效。
