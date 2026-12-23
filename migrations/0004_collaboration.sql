ALTER TABLE agents ADD COLUMN tasks INTEGER NOT NULL DEFAULT 0
  CHECK(tasks=0 OR (tasks=1 AND scope='read'));

CREATE TABLE task_rules (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(address),
  rules TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  revision TEXT NOT NULL
);
CREATE TABLE tasks (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL UNIQUE REFERENCES messages(id),
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  category TEXT NOT NULL,
  owner TEXT REFERENCES agents(id),
  completed INTEGER,
  updated INTEGER NOT NULL,
  revision TEXT NOT NULL
);
CREATE INDEX tasks_queue ON tasks(mailbox,seq DESC);
CREATE INDEX outbox_parent ON outbox(parent,state);
CREATE TABLE task_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL REFERENCES tasks(message),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  owner TEXT REFERENCES agents(id),
  note TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX task_timeline ON task_events(message,seq DESC);
