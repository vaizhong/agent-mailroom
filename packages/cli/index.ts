import { Mailroom } from "../sdk/index";

const [command, mailbox, value] = process.argv.slice(2);
async function run() {
  if (!command || command === "--help")
    return "mailroom  boxes | list <mailbox> | search <mailbox> <text> | read <mailbox> <id>";
  const api = new Mailroom(
    process.env.MAILROOM_URL ?? "",
    process.env.MAILROOM_KEY ?? "",
  );
  if (command === "boxes") return api.mailboxes();
  if (command === "list" && mailbox) return api.list({ mailbox });
  if (command === "search" && mailbox && value)
    return api.list({ mailbox, q: value });
  if (command === "read" && mailbox && value)
    return api.read({ mailbox, id: value });
  throw new Error("Invalid arguments. Use --help.");
}
run()
  .then((data) => console.log(JSON.stringify(data, null, 2)))
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
