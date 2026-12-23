CREATE TABLE mailboxes (
  address TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('headers','read')),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  revoked INTEGER
);
CREATE TABLE grants (
  agent TEXT NOT NULL REFERENCES agents(id),
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  PRIMARY KEY(agent,mailbox)
);
CREATE TABLE messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  received INTEGER NOT NULL,
  plain TEXT NOT NULL,
  markdown TEXT NOT NULL
);
CREATE INDEX messages_inbox ON messages(mailbox, seq DESC);
CREATE TABLE audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  mailbox TEXT,
  target TEXT,
  at INTEGER NOT NULL
);
