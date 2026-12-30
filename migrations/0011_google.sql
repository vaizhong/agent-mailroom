-- No historical Google connection implicitly attests to internal use.
ALTER TABLE mail_sources ADD COLUMN google_internal INTEGER NOT NULL DEFAULT 0 CHECK(google_internal IN (0,1));
-- 0 independent copy, 1 newly imported Google copy, 2 legacy import of uncertain provenance.
ALTER TABLE messages ADD COLUMN google_copy INTEGER NOT NULL DEFAULT 0 CHECK(google_copy IN (0,1,2));
UPDATE messages SET google_copy=2 WHERE id IN (
  SELECT message FROM source_receipts WHERE provider='gmail' AND message IS NOT NULL
) AND NOT EXISTS (SELECT 1 FROM source_receipts r WHERE r.mailbox=messages.mailbox
  AND r.provider<>'gmail' AND r.message=messages.id);
CREATE INDEX google_copies ON messages(mailbox,google_copy) WHERE google_copy>0;

-- Whole-mailbox isolation also covers grants issued before an import, including
-- historical imports left on disk by older releases after disconnection.
CREATE VIEW manual_google AS
  SELECT b.address mailbox FROM mailboxes b LEFT JOIN mail_sources s ON s.mailbox=b.address
  WHERE (s.provider='gmail' AND (s.google_internal=0 OR s.error='credentials'))
    OR (coalesce(s.provider,'')<>'gmail' AND EXISTS (
      SELECT 1 FROM source_receipts r WHERE r.mailbox=b.address AND r.provider='gmail'));
CREATE VIEW agent_grants AS
  SELECT g.agent,g.mailbox FROM grants g
  WHERE NOT EXISTS (SELECT 1 FROM manual_google m WHERE m.mailbox=g.mailbox);
