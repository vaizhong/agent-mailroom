-- One pull connection per address. Disconnecting keeps local mail and receipt history.
CREATE TABLE mail_sources (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(address),
  provider TEXT NOT NULL CHECK(provider IN ('gmail','outlook','qq','163')),
  secret TEXT NOT NULL,
  cursor TEXT NOT NULL,
  connected INTEGER NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
  synced INTEGER,
  due INTEGER NOT NULL,
  error TEXT,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX source_schedule ON mail_sources(paused,due);
CREATE TABLE source_receipts (
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  provider TEXT NOT NULL,
  remote TEXT NOT NULL,
  message TEXT REFERENCES messages(id),
  skipped TEXT,
  PRIMARY KEY(mailbox,provider,remote)
);
CREATE TABLE mailbox_owners (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(address),
  agent TEXT NOT NULL REFERENCES agents(id)
);
CREATE INDEX unified_recent ON messages(received DESC,id DESC);
CREATE INDEX unified_draft_activity ON outbox(updated DESC,seq DESC);
CREATE INDEX unified_task_activity ON tasks(updated DESC,seq DESC);
CREATE INDEX thread_recent ON messages(mailbox,conversation,received DESC,id DESC);
