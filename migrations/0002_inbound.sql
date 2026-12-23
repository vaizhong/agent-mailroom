ALTER TABLE agents ADD COLUMN attachments INTEGER NOT NULL DEFAULT 0
  CHECK (attachments=0 OR (attachments=1 AND scope='read'));

CREATE TABLE inbound_settings (
  mailbox TEXT PRIMARY KEY REFERENCES mailboxes(address) ON DELETE CASCADE,
  attachments INTEGER NOT NULL CHECK (attachments IN (0,1)),
  destination TEXT
);

CREATE TABLE attachments (
  message TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  content TEXT,
  PRIMARY KEY (message,part)
);

CREATE TABLE deliveries (
  message TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  mailbox TEXT NOT NULL REFERENCES inbound_settings(mailbox) ON DELETE CASCADE,
  destination TEXT NOT NULL,
  received INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending',
  due INTEGER,
  status INTEGER
);
CREATE INDEX deliveries_due ON deliveries(due) WHERE due IS NOT NULL;
CREATE INDEX deliveries_mailbox ON deliveries(mailbox,received DESC);
