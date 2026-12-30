# 部署与维护

## 本地安装器

1. 安装 Node.js 22.18+ 与 npm。运行 `node setup.mjs deploy:check` 验证依赖、D1 迁移、前端资源和 Worker 打包。预演仅写本地 `dist/`。可用 `node setup.mjs demo` 测试邮件处理。
2. 确认 Wrangler 要使用的账号。双击 `deploy-cloudflare.cmd` 或运行 `node setup.mjs deploy`。首次需要在浏览器完成 Cloudflare 授权，选择允许新建 Worker 与 D1 的账号。首次使用 workers.dev 可能需要先在面板开通子域名。
3. 安装器生成 `agent-mailroom-<随机后缀>` 和同名前缀的 D1。配置保存在 `.mailroom/cloud.json`，令牌保存在 `.mailroom/production.secrets.json`。管理员登录只填 JSON 中的 `ADMIN_TOKEN` 值。两个文件都应私下备份，不能提交。
4. 打开部署输出中的 Worker 地址。先检查 `/v1/health`，再登录控制台创建一个新邮箱。升级时从原目录重跑同一部署命令并使用同一账号。不要把其他服务的配置复制到本目录。

如果创建 D1 后中断，先核对本地 `cloud.json` 与 Cloudflare 面板中的新数据库。如果配置没有写回，仅在确认新数据库身份后，补回 `d1_databases` 项中的 `binding`（DB）、`database_name` 和 `database_id` 再重跑。请勿使用现有业务库。生产迁移前先备份。参阅 [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)。

## 升级到 V2.6.0-rc.1

1. 记录原版本、D1 绑定和密钥，暂停相关写入并备份。先在副本验证。V2.4.0、V2.5.0 已包含 0009，较早版本先依次完成前置迁移。保留每分钟一次的 Cron。
2. 依次应用 `0010_review.sql`、`0011_google.sql`，同步更新 Worker 与静态控制台。第一项新增审批记录、会话检查和正文冲突标识，并从历史人工发件回填回复状态。第二项将现有 Gmail 导入设为人工访问，保留邮件及原授权记录。升级期间禁止旧 Worker 继续处理新邮件和审批。
3. 检查 `/v1/health`，核对邮件数量、待审列表、待回复筛选、已发送记录以及旧密钥的有效范围。对有后续来信的旧稿执行复核。确认默认权限后再恢复写入。旧版程序无法识别新授权限制和审批记录，回退需恢复与程序匹配的数据快照，并核查期间实际投递情况。
4. [Gmail 临时访问](google.md) 是可选功能，使用独立客户端。新配置请勿覆盖原持续同步密钥。[可信协作验收步骤](trusted-collaboration.md)

## 升级到 V2.5.0

