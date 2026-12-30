import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

test("V2.5 upgrade protects old pending replies and isolates historical Gmail without deleting data", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const apply = (name) => db.exec(readFileSync("migrations/" + name, "utf8"));
  for (const file of readdirSync("migrations")
    .filter((f) => /^000[1-9]_/.test(f))
    .sort())
    apply(file);
  db.exec(
    "INSERT INTO agents(id,name,scope,key_hash,created,expires,tasks,outbound) VALUES('a','QA','read','test-only',1,999999,1,'reply')",
  );
  for (const key of ["native", "old", "answered", "gmail", "removed", "auto"]) {
    const box = key + "@example.test";
    db.prepare("INSERT INTO mailboxes VALUES(?,?,1)").run(box, key);
    db.prepare("INSERT INTO grants VALUES('a',?)").run(box);
    db.prepare(
      "INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation) VALUES(?,?,'u@example.test','Order',5,'Keep','Keep','thread')",
    ).run(key, box);
    db.prepare(
      "INSERT INTO outbox(id,agent,mailbox,request_id,recipient,subject,body,parent,state,created,updated,revision,conversation) VALUES(?,'a',?,?,'u@example.test','Reply','Original',?,'pending',8,8,?,'thread')",
    ).run(key + "-reply", box, key, key, key + "-rev");
  }
  db.exec(
    "INSERT INTO tasks(message,mailbox,category,owner,updated,revision) VALUES('native','native@example.test','Order','a',7,'task')",
  );
  db.exec(
    "INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation) VALUES('update','old@example.test','u@example.test','Order',9,'Cancel','Cancel','thread')",
  );
  db.exec(
    "INSERT INTO outbox(id,agent,mailbox,request_id,recipient,subject,body,parent,state,approved,created,updated,revision,conversation) VALUES('first','a','answered@example.test','prior','u@example.test','Re','Done','answered','sent',6,6,7,'done','thread')",
  );
  db.exec(
    "INSERT INTO outbox(id,automation,mailbox,request_id,recipient,subject,body,parent,state,created,updated,revision,conversation) VALUES('ack','Received','auto@example.test','notice','u@example.test','Re','Auto','auto','sent',6,7,'auto','thread')",
  );
  db.exec(
    "INSERT INTO mail_sources(mailbox,provider,secret,cursor,connected,due) VALUES('gmail@example.test','gmail','encrypted','{}',1,1)",
  );
  db.exec(
    "INSERT INTO source_receipts(mailbox,provider,remote,message) VALUES('gmail@example.test','gmail','1','gmail'),('removed@example.test','gmail','2','removed')",
  );
  const snapshot = () =>
    db
      .prepare("SELECT id,mailbox,body,state,revision FROM outbox ORDER BY id")
      .all();
  const prior = snapshot();
  apply("0010_review.sql");
  apply("0011_google.sql");
  assert.deepEqual(snapshot(), prior);
  assert.equal(db.prepare("SELECT count(*) n FROM messages").get().n, 7);
  const state = (key) =>
    db
      .prepare("SELECT stale,result FROM reply_context WHERE id=?")
      .get(key + "-reply");
  assert.equal(state("native").stale, 0);
  assert.equal(state("old").stale, 1);
  assert.equal(state("answered").result, "sent");
  assert.equal(state("answered").stale, 1);
  assert.equal(state("auto").stale, 0);
  assert.deepEqual(
    db
      .prepare("SELECT mailbox FROM manual_google ORDER BY mailbox")
      .all()
      .map((m) => m.mailbox),
    ["gmail@example.test", "removed@example.test"],
  );
  assert.equal(db.prepare("SELECT count(*) n FROM grants").get().n, 6);
  assert.equal(db.prepare("SELECT count(*) n FROM agent_grants").get().n, 4);
  assert.equal(
    db.prepare("SELECT count(*) n FROM messages WHERE google_copy=2").get().n,
    2,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
