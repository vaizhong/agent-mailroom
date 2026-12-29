-- Keep the last attempt and failure streak across restarts and deployments.
ALTER TABLE mail_sources ADD COLUMN attempted INTEGER;
ALTER TABLE mail_sources ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mail_sources ADD COLUMN blocked_until INTEGER;
UPDATE mail_sources SET blocked_until=due WHERE error='throttled';
UPDATE mail_sources SET attempted=synced WHERE error IS NULL;
UPDATE mail_sources SET failures=1 WHERE error IS NOT NULL;
CREATE TABLE source_scheduler (
  id INTEGER PRIMARY KEY CHECK(id=1),
  last_tick INTEGER NOT NULL
);
CREATE INDEX receipt_totals ON source_receipts(mailbox,provider,message,skipped);
