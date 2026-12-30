# Gmail 接入与数据清理

V2.6 将持续同步和临时访问分开。两种入口都在 **管理邮箱**。请在独立的非演示实例中配置，先使用自己的测试账号。

| 目的 | 入口与凭据 | 读取和写入范围 |
| --- | --- | --- |
| 人工日常收信 | 接入已有邮箱 → Gmail · `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET` | Gmail API 只读收件箱。刷新令牌加密存入 D1，导入正文和按需保存的附件留在实例内。默认隔离该地址的 Agent 访问。 |
| 临时检索、核对或拟稿 | Gmail 临时访问 · `GOOGLE_MCP_CLIENT_ID` 和 `GOOGLE_MCP_CLIENT_SECRET` | 独立的 Google 官方 MCP 客户端。管理员主动搜索、读会话，也可以额外授权创建 Gmail 草稿。不会新建本地邮箱或同步数据。 |

## 配置临时访问

1. 按 [Gmail MCP 服务配置指南](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) 启用 Gmail API 和 Gmail MCP，配置同意屏幕与测试用户。为临时访问单独建立 Web 应用 OAuth 客户端，选中 **Use this client for an AI-powered agent**。不可与持续同步共用客户端 ID。
2. 填写实际控制台来源加 `/oauth` 作为授权回调。本机默认是 `http://127.0.0.1:8797/oauth`。在云端使用控制台自身的 HTTPS 地址。路径末尾不加斜线。API 与静态控制台要使用相同的来源。
3. 在本机 `.dev.vars` 或对应 Worker 的 Secrets 中设置独立的 `MAILROOM_SOURCE_KEY` 和上表第二行的两个变量。密钥格式及本机启动步骤见[接入已有邮箱](sources.md#启用真实接入)。切勿把密钥填入前端、工单或版本库。
4. 运行 `npm run doctor:google` 检查 Google 的公开工具列表。它只核对四个工具及输入字段，不携带令牌。**接入自检** 另行检查本实例的配置是否齐全。两者都无法验证真实账号权限。
5. 在 **Gmail 临时访问** 输入主邮箱地址，允许弹出授权窗口。默认请求 `openid`、`email` 和 `gmail.readonly`。只在勾选创建草稿后额外申请 `gmail.drafts.create`。服务端核对 Google 返回的已验证地址与权限。拒绝授权或项目无法申请该权限时停止，不改用范围更大的发信权限。[创建草稿的可用权限](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_draft) · [Google 的权限清单](https://gmail.googleapis.com/$discovery/rest?version=v1)

首次请求或增加权限时，在 Google 弹窗核对账号、应用和权限。再次访问时，Google 可能直接返回。以控制台出现搜索框为准。等待窗口为 10 分钟。若关闭了弹窗，可在控制台选择 **取消等待**，再重新授权。旧窗口无法完成新会话。请勿发送授权码或将回调链接分享给他人。

### 测试一次会话

从独立测试地址发一封唯一主题的邮件，在面板用 `subject:"TEST-123"` 一类查询搜索。每次最多返回 8 个会话，结果受服务商过滤策略影响。打开目标会话，核对发件人、主体和后续来信。Google 要求再次确认时，可选择仅允许本次或拒绝，界面不代替用户授予永久权限。[Google 交互确认协议](https://developers.google.com/workspace/guides/mcp-elicitation)

- 先验证只读模式没有创建按钮。结束会话，再单独授权拟稿。收件人来自最新邮件的发件地址，须手动核对。该工具未提供完整的原始 Reply-To 头，有指定回复地址、别名或多人收件时，应直接到 Gmail 处理。
- 创建前会重新获取会话。最新邮件、发件人或主题已变，已发送、疑似垃圾邮件、正文冲突等情况会阻止创建。[读取会话](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/get_thread) 不会返回草稿，系统会单独分页核对[草稿元数据](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_drafts)，每页 50 条，最多 4 页。同会话已有草稿、内容被隐藏或未能核对完整列表时不创建。
- 打开 Gmail 草稿箱核对主题、收件人、引用关系和正文。临时入口只创建原会话草稿，不覆盖原稿、不发送、不将本地会话自动登记为已回复。两个客户端之间没有分布式锁。若超时或不确定，先到 Gmail 查看结果。实际发出后如需更新本地记录，请在相应会话中手工登记。
- 加密的临时凭据只保留在当前面板的内存中，有效期最多 15 分钟。Google 确认请求有效期 2 分钟，并绑定本次操作。关闭面板会释放本地内容，已签发的临时票据到期失效。该入口不申请离线刷新权限，不向 D1 写入会话、邮件正文或凭据。关闭面板不撤销 Google 侧的授权，也不会移除 Gmail 里的草稿。

## 持续同步和 Agent 授权

[持续同步](sources.md)用独立的普通 Web 客户端和离线只读权限。处于外部测试状态的 OAuth 应用请求这类权限时，刷新令牌通常在 7 天后过期。[Google OAuth 令牌到期说明](https://developers.google.com/identity/protocols/oauth2/)

- 升级后，现有 Gmail 连接和遗留 Gmail 导入记录默认仅供人工使用。限制覆盖同一地址下的混合来源、历史密钥和新授权。仍可在控制台阅读和搜索。接收新邮件时不执行该邮箱的自动分类、任务分派或模板回复。请检查其他地址和既有计划任务。
- 若组织已符合 Google 的内部使用条件，且 Workspace 超级管理员已在 Google 侧完成项目确认，管理员可在连接或重新授权时确认组织域名及数据处理范围。接口字段为 `internalDomain`，值须完全匹配邮箱域名。个人 Gmail 和 Googlemail 域不接受该声明。服务器记录管理员声明和授权状态，无法代替 Google 验证资格。恢复前请核对该地址的旧授权、自动化和实际 Agent 运行位置。
- 检测到凭据失效后暂停接入并禁用该地址的 Agent 访问。测试账号过期和用户撤权都可能导致授权失败。若仍有合法访问需求，须重新授权并重新核对内部使用条件。用户确实撤权时应及时清理，不能一直保留副本等待授权。
- Google 正在调整适用的 Workspace Agent 访问方式。上线前请核对[官方执行说明](https://developers.google.com/workspace/gmail/api/guides/quotas?hl=en)、[内部使用条件](https://developers.google.com/workspace/guides/quota-dashboard)和[附加条款](https://workspace.google.com/terms/ai-tools/)。单独自托管或启用项目自己的 MCP 服务都无法证明适用例外。此版本未取得任何 Google 合规认证。

## 断开和清理

**操作不可撤回。** 在管理邮箱中核对地址及历史导入数量。若旧版本无法判断一封邮件是否还有独立来源，请先逐项核对，确认后才清理。同步或发信正在执行时等待其完成。其他地址和可识别的独立来源副本保留。

- `POST /v1/admin/sources/remove-google` 需要 `mailbox`、完全相同的 `confirm` 及数字 `legacy`，后者取自邮箱的 `legacyGoogle` 数量，无遗留记录填 0。并发变化返回 409。普通 `disconnect` 不处理当前 Gmail 连接。
- 清理本地 Google 连接及导入记录、对应邮件、附件、关联任务、回复版本和不再关联其他邮件的标记，撤回该地址的 Agent 授权和默认分派。保留邮箱实体和必要的操作记录。不会改动 Google 原件、其他服务商的连接、备份或已经交给其他应用的数据。
- 在 Google 侧另行撤销对应项目授权，并核查备份、日志、用户导出、Agent 缓存、外部任务与其他派生副本。不要在日志中保存授权回调参数、请求正文、会话票据或 Google 响应。服务商撤权与应用侧检测存在时间差，收到删除请求时应主动处理。
