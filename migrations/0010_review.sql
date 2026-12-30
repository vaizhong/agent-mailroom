-- A review acknowledges a specific inbound message and reply record.
-- NULL means the original parent. Existing pending replies are rechecked too.
ALTER TABLE messages ADD COLUMN body_conflict INTEGER NOT NULL DEFAULT 0 CHECK (body_conflict IN (0,1));
ALTER TABLE outbox ADD COLUMN reviewed_message TEXT REFERENCES messages(id);
ALTER TABLE outbox ADD COLUMN approved_revision TEXT;
ALTER TABLE outbox ADD COLUMN reviewed_task TEXT;
ALTER TABLE outbox ADD COLUMN reviewed_through INTEGER;
ALTER TABLE outbox ADD COLUMN reviewed_reply INTEGER NOT NULL DEFAULT 0;
UPDATE outbox SET reviewed_task=(SELECT revision FROM tasks WHERE message=outbox.parent AND updated<=outbox.created)
  WHERE parent IS NOT NULL AND agent IS NOT NULL;

CREATE TABLE draft_versions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  draft TEXT NOT NULL REFERENCES outbox(id),
  revision TEXT NOT NULL UNIQUE,
  previous TEXT NOT NULL,
  body TEXT NOT NULL,
  actor TEXT NOT NULL,
  reason TEXT NOT NULL,
  reviewed_message TEXT REFERENCES messages(id),
  reviewed_reply INTEGER NOT NULL,
  reviewed_task TEXT,
  reviewed_through INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX versions_by_draft ON draft_versions(draft,seq DESC);

-- Claim and receipt are committed together, before the network call.
-- NULL draft records a reply that the reviewer confirmed in another client.
CREATE TABLE reply_receipts (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL REFERENCES messages(id),
  draft TEXT UNIQUE REFERENCES outbox(id),
  at INTEGER NOT NULL
);
CREATE INDEX replies_by_message ON reply_receipts(message,seq DESC);
CREATE UNIQUE INDEX external_reply ON reply_receipts(message) WHERE draft IS NULL;
INSERT INTO reply_receipts(message,draft,at)
  SELECT parent,id,coalesce(approved,updated) FROM outbox
  WHERE parent IS NOT NULL AND agent IS NOT NULL
    AND state IN ('sent','simulated','sending','unknown')
  ORDER BY coalesce(approved,updated),seq;

-- A backfill advances the review boundary but must not replace the newest customer message.
CREATE INDEX review_order ON messages(mailbox,conversation,received DESC,seq DESC);
CREATE VIEW reply_context AS
SELECT o.id, m.id AS latest, b.seq AS throughSeq, m.received, m.sender, m.body_conflict, t.revision AS taskRevision,
       coalesce(r.seq,0) AS receipt, r.at AS replied, r.draft AS response, a.name AS responder,
       CASE WHEN r.seq IS NULL THEN NULL WHEN r.draft IS NULL THEN 'external'
            ELSE other.state END AS result,
       coalesce(o.reviewed_message,o.parent)<>m.id
         OR coalesce(o.reviewed_through,original.seq)<>b.seq
         OR o.reviewed_reply<>coalesce(r.seq,0)
         OR o.reviewed_task IS NOT t.revision
         OR (o.reviewed_message IS NULL AND (m.body_conflict=1 OR original.body_conflict=1)) AS stale
FROM outbox o
JOIN messages original ON original.id=o.parent
LEFT JOIN tasks t ON t.message=o.parent
JOIN messages b ON b.seq=(
  SELECT max(n.seq) FROM messages n WHERE n.mailbox=o.mailbox AND n.conversation=o.conversation
)
JOIN messages m ON m.seq=(
  SELECT n.seq FROM messages n WHERE n.mailbox=o.mailbox AND n.conversation=o.conversation
  ORDER BY n.received DESC,n.seq DESC LIMIT 1
)
LEFT JOIN reply_receipts r ON r.seq=(
  SELECT x.seq FROM reply_receipts x LEFT JOIN outbox sent ON sent.id=x.draft
  WHERE x.message=m.id AND (x.draft IS NULL OR (x.draft<>o.id AND sent.state<>'failed'))
  ORDER BY x.seq DESC LIMIT 1
)
LEFT JOIN outbox other ON other.id=r.draft
LEFT JOIN agents a ON a.id=other.agent;
