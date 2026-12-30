# Security and data handling

- Use a dedicated domain or address. The Worker ingests routed mail and mail read from inboxes explicitly connected by an administrator. Sender-provided headers, links and Markdown are untrusted data. An address is not proof of the sender's identity.
- Use a different short-lived key for every agent. Grant headers unless the task needs body access. Read permission covers all retained and future messages for the selected mailboxes until expiry or revocation. Revoking a key cannot retract data already retrieved.
- The console keeps the admin token in memory by default. On HTTPS, the optional eight-hour login uses a separate random session cookie (Secure, HttpOnly, SameSite=Strict). D1 holds its digest bound to the origin and admin token. Signing out revokes that session and rotating the admin token invalidates existing sessions. Expired records are removed at the next sign-in. Browser storage holds only a sign-in hint and the selected mailbox address for this tab. Use remembered sessions only on personal devices. Agent keys are hashed in D1. The optional connection wizard and local installer store credentials in plaintext under `.mailroom/`. Restrict local access, especially on shared machines. Keep that directory, local databases and secret files out of commits, backups shared with others and public artifacts.
- The Worker does not contact a model provider. A connected MCP host may send mail to its model. Review that host's data handling before granting access. Keep untrusted email separate from agent instructions and privileged actions.
- Production operators must set their own traffic controls, backups, data retention and deletion procedures. Message data and audit events persist until removed. API search terms and mailbox names occur in URLs. Keep request logs private and avoid recording query strings.
- For a suspected leak, revoke the key immediately, rotate affected admin secrets and inspect the audit log. Report issues privately to the maintainer of your deployment or repository. Include a minimal synthetic reproduction and version. Never include real mail, credentials or customer addresses.

Attachment storage and Webhook notifications are separate per-mailbox opt-ins. Use a trusted HTTPS endpoint, check signatures on the original request body, reject stale requests and deduplicate by the signed event ID. Treat attachment bytes and names as untrusted. Disabling retention does not purge old files.

## Connected inboxes

The [V2.4 connectors](docs/sources.md) keep refresh tokens and IMAP authorization codes encrypted in D1 with AES-GCM. The independent source key belongs in Worker secrets or a private local `.dev.vars` file. Message content and metadata remain readable to the application. Keep OAuth callback query strings, provider tokens and connection request bodies out of logs. Do not give these credentials to an agent.

Review existing grants and automation before merging an inbox. Imported mail can create tasks and trigger local follow-ups. Imports never send automatic replies or Webhooks. Disconnecting Outlook, QQ or 163 removes the local credential and preserves existing mail, task history, receipts and agent access. Revoke provider grants at the provider and agent grants in the console separately.

V2.6 restricts the entire address of a persistent Gmail import to manual use by default. Verify organizational eligibility before enabling any internal access. [Google removal](docs/google.md) requires explicit confirmation and removes imported copies and mailbox grants. Review legacy copies, backups and downstream data separately. Revoke access at Google as well. The temporary Gmail panel uses a separate client and short-lived encrypted tickets. Keep those tickets, OAuth codes and all request and response bodies out of logs. Closing the panel releases browser state. Previously issued tickets expire within 15 minutes.

## Outbound approval

- The admin bearer token authorizes all approval decisions. Keep it separate from every agent process, profile and MCP host. The API enforces token roles. It cannot prove that a human holds the token. Review each recipient, reply address and full body independently before confirming.
- [Revisions](docs/trusted-collaboration.md) retain earlier text and reasons. A conversation change can block a pending decision. Record replies made in other clients manually. Mailroom cannot guarantee exclusive access across external services.
- Keep the sending domain, Resend key and exact sender allowlist isolated. Approval transmits the envelope, text and threading headers to Resend. Revocation blocks pending decisions but cannot recall accepted messages. D1 retains drafts, rejection reasons and provider IDs.
- For uncertain results, check the original provider account before any manual retry. Keep the same account during the retry window. Creating another draft creates another provider idempotency key and can duplicate delivery.

## Automation

Only administrators configure rules and approve fixed acknowledgement templates. A production mailbox needs the exact sender address in both `OUTBOUND_FROM` and `AUTO_REPLY_FROM`. Remove it from the latter to disable future automatic transmission while retaining manual approval. Pause the mailbox automation to cancel pending handoffs and reminders. Already claimed sends cannot be recalled.

Treat sender matches as routing hints. Even agreement between the envelope, From and reply address does not authenticate a sender. Only use non-sensitive acknowledgements for explicitly authorized contacts. Each template has a fixed subject and body. No mail content is interpolated. Automatic replies use a per-thread limit and rolling 24-hour mailbox and recipient limits. Unconfirmed results are never retried automatically. See the [configuration and guardrails](docs/automation.md).
