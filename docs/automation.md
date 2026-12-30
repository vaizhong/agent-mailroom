# 智能自动化

V2.6 对新来信使用[统一正文与引用过滤](trusted-collaboration.md#正文与投递边界)。纯文本与 HTML 业务内容冲突时，两种版本都可读，正文规则不会匹配，模板回复停止。主题或发件人规则仍可分派任务。已启用自动化但没有匹配任务的冲突邮件进入人工队列。Gmail 持续同步默认仅供人工查看，详见 [Google 接入](google.md)。

按邮箱设置来信规则，管理员负责配置和确认。Agent 仍使用独立的授权密钥处理任务。Worker 执行规则和计时，不调用模型，也不启动外部 Agent 进程。

## 五分钟体验

在项目根目录运行 `node setup.mjs demo:automation`，打开[本地控制台](http://127.0.0.1:8803/)。令牌在 `.mailroom/preview-v23/admin-token`。演示使用独立的虚构数据，重启保留修改，所有发信均为模拟。

1. 选择 `support@example.test`，进入 **智能自动化**。手机端入口在 **更多**。
2. 选择 **试算规则 → 填入首条规则的样例**。把主题改成 `Return label`，查看命中规则和交接对象的变化。试算只在浏览器中执行，不保存样例，不写入任务或发信。编辑中的规则也能先试算。
3. 在 **运行记录** 打开订单 1055。查看「配送异常」标签、星标、物流助手的任务以及模拟回复。你也可以在 **发信审批 → 处理记录** 查看模板全文。
4. 在 **待执行** 查看订单 1054 的完成交接、订单 1055 的超时转派和订单 1053 的工作日提醒。点击 **取消安排** 可以单独取消一项，保留已有任务。

![自动化规则列表](screenshots/automation.png)

[查看手机端界面](screenshots/automation-mobile.png)

## 设置来信规则

在新邮箱中点击 **新建规则**，至少填写一个条件和一个动作。保存后确认邮箱的总开关和规则本身都已开启。生产邮箱及从旧版升级的邮箱默认关闭。已有邮件不补跑。

| 条件或动作 | 处理方式 |
| --- | --- |
| 条件 | 发件人匹配完整地址，主题或正文按字面包含匹配，忽略大小写。多个条件需同时成立。正文使用提取的纯文本，不搜索附件 |
| 顺序 | 每个邮箱最多 20 条，名称唯一。自上而下只执行第一条匹配的启用规则。某个动作被跳过时不继续匹配其他规则 |
| 整理会话 | 可添加一个标签、加星或两者同时使用，保留其他标签和已读状态 |
| 任务 | 指定分类，可选首位负责人。命中任务动作时优先使用该分类。其他邮件仍按任务中心原有的自动分类设置处理。每封邮件最多一个任务 |
| 模板回复 | 只面向规则中指定的一位联系人。必须填写固定主题和纯文本正文。实际发送前还会核对地址、邮件头、配置和频次 |

规则名最长 48 个字符，关键词 100，标签和分类 32，模板主题 120，正文 2,000。规则内容和命中记录会存储在 D1。不要把密钥写入匹配条件、模板或任务备注。

## 定时跟进和 Agent 交接

选择 **创建并分派任务** 后，可以指定一个后续动作。负责人需持有该邮箱有效的正文读取和任务协作权限。发信拟稿权限独立。若收信时首位负责人已失去权限，任务进入待认领队列，记录中会说明。

- **完成后交接**。当前 Agent 调用 `task_complete` 后，系统将任务转交给预先指定的下一位 Agent。若第一步待认领，指定的下一位 Agent 不能抢先认领该步骤。交接保留备注，返回状态仍是 `working`。下一位完成后才是 `done`。请核对返回的 `state` 和 `owner`。若下一位授权失效，交接返回 409，保留当前任务，管理员可以改派或取消安排。
- **定时提醒**。到期仍未完成时加星并记录提醒。可在任务中心的 **需跟进**，或 MCP 的 `task_list` 使用 `view: "reminded"` 查找。提醒不会发出外部邮件。
- **定时转派**。到期仍未完成时转交给指定 Agent。执行前再次核对授权。目标不可用或已经是当前负责人时保留原任务，记录为 `unavailable`。
- **时间**。可以相对收信时间等待 5 至 43,200 分钟，也可以选择每天或周一至周五的下一个指定时刻。例如周五 18 点来信，设置周一至周五 09:00，则下周一 09:00 到期。采用规则保存的固定 UTC 偏移，不跟随夏令时或节假日。列表按查看设备的当地时间显示。
- **执行频率**。默认每 5 分钟检查一轮，按到期顺序每轮最多 20 项，积压会延后。每个任务的安排只执行一次。定时时若存在有效待审稿或正在发送，记录 `review` 并跳过，不在审批后自动重试。
- **取消**。管理员手动分派或完成、负责人交回任务、提前完成定时任务都会取消未执行的安排。仅认领待办不会取消。停用、编辑或删除规则会取消该规则待执行的动作，仅调整顺序会保留它们。暂停邮箱会取消整个邮箱的待执行动作，恢复开关不会重建它们。取消无法撤回已经发起的投递。

在接入的 Agent 中用 `task_list` 的 `mine` 视图读取分配给自己的任务。可用签名 [Webhook](inbound.md) 通知外部程序有新来信。Webhook 只报告收信事件，后续提醒和交接通过任务列表查询。[MCP、SDK 和 CLI](tasks.md)

## 启用真实模板回复

只在独立测试邮箱先验证。在 [Resend 发信配置](outbound.md) 基础上，给目标 Worker 增加 `AUTO_REPLY_FROM`，用半角逗号分隔允许自动回复的完整发件地址。目标邮箱必须同时列在 `OUTBOUND_FROM` 和 `AUTO_REPLY_FROM` 中，并配置 `RESEND_API_KEY`。不支持通配符。演示模式只模拟，模拟模板不会因环境变化自动升级为真实发信。

在规则中填写发件人，勾选 **自动回复指定发件人**，核对模板、收件人和发件邮箱。启用真实模板时，管理员须点击 **确认并允许自动发信**。符合条件的回执会直接发出。Agent 不能修改模板，其自由拟稿仍需逐封审批。

- 发信目标固定为管理员配置的地址。SMTP 信封发件人、唯一的 From 及实际回复地址必须与它一致，地址的本地部分保留大小写。To 需要唯一且为本邮箱。抄送、密送、群发标记、列表邮件、自动回复、退信特征、自发自收、缺少有效 Message-ID 和已有回复引用等情况会被拦截。参见 [Cloudflare 信封地址](https://developers.cloudflare.com/email-service/api/route-emails/email-handler/) 和 [RFC 3834](https://www.rfc-editor.org/rfc/rfc3834.html)。
- 地址一致不能证明发件人身份。只使用不含敏感信息的通用回执。模板不插入来信主题、正文、变量、附件或 Agent 输出。回复带原始会话引用及 `Auto-Submitted: auto-replied`。
- 每个邮箱对同一会话最多自动回复一次。同一邮箱在滚动 24 小时内，对每个收件人最多尝试一次，总计最多 20 次。失败或结果不明的尝试也占用额度。更换规则不重置记录。
- 运行记录会标明跳过原因。已发起发送时，可按同一 ID 查看管理员发信记录。服务商返回接收 ID 不代表已送达。失败、超时或结果不明均不会自动补发。请先在服务商处核对。[Resend 发信接口](https://resend.com/docs/api-reference/emails/send-email)

## 管理员接口

以下路径加 `/v1` 前缀，使用管理员身份，邮箱地址作为查询参数并进行 URL 编码。Agent 密钥访问返回 403。不要将管理员令牌交给 MCP 客户端。

| REST | TypeScript SDK | 用途 |
| --- | --- | --- |
| `GET /admin/automation?mailbox=…` | `automation(mailbox)` | 返回 `enabled, rules, revision, mode, waiting` |
| `POST /admin/automation?mailbox=…` | `configureAutomation(mailbox, config, confirmMode?)` | 保存该邮箱完整规则列表 |
| `GET /admin/automation/runs?mailbox=…` | `automationRuns({mailbox,view,before})` | `view=all` 或 `waiting`，按收信入库顺序倒序，每页最多 25 条，下一页传 `before=next` |
| `POST /admin/automation/runs/{id}/cancel?mailbox=…` | `cancelTransition(mailbox,id)` | 取消该次尚未执行的提醒或交接，提交空 JSON 对象 |

下面是创建第一条规则时的 POST 示例，未启用模板回复。修改已有配置时先 GET，保留其他规则，提交当前的 `revision`。仅首次保存使用 `null`。

```json
{
  "enabled": true,
  "revision": null,
  "rules": [
    {
      "name": "配送异常",
      "enabled": true,
      "match": { "subject": "Delivery issue", "body": "package" },
      "star": true,
      "label": "跟进",
      "task": {
        "category": "物流",
        "next": { "on": "schedule", "time": "09:00", "weekdays": true, "utcOffset": 480 }
      }
    }
  ]
}
```

- `task.owner` 和 `task.next.agent` 使用本邮箱有协作权限的 Agent ID。两者不能相同。定时设置带 `agent` 表示转派，省略表示提醒。相对时间用 `{"on":"timeout","minutes":60}`，完成后交接用 `{"on":"complete","agent":"<Agent UUID>"}`。固定时刻使用 24 小时制，`utcOffset` 为相对 UTC 的分钟数。
- 回复规则需设置 `match.sender`，并在规则内提供 `reply` 对象，包含 `subject`、`text` 和 `mode`。保存启用的模板时，顶层还需提交 `confirmMode`。两处模式都必须与 GET 返回的 `demo` 或 `resend` 相符。配置为 `disabled` 时不能启用自动回复。
- 400 表示输入无效，409 表示版本或运行状态已变，412 表示发信模式未确认或已变化，422 表示负责人不可用。发生冲突时重新读取再核对，不覆盖他人的改动。

## 升级和验证

从 V2.2 升级前备份 D1，在副本预演 `0007_automation.sql`。它重建发信表以区分系统回执和 Agent 草稿，保留原始序号、审批状态、投递 ID 和索引。保留原有邮件路由与绑定。升级至 V2.4 后合并每分钟触发的配置，任务检查仍保持 5 分钟一次。参见[部署指南](deployment.md)。

```sh
npm run typecheck
npm run build
node --test tests/automation.test.mjs tests/automation-migration.test.mjs tests/automation-integration.test.mjs
npm run deploy:check
```

以上验证使用合成数据、本地数据库和模拟服务商，不联系真实收件人。
