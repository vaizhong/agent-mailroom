ALTER TABLE agents ADD COLUMN outbound TEXT NOT NULL DEFAULT 'none'
  CHECK (outbound='none' OR (scope='read' AND outbound IN ('reply','compose')));
ALTER TABLE messages ADD COLUMN reply_address TEXT;
ALTER TABLE messages ADD COLUMN internet_id TEXT;
ALTER TABLE messages ADD COLUMN thread_refs TEXT;

CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  agent TEXT NOT NULL REFERENCES agents(id),
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  request_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  parent TEXT REFERENCES messages(id),
  in_reply_to TEXT,
  thread_refs TEXT,
  state TEXT NOT NULL CHECK (state IN ('pending','rejected','cancelled','sending','sent','failed','unknown','simulated')),
  reason TEXT,
  provider_id TEXT,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  approved INTEGER,
  revision TEXT NOT NULL,
  UNIQUE(agent,request_id)
);
CREATE INDEX outbox_queue ON outbox(state,seq);
CREATE INDEX outbox_by_agent ON outbox(agent,seq DESC);
