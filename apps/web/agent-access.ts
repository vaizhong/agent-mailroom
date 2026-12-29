import type { Agent } from "../../packages/core/contracts";

export function hasMailboxAccess(agent: Agent, mailbox: string) {
  return (
    !agent.revoked &&
    agent.expires > Date.now() &&
    agent.mailboxes.includes(mailbox)
  );
}

export function taskAgents(agents: Agent[], mailbox: string) {
  return agents.filter(
    (a) => a.scope === "read" && a.tasks && hasMailboxAccess(a, mailbox),
  );
}
