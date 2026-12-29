import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

test("upgrading a V2.3 mailbox keeps permissions, thread state, tasks and active timers", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const apply = (name) => db.exec(readFileSync("migrations/" + name, "utf8"));
  for (const name of readdirSync("migrations")
    .filter((f) => /^000[1-7]_/.test(f))
    .sort())
    apply(name);
  db.exec(`
    INSERT INTO mailboxes VALUES('sales@example.test','Sales',1);
    INSERT INTO agents(id,name,scope,key_hash,created,expires,tasks) VALUES('a','Sales','read','synthetic',1,999999,1);
    INSERT INTO grants VALUES('a','sales@example.test');
    INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation)
      VALUES('m','sales@example.test','c@example.test','Order',5,'Mail','Mail','thread');
    INSERT INTO mail_flags VALUES('sales@example.test','thread',1,1,0);
    INSERT INTO tasks(message,mailbox,category,owner,updated,revision) VALUES('m','sales@example.test','Order','a',7,'1');
    INSERT INTO automation_runs(id,mailbox,message,rule,created,starred,first_owner,assigned,due,flow)
      VALUES('run','sales@example.test','m','Order',5,1,'a',1,99,'waiting');
  `);
  const list = (table) => db.prepare("SELECT * FROM " + table).all();
  const snapshot = () =>
    [
      "mailboxes",
      "messages",
      "mail_flags",
      "grants",
      "agents",
      "tasks",
      "automation_runs",
    ].map(list);
  const before = snapshot();
  apply("0008_sources.sql");
  assert.deepEqual(snapshot(), before);
  for (const table of ["mail_sources", "mailbox_owners", "source_receipts"])
    assert.deepEqual(list(table), []);
  db.exec(`INSERT INTO mail_sources(mailbox,provider,secret,cursor,connected,due,synced,error)
    VALUES('sales@example.test','gmail','sealed','{"since":3,"offset":5}',1,100,10,'throttled')`);
  apply("0009_source_health.sql");
  assert.deepEqual(snapshot(), before);
  const [source] = list("mail_sources");
  assert.equal(source.cursor, '{"since":3,"offset":5}');
  assert.equal(source.secret, "sealed");
  assert.equal(source.blocked_until, 100);
  assert.equal(source.failures, 1);
  assert.equal(source.attempted, null);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
