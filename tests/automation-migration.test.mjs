import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

test("V2.2 upgrade preserves all outbound states, indexes, task ownership, audit and defaults", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const apply = (name) => db.exec(readFileSync("migrations/" + name, "utf8"));
  for (const name of readdirSync("migrations")
    .filter((f) => /^000[1-6]_/.test(f))
    .sort())
    apply(name);
  db.exec(`INSERT INTO mailboxes VALUES ('box@example.test','Test',1);
    INSERT INTO agents(id,name,scope,key_hash,created,expires,outbound,tasks) VALUES ('agent','Agent','read','synthetic',1,9999,'reply',1);
    INSERT INTO grants VALUES ('agent','box@example.test');
    INSERT INTO messages(id,mailbox,sender,subject,received,plain,markdown,conversation) VALUES
      ('msg','box@example.test','k@example.test','Test',5,'Test','Test','thread');
    INSERT INTO tasks(message,mailbox,category,owner,updated,revision) VALUES ('msg','box@example.test','Case','agent',7,'rev');
    INSERT INTO audit(actor,action,mailbox,target,at) VALUES('agent','task.claim','box@example.test','msg',7);`);
  const states = [
    "pending",
    "cancelled",
    "rejected",
    "sending",
    "simulated",
    "sent",
    "failed",
    "unknown",
  ];
  const insert =
    db.prepare(`INSERT INTO outbox(seq,id,agent,mailbox,request_id,recipient,subject,body,
    parent,in_reply_to,thread_refs,state,reason,provider_id,created,updated,approved,revision,conversation)
    VALUES (?,?,'agent','box@example.test',?,'k@example.test','Test','Message','msg','<m@example.test>',
      '<m@example.test>',?,'note',?,8,9,?,'snapshot','thread')`);
  for (const [i, s] of states.entries())
    insert.run(
      i * 2 + 2,
      "id-" + s,
      s,
      s,
      s === "sent" ? "provider" : null,
      i > 2 ? 8 : null,
    );
  const all = (sql) => db.prepare(sql).all();
  const before = all("SELECT * FROM outbox ORDER BY seq");
  const related = () =>
    ["agents", "grants", "tasks", "messages", "audit"].map((table) =>
      all("SELECT * FROM " + table),
    );
  const others = related();
  const indexes = () =>
    all(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='outbox'",
    ).map((i) => i.name);
  const original = indexes();
  apply("0007_automation.sql");
  assert.deepEqual(
    all("SELECT * FROM outbox ORDER BY seq").map((row) => ({ ...row })),
    before.map((row) => ({ ...row, automation: null })),
  );
  assert.deepEqual(related(), others);
  for (const name of original) assert.ok(indexes().includes(name), name);
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
  for (const table of ["automation_settings", "automation_runs"])
    assert.deepEqual(all("SELECT * FROM " + table), []);
  db.exec(`INSERT INTO outbox(id,agent,mailbox,request_id,recipient,subject,body,state,created,updated,revision)
    VALUES ('new','agent','box@example.test','new','k@example.test','Hello','Text','pending',12,12,'new')`);
  assert.ok(
    all("SELECT seq FROM outbox WHERE id='new'")[0].seq > before.at(-1).seq,
  );
  assert.throws(
    () =>
      db.exec("UPDATE outbox SET agent=NULL,automation='Auto' WHERE id='new'"),
    /CHECK constraint failed/,
  );
});
