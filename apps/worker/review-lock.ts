// Shared by the atomic task and draft writes. Only bind positions are interpolated.
// A pending draft stops blocking handoff when its author loses access.
export function noReview(message: "?3" | "?8", now: "?1" | "?11") {
  return `NOT EXISTS (
    SELECT 1 FROM outbox o LEFT JOIN agents a ON a.id=o.agent
    WHERE o.parent=${message} AND (
      (o.state='sending' AND o.updated>${now}-60000)
      OR (o.state='pending' AND a.revoked IS NULL AND a.expires>${now}
        AND a.outbound!='none' AND EXISTS(
          SELECT 1 FROM agent_grants g WHERE g.agent=a.id AND g.mailbox=o.mailbox
        ))
    )
  )`;
}
