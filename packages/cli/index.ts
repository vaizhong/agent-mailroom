import { readFile, writeFile } from "node:fs/promises";
import type { TaskQuery } from "../core/tasks";
import { Mailroom } from "../sdk/index";

const [command, mailbox, value, part, path] = process.argv.slice(2);
async function run() {
  if (!command || command === "--help")
    return "mailroom  boxes | list <mailbox> | search <mailbox> <text> | thread <mailbox> <id> | read <mailbox> <id> | download <mailbox> <id> <part> <path> | compose <file.json> | reply <file.json> | tasks <mailbox> [mine|open|working|reminded|done|all] | task <mailbox> <id> | claim|release|complete <mailbox> <id> <revision> [note] | outbox | draft <id> | cancel <id> <revision>";
  const api = new Mailroom(
    process.env.MAILROOM_URL ?? "",
    process.env.MAILROOM_KEY ?? "",
  );
  if ((command === "compose" || command === "reply") && mailbox) {
    const input = JSON.parse(await readFile(mailbox, "utf8"));
    return api[command](input);
  }
  if (command === "tasks" && mailbox) {
    if (
      value &&
      !["mine", "open", "working", "done", "reminded", "all"].includes(value)
    )
      throw new Error("Unknown task view");
    return api.tasks({ mailbox, view: value as TaskQuery["view"] });
  }
  if (command === "task" && mailbox && value) return api.task(mailbox, value);
  if (
    (command === "claim" || command === "release" || command === "complete") &&
    mailbox &&
    value &&
    part
  )
    return api.changeTask({
      mailbox,
      id: value,
      revision: part,
      action: command,
      note: path,
    });
  if (command === "outbox") return api.outbox();
  if (command === "draft" && mailbox) return api.draft(mailbox);
  if (command === "cancel" && mailbox && value)
    return api.cancel(mailbox, value);
  if (command === "boxes") return api.mailboxes();
  if (command === "list" && mailbox) return api.list({ mailbox });
  if (command === "search" && mailbox && value)
    return api.list({ mailbox, q: value });
  if (command === "thread" && mailbox && value)
    return api.thread({ mailbox, id: value });
  if (command === "read" && mailbox && value)
    return api.read({ mailbox, id: value });
  if (
    command === "download" &&
    mailbox &&
    value &&
    path &&
    /^(?:[1-9]|1[0-6])$/.test(part)
  ) {
    const file = await api.attachment({
      mailbox,
      id: value,
      part: Number(part),
    });
    await writeFile(path, Buffer.from(file.content, "base64"), {
      flag: "wx",
      mode: 0o600,
    });
    return { path, size: file.size };
  }
  throw new Error("Invalid arguments. Use --help.");
}
run()
  .then((data) => console.log(JSON.stringify(data, null, 2)))
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
