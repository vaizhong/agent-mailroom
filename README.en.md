# Agent Mailroom

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vaizhong/agent-mailroom)

[中文](README.md) · [V2.0.0 release notes](https://github.com/vaizhong/agent-mailroom/releases/tag/v2.0.0) · [Integration](docs/integration.md) · [Apache-2.0](LICENSE)

A self-hosted mailbox for AI agents. A Cloudflare Worker receives mail for selected addresses and stores headers, plain text and Markdown in D1. Grant each agent a separate expiring key. Use local MCP over stdio, REST, the TypeScript client or the CLI. The admin console is in Chinese.

## V2.2 preview · Threaded mailbox

Review a reply alongside incoming mail, sent messages and tasks. Search across folders, apply labels, star conversations or archive them. Agents with read access can use `message_thread` to retrieve conversation history within their scope.

Run `npm ci` and `node scripts/start.mjs --demo --mailbox`. Sign into the [local preview](http://127.0.0.1:8802/) with `.mailroom/preview-v22/admin-token` and search for `1042`. This demo uses isolated local data and simulated sending. Back up D1 before applying `0005_mailbox.sql` to a V2.1 installation. The deploy button targets the default GitHub branch. [Mailbox guide in Chinese](docs/mailbox.md)

## V2.1 preview · Shared tasks

Run `npm ci` followed by `node scripts/start.mjs --demo --collaboration`. Open the [local demo](http://127.0.0.1:8801/), sign in with `.mailroom/preview-v21/admin-token` and choose **任务中心**. Pick `support@example.test` to try assignment, handoff notes and completion. Delivery is simulated. The Cloudflare button targets the default branch.

Upgrade from V2.0 by backing up the target D1 and applying `0004_collaboration.sql`. Enable incoming tasks per mailbox and issue read keys with `tasks: true`. Both are off by default. The first matching sender or subject rule sets the category. Existing mail can be added manually. Use `task_list`, `task_get`, `task_claim`, `task_release` and `task_complete`. On a conflict, reload the task and check its owner. Only the current owner can submit a reply to a queued message, with separate drafting permission and human review. [API examples](docs/tasks.md)

## V2.0 · Agent drafts and human review

To try V2.0 locally, run `npm ci` and `node scripts/start.mjs --demo --preview`. Open [the preview](http://127.0.0.1:8800/), sign in with `.mailroom/preview-v2/admin-token` and open **发信审批**. Review the two sample drafts and simulate approval or return one for revision. The Cloudflare button deploys the default branch with outbound delivery disabled.

Grant `outbound: "reply"` or `"compose"` only to agents with read access. Existing keys default to `"none"`. Agents can submit a single-recipient text draft, track its status and withdraw it while pending. Only an administrator can approve, reject or retry. Messages received before the upgrade lack threading headers. Actual sending requires a dedicated Worker with `RESEND_API_KEY` and an exact address allowlist in `OUTBOUND_FROM`. See the [outbound guide](docs/outbound.md).

When upgrading from V1.5, back up D1, keep your Worker and database bindings and apply `0003_outbox.sql` with the usual deployment workflow. Issue a new key and restart MCP to enable `message_reply` or `message_compose`. Use `outbox_get` to track a decision. A `sent` status means the provider accepted the message. Check actual delivery separately.

## Incoming mail and notifications

- **Attachment access** requires both per-mailbox retention and a separate agent grant. Try asking an agent with **正文和附件** to summarize `feedback.txt` from the **Feedback notes** demo message.
- **Signed Webhooks** deliver a minimal event to an HTTPS receiver. Use `verifyWebhook` from the SDK and deduplicate the signed message ID. The console shows the latest ten deliveries per mailbox.
- **Upgrading from V1.0** preserves existing mail and grants. Back up D1 and redeploy with your original bindings. Both features start disabled. Existing keys gain no file access. There is no historical backfill.

On Windows, stop any local demo running from the same checkout before upgrading. For same-zone Worker callbacks, keep the `global_fetch_strictly_public` compatibility flag when merging the new configuration.

## Try it locally

With Node.js 22.18+ and npm, run `node setup.mjs demo`. Open [the console](http://127.0.0.1:8797/) and sign in with the contents of `.mailroom/demo/admin-token`. The demo has two synthetic mailboxes and five messages. For Docker, run `docker compose up --build -d --wait` instead and retrieve the token with `docker compose exec mailroom cat /app/.mailroom/demo/admin-token`.

1. Select **Agent → 新建 Agent**. Grant only `support@example.test`. Choose **邮件头和正文** to allow body access or keep **仅邮件头** for headers only. Save the one-time agent key.
2. In another terminal on the MCP client machine, run `node setup.mjs connect` from this project. Accept the default for a same-machine demo or supply your own HTTPS origin. Enter the agent key. Merge the printed server entry into your client's MCP settings.
3. Ask the agent to list its mailboxes and summarize the latest support messages. Verify it cannot see finance. Use **撤销** to revoke access.

The wizard stores plaintext credentials under `.mailroom/profiles/`. For a secret-manager workflow, build with `npm ci` and `npm run build`, launch `node /absolute/path/to/dist/mcp.mjs` with `MAILROOM_URL` and `MAILROOM_KEY` set by the client. Never give an agent the admin token.

## Deploy

Click **Deploy to Cloudflare** above. Choose a new Worker and D1 database, keep the `DB` binding, and supply a unique 64-character random hexadecimal `ADMIN_TOKEN`. Save it in your password manager and use it to sign in to your new console.

### Deploy from your computer

Run `node setup.mjs deploy` or double-click `deploy-cloudflare.cmd` on Windows. Sign in to Cloudflare when prompted. The installer provisions a uniquely named Worker and D1 database, applies migrations and uploads a generated admin secret. Keep `.mailroom/cloud.json` and `.mailroom/production.secrets.json` private and backed up. Rerun from the same checkout to update this instance. Use `node setup.mjs deploy:check` to test migrations and bundling locally.

Create a mailbox under **邮箱 → 新建邮箱**. In Cloudflare Email Routing, point only a new dedicated address at this Worker. The installer never changes MX records, forwarding or catch-all rules. Local and Docker demo modes do not receive public mail. After publishing a public fork, run `node scripts/deploy-link.mjs https://github.com/OWNER/REPO` to generate its [Deploy to Cloudflare button](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Use a fresh Worker and D1, and provide a random 64-character hex ADMIN_TOKEN.

## Attachment limits and Webhook setup

V1.5 adds optional attachment retention and signed Webhooks. Both are off by default per mailbox. Under **邮箱 → 收信设置**, enable retention for future messages. Grant **正文和附件** to a new agent for attachment access. The demo email **Feedback notes** includes a sample. Retained non-inline files are limited to 512 KiB each, 2 MiB total and 16 entries per message. MCP `attachment_read` returns UTF-8 text only. Use the CLI for binary files.

For notifications, configure an HTTPS `WEBHOOK_URL` and an independent `WEBHOOK_SECRET` (at least 32 characters) as Worker secrets. Review the destination and opt in each mailbox. The notification contains the event type, mailbox, message ID and receipt time. Verify the raw payload with `verifyWebhook(body, headers, secret)` from `dist/sdk.mjs` and deduplicate by the signed ID. See [the integration example](docs/inbound.md).

Outbound delivery is disabled by default. The Worker never auto-replies, forwards mail, loads remote images or calls an AI model. Maximum raw size is 8 MiB. Combined extracted bodies are capped at 1,500,000 bytes. Messages and audit events have no automatic expiry. Use dedicated mailboxes, establish a retention policy and treat all mail as untrusted input. Review [security notes](SECURITY.md) before use. Run `npm run typecheck` and `npm test` for local checks.
