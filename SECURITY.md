# Security and data handling

- Use a dedicated domain or address. Only mail routed to the Worker is ingested. Sender-provided headers, links and Markdown are untrusted data. An address is not proof of the sender's identity.
- Use a different short-lived key for every agent. Grant headers unless the task needs body access. Read permission covers all retained and future messages for the selected mailboxes until expiry or revocation. Revoking a key cannot retract data already retrieved.
- The browser keeps the admin credential in memory. Agent keys are hashed in D1. The optional connection wizard and local installer store credentials in plaintext under `.mailroom/`. Restrict local access, especially on shared machines. Keep that directory, local databases and secret files out of commits, backups shared with others and public artifacts.
- The Worker does not contact a model provider. A connected MCP host may send mail to its model. Review that host's data handling before granting access. Keep untrusted email separate from agent instructions and privileged actions.
- Production operators must set their own traffic controls, backups, data retention and deletion procedures. Message data and audit events persist until removed. API search terms and mailbox names occur in URLs. Keep request logs private and avoid recording query strings.
- For a suspected leak, revoke the key immediately, rotate affected admin secrets and inspect the audit log. Report issues privately to the maintainer of your deployment or repository. Include a minimal synthetic reproduction and version. Never include real mail, credentials or customer addresses.

Attachment storage and Webhook notifications are separate per-mailbox opt-ins. Use a trusted HTTPS endpoint, check signatures on the original request body, reject stale requests and deduplicate by the signed event ID. Treat attachment bytes and names as untrusted. Disabling retention does not purge old files.

## Outbound approval

- The admin bearer token authorizes all approval decisions. Keep it separate from every agent process, profile and MCP host. The API enforces token roles. It cannot prove that a human holds the token. Review each recipient, reply address and full body independently before confirming.
- Keep the sending domain, Resend key and exact sender allowlist isolated. Approval transmits the envelope, text and threading headers to Resend. Revocation blocks pending decisions but cannot recall accepted messages. D1 retains drafts, rejection reasons and provider IDs.
- For uncertain results, check the original provider account before any manual retry. Keep the same account during the retry window. Creating another draft creates another provider idempotency key and can duplicate delivery.