从 V2.4.0 升级时，沿用当前 Worker、D1 绑定、密钥及每分钟的 Cron。按原安装方式重新构建并部署控制台，无需新建邮箱或迁移数据。访问 `/v1/health` 核对版本 `2.5.0`，并检查登录页的语言选择器和 `/oauth` 回调页面。官网可[单独部署](../apps/site/README.md#部署到-cloudflare-workers)，无需提供邮箱凭据。

## 从 V2.3 升级多邮箱功能

1. 备份 D1，在副本上预演升级。保留当前实例、D1 绑定和 Secrets，尤其是加密已有连接的 `MAILROOM_SOURCE_KEY`。
2. V2.3 依次执行 `0008_sources.sql` 和 `0009_source_health.sql`。V2.4 预览版已有 0008，只需新增 0009。迁移保留连接和进度，记录最近尝试、连续失败、服务商冷却时间和调度时间。
3. 合并 `wrangler.jsonc` 中的 `triggers.crons`，把旧的 `*/5 * * * *` 替换为 `* * * * *`。安装器会同步这一设置。只保留一条 Mailroom 触发器。收件同步每分钟检查，定时任务与通知重试仍每 5 分钟检查一次。
4. 确认 `/v1/health` 返回当前安装版本，核对原邮件、Agent 权限与定时任务。启用外部连接时，用[接入自检](sources.md#接入自检)查看最近触发时间。选择一个测试邮箱验证授权和收件，不要用生产客户来信试发回执。

## 从更早版本升级

先导出目标实例的 D1 并记录当前 Worker 版本，在副本验证后再升级。保留 D1 绑定、原有 Secrets 和发件白名单，按上文更新触发器。V2.2 需应用 `0007_automation.sql`，V2.0 或 V2.1 分别从 0004 或 0005 顺序执行到 0007。迁移会复制和重建发信表，升级前请核对容量，安排低流量窗口。安装器和按钮部署都在上传前应用待执行迁移。

处理完上述迁移后继续应用 0008 和 0009，核对旧邮件、任务、待审批列表和已发送记录。自动化默认关闭。只有需要真实模板回复时才额外配置 `AUTO_REPLY_FROM`，列出允许发送回执的邮箱地址，再由管理员确认模板。详见[智能自动化](automation.md)。使用 HTTPS 时可以选择保持登录，管理员令牌轮换后需要重新登录。

## 使用 Cloudflare Email Routing 接收域名邮件

- 建议使用已启用 Email Routing 的独立测试域名和全新地址。不要为测试更改现用域名的 MX、全收规则或已有转发。若域名已经使用其他邮件服务，请另选独立域名。
- Cloudflare 面板中进入域名的 Email Routing 路由规则，创建与控制台邮箱地址完全一致的自定义地址，动作选 **Send to a Worker**，目标选刚部署的 Worker。参阅 [Email Workers](https://developers.cloudflare.com/email-routing/email-workers/)。
- 从外部发送一封无敏感内容的测试邮件，确认控制台能看到，指定 Agent 能搜索，未授权 Agent 无法读取。未知地址会被拒收，服务不自动备份到其他邮箱。
- 停用时先撤下本次新增的那条地址规则，保留原有规则。撤销 Agent，按自己的保留政策导出数据，再单独处理本项目的 Worker 和 D1。卸载本地源码不会清理云端数据。

## GitHub

公开仓库后，将下列命令的参数换成真实公开地址，把输出的 Markdown 粘贴到仓库 README。按钮需要能访问的 Git 仓库，不能用本地 ZIP 或文件路径。

```sh
node scripts/deploy-link.mjs https://github.com/OWNER/REPO
```

按钮会使用 [Cloudflare 部署模板](https://developers.cloudflare.com/workers/platform/deploy-buttons/)。选择全新的 Worker、D1 和项目仓库。保留 `DB` 绑定及自动识别的 `npm run build`、`npm run deploy`。在设置页为 `ADMIN_TOKEN` 填入密码管理器生成的独立 64 位随机十六进制值并保存。不要把它写进 `.dev.vars.example`。

模板的 `wrangler.jsonc` 使用全零数据库 ID 占位。按钮创建新资源并写入真实 ID 后，`npm run deploy` 才会执行远程迁移和部署。按钮部署的更新应通过它创建的仓库完成。本地安装器使用独立配置，运行它会管理另一份实例。

## 运维

- **轮换**。丢失 Agent 密钥时撤销原授权并重新签发。本地安装器部署的管理员密钥在私有 JSON 文件中更新后重跑安装器。按钮部署请在 Worker 的 Secrets 中更新 `ADMIN_TOKEN`。本地 demo 可在停止服务后替换 `.mailroom/demo/admin-token`，再启动。
- **容量**。V1 没有自动清理任务。邮件与审计会持续增长，正文检索逐条匹配，建议先在小型专用邮箱验证用量与检索性能。根据域名流量设置平台限流、保留期限、备份和告警。
- **异常**。若健康检查成功但无法登录，核对环境对应的管理员令牌和迁移。若可登录但没有来信，核对实际信封地址、路由目标与邮件大小。不要将个人邮箱、令牌或整个日志贴到公开 Issue。
