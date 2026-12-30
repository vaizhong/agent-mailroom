# Agent Mailroom

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vaizhong/agent-mailroom)

[Website](https://agent-mailroom-site.goodyueding.workers.dev/en.html) · [简体中文](README.md) · [日本語](README.ja.md) · [Español](README.es.md) · [V2.4 unified inbox](docs/sources.md) · [V2.3 automation](docs/automation.md) · [Integration](docs/integration.md) · [Apache-2.0](LICENSE)

A self-hosted mailbox for AI agents. A Cloudflare Worker receives mail for selected addresses and stores headers, plain text and Markdown in D1. Grant each agent a separate expiring key. Use local MCP over stdio, REST, the TypeScript client or the CLI. The console and product site support English, 简体中文, 日本語 and Español.

## V2.6 · Trusted email collaboration

Run `node setup.mjs demo:trusted` and open [the local demo](http://127.0.0.1:8826/). Sign in with `.mailroom/preview-v26/admin-token` and review order 4111. See why the old reply was blocked, edit the text and compare versions. The demo simulates delivery. Filter for conversations awaiting a reply, and record replies made in other clients. Conflicting message bodies require review.

Back up D1 and test migrations 0010 and 0011 on a copy of V2.5. Existing Gmail imports default to human access only, including addresses previously granted to agents. Temporary Gmail access uses a separate Google MCP client and optional draft creation. Sending takes place in Gmail. [Review workflow](docs/trusted-collaboration.md) · [Google setup and removal](docs/google.md)

## V2.5 · Multilingual console

Choose a language on the sign-in page, in the sidebar or under **More** on mobile. Mailroom remembers the choice in this browser. It formats dates and counts for that language while preserving your mail, labels, rule text and agent names. You can also collapse the sidebar or switch to a compact message list. [Preview the site and contribute translations](apps/site/README.md).

## V2.4 · Unified inbox

Bring existing Gmail and Outlook inboxes into the console through OAuth. Connect QQ Mail and NetEase 163 with an IMAP authorization code. Search across accounts, check each conversation’s source address and assign a default agent to eligible mailboxes. Each address requires an explicit grant. Synced Gmail addresses are restricted to human access by default. The connectors read incoming mail only. Imported messages can trigger local tasks and handoffs but never automatic replies or Webhooks.

![Separate billing and support conversations for one order](apps/site/assets/screens/en/mailbox.png)

Run `node setup.mjs demo:unified`, open the [local demo](http://127.0.0.1:8804/) and sign in with `.mailroom/preview-v24/admin-token`. Search for `1056`, open the delivery request and choose **Hand off** below the message to transfer the task. This demo uses synthetic mail and rejects real accounts.

Use **Manage → Setup checks** or `npm run doctor` to check server configuration, the scheduler and owner grants. Use **Check → Test connection** to check an individual account without importing messages. Every minute, up to four due accounts share two sync slots. Each account processes at most five messages. Retries keep committed receipts and honor provider cooldowns. Existing task timers and webhook retries keep their five-minute cadence.

For an existing V2.3 installation, back up D1 and apply `0008_sources.sql` and `0009_source_health.sql` using the original deployment method. V2.4 preview installations only need 0009. Update the Cron trigger to `* * * * *`. To connect real mailboxes, set a separate random 32-byte `MAILROOM_SOURCE_KEY` as 64 hex characters. OAuth also requires the provider's client ID and secret and a Web redirect URI ending in `/oauth`. [Setup, synchronization and permissions](docs/sources.md)

## V2.3 · Mailbox automation

Run `node setup.mjs demo:automation`, open the [isolated demo](http://127.0.0.1:8803/) and sign in using `.mailroom/preview-v23/admin-token`. Under **Automations**, try the rule preview and inspect the simulated acknowledgement for order 1055.

![Mailbox rules, task assignments and scheduled follow-up](apps/site/assets/screens/en/automation.png)

The first enabled rule matching all specified conditions can label or star a conversation, create an assigned task and schedule a reminder or handoff. Choose an elapsed delay, the next daily or weekday time at a fixed UTC offset, or handoff on agent completion. Each transition runs at most once per task. The worker does not run an AI model. Each external agent still needs its own task grant.

Automation starts disabled on real mailboxes. Automatic acknowledgements require a separately approved fixed template and one exact contact. The mailbox must appear in both `OUTBOUND_FROM` and `AUTO_REPLY_FROM` with Resend configured. Agent-authored drafts always require human review. [Configuration and API](docs/automation.md)

![Shared inbox with threaded replies, tasks and approvals](docs/screenshots/mailbox.png)

## V2.2 · Shared inbox, tasks and approval

- Open a conversation to see customer mail, previous replies and drafts. Search across folders, label, star or archive. New incoming replies return archived conversations to the inbox.
- Press `/` to search, `J` and `K` to move between conversations and `Esc` to go back. [Mobile reading](apps/site/assets/screens/en/mailbox-mobile.png) and [mobile approval](apps/site/assets/screens/en/review-mobile.png) use the same data.
- Grant mailbox-specific read access for `message_thread`. Agents see received headers and their own sent or simulated replies. [Task collaboration](docs/tasks.md) and [draft permissions](docs/outbound.md) are separate opt-ins. Only the current owner may draft a reply to a queued message.
- Review the recipient, original message and text before approving or returning a draft. Real sending requires Resend and an explicit sender allowlist. Provider acceptance does not prove delivery.
- On personal devices the HTTPS console can keep you signed in for eight hours. Signing out revokes this session.

**Older upgrades** start by backing up D1 and preserving existing bindings and secrets. Rehearse the migration on a copy. Apply 0007–0008 from V2.2, 0005–0008 from V2.1, or 0004–0008 from V2.0. Migration 0007 rebuilds the outbox with its existing data. Existing grants remain unchanged. Only future messages can trigger new rules. [Deployment guide](docs/deployment.md)

## Incoming mail and notifications

- **Attachment access** requires both per-mailbox retention and a separate agent grant. Try asking an agent with **Body and attachments** to summarize `feedback.txt` from the **Feedback notes** demo message.
- **Signed Webhooks** deliver a minimal event to an HTTPS receiver. Use `verifyWebhook` from the SDK and deduplicate the signed message ID. The console shows the latest ten deliveries per mailbox.
- **Upgrading from V1.0** preserves existing mail and grants. Back up D1 and redeploy with your original bindings. Both features start disabled. Existing keys gain no file access. There is no historical backfill.

On Windows, stop any local demo running from the same checkout before upgrading. For same-zone Worker callbacks, keep the `global_fetch_strictly_public` compatibility flag when merging the new configuration.

## Try it locally

With Node.js 22.18+ and npm, run `node setup.mjs demo`. Open [the console](http://127.0.0.1:8797/) and sign in with the contents of `.mailroom/demo/admin-token`. In a fresh demo, open `support@example.test`, search for `1042`, expand a customer message and try **Task details** or choose **Review draft** to review the reply. Simulated sending never delivers mail. Existing demos keep their data. For Docker, run `docker compose up --build -d --wait` instead and retrieve the token with `docker compose exec mailroom cat /app/.mailroom/demo/admin-token`.

1. Select **Agents → New agent**. Grant only `support@example.test`. Choose **Headers and body** to allow body access or keep **Headers only** for headers only. Save the one-time agent key.
2. In another terminal on the MCP client machine, run `node setup.mjs connect` from this project. Accept the default for a same-machine demo or supply your own HTTPS origin. Enter the agent key. Merge the printed server entry into your client's MCP settings.
3. Ask the agent to list its mailboxes and summarize the latest support messages. Verify it cannot see finance. Use **Revoke** to revoke access.

The wizard stores plaintext credentials under `.mailroom/profiles/`. For a secret-manager workflow, build with `npm ci` and `npm run build`, launch `node /absolute/path/to/dist/mcp.mjs` with `MAILROOM_URL` and `MAILROOM_KEY` set by the client. Never give an agent the admin token.

## Deploy

Upgrading from V2.4.0 or V2.5.0 to V2.6 requires migrations 0010 and 0011. Publish the Worker and its console assets together. Keep the current D1 database, secrets and one-minute Cron trigger. The [product site](apps/site/README.md) has a separate deployment.

Click **Deploy to Cloudflare** above. Choose a new Worker and D1 database, keep the `DB` binding, and supply a unique 64-character random hexadecimal `ADMIN_TOKEN`. Save it in your password manager and use it to sign in to your new console.

### Deploy from your computer

Run `node setup.mjs deploy` or double-click `deploy-cloudflare.cmd` on Windows. Sign in to Cloudflare when prompted. The installer provisions a uniquely named Worker and D1 database, applies migrations and uploads a generated admin secret. Keep `.mailroom/cloud.json` and `.mailroom/production.secrets.json` private and backed up. Rerun from the same checkout to update this instance. Use `node setup.mjs deploy:check` to test migrations and bundling locally.

Create a mailbox under **Manage → New mailbox**. In Cloudflare Email Routing, point only a new dedicated address at this Worker. The installer never changes MX records, forwarding or catch-all rules. Local and Docker demo modes do not receive public mail. After publishing a public fork, run `node scripts/deploy-link.mjs https://github.com/OWNER/REPO` to generate its [Deploy to Cloudflare button](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Use a fresh Worker and D1, and provide a random 64-character hex ADMIN_TOKEN.

## Attachment limits and Webhook setup

V1.5 adds optional attachment retention and signed Webhooks. Both are off by default per mailbox. Under **Manage → Incoming mail settings**, enable retention for future messages. Grant **Body and attachments** to a new agent for attachment access. The demo email **Feedback notes** includes a sample. Retained non-inline files are limited to 512 KiB each, 2 MiB total and 16 entries per message. MCP `attachment_read` returns UTF-8 text only. Use the CLI for binary files.

For notifications, configure an HTTPS `WEBHOOK_URL` and an independent `WEBHOOK_SECRET` (at least 32 characters) as Worker secrets. Review the destination and opt in each mailbox. The notification contains the event type, mailbox, message ID and receipt time. Verify the raw payload with `verifyWebhook(body, headers, secret)` from `dist/sdk.mjs` and deduplicate by the signed ID. See [the integration example](docs/inbound.md).

Outbound delivery is disabled by default. The Worker never forwards mail, loads remote images or calls an AI model. Maximum raw size is 8 MiB. Combined extracted bodies are capped at 1,500,000 bytes. Messages and audit events have no automatic expiry. Use dedicated mailboxes, establish a retention policy and treat all mail as untrusted input. Review [security notes](SECURITY.md) before use. Run `npm run typecheck`, `npm run build` and `node --test tests/sources*.test.mjs tests/unified.test.mjs` for focused checks.
