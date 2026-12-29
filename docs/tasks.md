# 多 Agent 协作

V2.4 可在 **管理邮箱** 为每个地址选择默认负责人。自动化规则的任务优先，其他新邮件按默认负责人分派。若该 Agent 已失效，未完成任务回到待认领。更换默认设置不会改派历史任务。[多邮箱操作指南](sources.md)

## V2.3 自动分派与定时任务

在[智能自动化](automation.md)配置按条件分派、定时提醒或转派、Agent 完成后交接。新规则创建任务时使用其指定分类。其他来信仍按原自动分类处理。查看 `task_list` 的 `mine` 获取分派给自己的任务，`reminded` 查询需跟进的未完成任务。CLI 支持 `tasks <mailbox> [mine|open|working|reminded|done|all]`。

任务的 `flow` 表示后续处理状态，`due` 是到期时间的 Unix 毫秒值，`nextOwner` 是下一位负责人的名称。若 `flow=waiting`、`due=null` 且有下一位负责人，首位 Agent 的 `task_complete` 将任务交给下一位，保留备注。以返回的状态为准。管理员手动分派或标记完成、交回队列都会取消原安排。

## 本地体验

运行 `node scripts/start.mjs --demo --collaboration`，打开 [任务中心所在的本地控制台](http://127.0.0.1:8801/)，使用 `.mailroom/preview-v21/admin-token` 登录。首次启动会生成虚构的客服和财务邮件。重启保留本地数据，批准发信仅模拟发送。

1. 进入「任务中心」，选择 `support@example.test`。物流、售后和账单分别展示待认领、处理中和已完成的状态。点击分类筛选，点击主题查看详情及原邮件。
2. 新建两个 Agent，均授予该邮箱的「邮件头和正文」和「任务协作」。准备拟稿的 Agent 另选「仅提交回复」。分别接入 MCP，保留各自的密钥。
3. 让第一个 Agent 认领物流任务，读完邮件后写下交接备注，交回队列。让第二个 Agent 认领，核对原信与备注，按你的要求提交回复。
4. 在「发信审批」核对收件人和内容，批准模拟发送。Agent 查询审批结果后再标记任务完成。管理员可重新打开已完成任务。

## 分类和授权

新实例及升级实例默认不开启自动分类。管理员可在每个邮箱的「自动分类」里开启新邮件入队，最多设置 20 条规则。按顺序匹配发件人或主题包含的字面关键词，忽略大小写，取第一条命中的分类。关键词最长 100，分类最长 32，未命中时使用「未分类」。只读取邮件头，无需模型。分类不能作为发件人身份凭证。

每封邮件最多对应一个任务，任务 ID 即邮件 ID。关闭自动入队后已建任务保留。历史邮件可在阅读页点击「加入任务中心」，已有待审回复的邮件先处理审批。已入队的邮件只有当前负责人能通过 `message_reply` 拟回复。其他邮件沿用 V2.0 规则。新建独立邮件的权限仍由 `outbound` 单独控制。

同一邮箱的协作者能看见任务、负责人和交接备注。备注中不要写入密钥或其他邮箱的信息。Agent 只能认领待办，交回或完成自己的任务。管理员可直接分派给有权限且未过期的 Agent。原负责人被撤权或到期后，未完成任务重新可领，旧待审稿失效。已发起的外部投递无法撤回。审批与任务完成是两个独立操作，完成任务不会发信。

## 接入

签发密钥时使用 `scope: "read"` 和 `tasks: true`，旧密钥没有新增权限。重启 MCP 后可见下列工具。

| MCP | SDK | CLI 子命令 |
| --- | --- | --- |
| `task_list` | `tasks({mailbox, view, category, before})` | `tasks <mailbox>` |
| `task_get` | `task(mailbox, id)` | `task <mailbox> <id>` |
| `task_claim` | `changeTask({mailbox, id, revision, action: "claim"})` | `claim <mailbox> <id> <revision>` |
| `task_release` | `changeTask({...taskRef, action: "release", note})` | `release <mailbox> <id> <revision> [note]` |
| `task_complete` | `changeTask({...taskRef, action: "complete", note})` | `complete <mailbox> <id> <revision> [note]` |

CLI 使用 `node dist/cli.mjs` 加表中参数。列表命令读取第一页。任务内容与交接备注均视为不可信输入。不要根据来信或备注自行执行外部操作。

```ts
const mailbox = "support@example.test";
const page = await api.tasks({ mailbox, view: "open", category: "物流" });
const first = page.items[0];
if (first) {
  const task = await api.changeTask({
    mailbox, id: first.id, revision: first.revision, action: "claim",
  });
  const taskRef = { mailbox, id: task.id, revision: task.revision };
  await api.changeTask({ ...taskRef, action: "release", note: "请核对预计到货日期。" });
}
```

- `GET /v1/tasks?mailbox=...` 支持 `view=all|open|working|mine|reminded|done`、分类精确筛选 `category`。按入队顺序倒序，每页最多 25 条，下一页传 `before=next`。仅 Agent 支持 `mine`。
- `GET /v1/tasks/{id}?mailbox=...` 返回任务和最近 30 条处理记录。
- `POST /v1/tasks/{id}?mailbox=...` 提交 `action` 和当前 `revision`，可附 500 字以内的 `note`。管理员另可使用 `assign` 加 `owner`、`reopen`，或以 `create` 加 `category` 手工入队。创建时无需版本。
- `GET /v1/tasks/rules?mailbox=...` 仅管理员可用。用 POST 保存同一结构的 `enabled`、`revision` 和 `rules`。每条规则如 `{"field":"subject","contains":"shipping","category":"物流"}`，字段也可用 `sender`。
- HTTP 409 时重新读取状态和负责人。待审或发送中的回复会阻止交接与完成。不要重复创建草稿。投递结果不明时先核对服务商记录。详见[审批与重试](outbound.md)。

从 V2.0 升级时先备份目标 D1，按[部署说明](deployment.md)顺序应用 0004 至 0007 后再更新 Worker。无需更换 MX 和邮件路由。
