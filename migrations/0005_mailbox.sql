ALTER TABLE messages ADD COLUMN conversation TEXT;
UPDATE messages SET conversation=CASE
  WHEN thread_refs IS NOT NULL THEN substr(thread_refs,1,instr(thread_refs||' ',' ')-1)
  ELSE coalesce(internet_id,id) END;
CREATE INDEX message_conversation ON messages(mailbox,conversation,seq DESC);
CREATE INDEX mailbox_recent ON messages(mailbox,received DESC,id DESC);
CREATE INDEX message_reference ON messages(mailbox,internet_id);

ALTER TABLE outbox ADD COLUMN conversation TEXT;
UPDATE outbox SET conversation=coalesce((SELECT conversation FROM messages WHERE id=outbox.parent AND mailbox=outbox.mailbox),id);
CREATE INDEX draft_conversation ON outbox(mailbox,conversation,updated DESC);

CREATE INDEX draft_activity ON outbox(mailbox,updated DESC,seq DESC);
CREATE INDEX task_activity ON tasks(mailbox,updated DESC,seq DESC);

CREATE TABLE mail_flags (
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  conversation TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  starred INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(mailbox,conversation)
);
CREATE TABLE mail_labels (
  mailbox TEXT NOT NULL REFERENCES mailboxes(address),
  conversation TEXT NOT NULL,
  label TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY(mailbox,conversation,label)
);
CREATE INDEX mailbox_labels ON mail_labels(mailbox,label);
