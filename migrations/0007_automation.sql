CREATE TABLE automation_settings (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(address),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  rules TEXT NOT NULL,
  revision TEXT NOT NULL
);

-- One matched rule per new message. Only pending transitions have a live timer.
CREATE TABLE automation_runs (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  message TEXT NOT NULL UNIQUE REFERENCES messages(id),
  rule TEXT NOT NULL,
  created INTEGER NOT NULL,
  label TEXT,
  starred INTEGER NOT NULL,
  category TEXT,
  first_owner TEXT REFERENCES agents(id),
  assigned INTEGER NOT NULL DEFAULT 0,
  next_owner TEXT REFERENCES agents(id),
  due INTEGER,
  flow TEXT CHECK(flow IN ('waiting','handed_off','reminded','cancelled','unavailable','review')),
  finished INTEGER,
  skipped TEXT
);
CREATE INDEX automation_recent ON automation_runs(mailbox,seq DESC);
CREATE INDEX automation_due ON automation_runs(due,seq) WHERE flow='waiting' AND due IS NOT NULL;
CREATE INDEX automation_pending ON automation_runs(mailbox,rule) WHERE flow='waiting';

-- SQLite requires a table rebuild to allow a system reply with no Agent identity.
-- Keep existing sequence numbers, request IDs, revisions and all previous indexes.
CREATE TABLE outbox_v23 (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  agent TEXT REFERENCES agents(id),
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
  conversation TEXT,
  automation TEXT,
  CHECK ((agent IS NOT NULL AND automation IS NULL)
    OR (agent IS NULL AND automation IS NOT NULL AND parent IS NOT NULL AND approved IS NULL
        AND state IN ('sending','sent','failed','unknown','simulated'))),
  UNIQUE(agent,request_id)
);
INSERT INTO outbox_v23(seq,id,agent,mailbox,request_id,recipient,subject,body,parent,
  in_reply_to,thread_refs,state,reason,provider_id,created,updated,approved,revision,conversation)
SELECT seq,id,agent,mailbox,request_id,recipient,subject,body,parent,
  in_reply_to,thread_refs,state,reason,provider_id,created,updated,approved,revision,conversation FROM outbox;
DROP TABLE outbox;
ALTER TABLE outbox_v23 RENAME TO outbox;
CREATE INDEX outbox_queue ON outbox(state,seq);
CREATE INDEX outbox_by_agent ON outbox(agent,seq DESC);
CREATE INDEX outbox_parent ON outbox(parent,state);
CREATE INDEX draft_conversation ON outbox(mailbox,conversation,updated DESC);
CREATE INDEX draft_activity ON outbox(mailbox,updated DESC,seq DESC);
CREATE INDEX auto_reply_window ON outbox(mailbox,created,recipient) WHERE automation IS NOT NULL;
CREATE UNIQUE INDEX auto_reply_thread ON outbox(mailbox,conversation) WHERE automation IS NOT NULL;
