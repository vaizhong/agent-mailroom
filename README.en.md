# Agent Mailroom

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vaizhong/agent-mailroom)

[中文](README.md) · [Integration](docs/integration.md) · [Apache-2.0](LICENSE)

A self-hosted, read-only email inbox for AI agents. A Cloudflare Worker receives mail for selected addresses and stores headers, plain text and Markdown in D1. Grant each agent a separate expiring key. Use local MCP over stdio, REST, the TypeScript client or the CLI. The admin console is in Chinese.

## Try it locally

With Node.js 22.18+ and npm, run `node setup.mjs demo`. Open [the console](http://127.0.0.1:8797/) and sign in with the contents of `.mailroom/demo/admin-token`. The demo has two synthetic mailboxes and three messages. For Docker, run `docker compose up --build -d --wait` instead and retrieve the token with `docker compose exec mailroom cat /app/.mailroom/demo/admin-token`.

1. Select **Agent → 新建 Agent**. Grant only `support@example.test`. Choose **邮件头和正文** to allow body access or keep **仅邮件头** for headers only. Save the one-time agent key.
2. In another terminal on the MCP client machine, run `node setup.mjs connect` from this project. Accept the default for a same-machine demo or supply your own HTTPS origin. Enter the agent key. Merge the printed server entry into your client's MCP settings.
3. Ask the agent to list its mailboxes and summarize the latest support messages. Verify it cannot see finance. Use **撤销** to revoke access.

The wizard stores plaintext credentials under `.mailroom/profiles/`. For a secret-manager workflow, build with `npm ci` and `npm run build`, launch `node /absolute/path/to/dist/mcp.mjs` with `MAILROOM_URL` and `MAILROOM_KEY` set by the client. Never give an agent the admin token.

## Deploy

Click **Deploy to Cloudflare** above. Choose a new Worker and D1 database, keep the `DB` binding, and supply a unique 64-character random hexadecimal `ADMIN_TOKEN`. Save it in your password manager and use it to sign in to your new console.

### Deploy from your computer

Run `node setup.mjs deploy` or double-click `deploy-cloudflare.cmd` on Windows. Sign in to Cloudflare when prompted. The installer provisions a uniquely named Worker and D1 database, applies migrations and uploads a generated admin secret. Keep `.mailroom/cloud.json` and `.mailroom/production.secrets.json` private and backed up. Rerun from the same checkout to update this instance. Use `node setup.mjs deploy:check` to test migrations and bundling locally.

Create a mailbox under **邮箱 → 新建邮箱**. In Cloudflare Email Routing, point only a new dedicated address at this Worker. The installer never changes MX records, forwarding or catch-all rules. Local and Docker demo modes do not receive public mail. After publishing a public fork, run `node scripts/deploy-link.mjs https://github.com/OWNER/REPO` to generate its [Deploy to Cloudflare button](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Use a fresh Worker and D1, and provide a random 64-character hex ADMIN_TOKEN.

## Limits

V1 does not send, forward, retain attachments, fetch external resources or call an AI model. Maximum raw size is 8 MiB. Combined extracted bodies are capped at 1,500,000 bytes. Messages and audit events have no automatic expiry. Use dedicated mailboxes, establish a retention policy and treat all mail as untrusted input. Review [security notes](SECURITY.md) before use. Run `npm run typecheck` and `npm test` for local checks.
