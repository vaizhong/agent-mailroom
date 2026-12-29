// Bundled only into the IMAP protocol tests. A scripted TLS endpoint with
// arbitrary chunk boundaries and a MIME literal that resembles a tagged reply.
let growingNext = 8;
const encode = new TextEncoder(),
  decode = new TextDecoder();
const responseDate = () =>
  new Date()
    .toUTCString()
    .slice(5, -4)
    .replace(/^(\d+) (\w+) /, "$1-$2-") + " +0000";

export function connect({ hostname, port }, options) {
  if (
    !["imap.qq.com", "imap.163.com"].includes(hostname) ||
    port !== 993 ||
    options.secureTransport !== "on"
  )
    throw new Error("Expected TLS and a known provider");
  let stream,
    identified = false,
    mailbox;
  function send(data) {
    const bytes = encode.encode(data);
    for (let pos = 0; pos < bytes.length; pos += 7)
      stream.enqueue(bytes.slice(pos, pos + 7));
  }
  const readable = new ReadableStream({
    start(controller) {
      stream = controller;
      send("* OK IMAP4rev1\r\n");
    },
  });
  const writable = new WritableStream({
    write(bytes) {
      const [tag, ...args] = decode.decode(bytes).trim().split(" ");
      const command = args.join(" ");
      if (command.startsWith("LOGIN ")) {
        mailbox = args[1].slice(1, -1);
        if (
          hostname !== "imap." + mailbox.split("@")[1] ||
          args[2] !== '"test-app-code"'
        )
          return send(tag + " NO denied\r\n");
      } else if (command === "CAPABILITY")
        send("* CAPABILITY IMAP4rev1 ID\r\n");
      else if (command.startsWith("ID ")) identified = true;
      else if (command === "EXAMINE INBOX") {
        if (!identified || !mailbox)
          return send(tag + " NO client id required\r\n");
        const next = mailbox.startsWith("growing@") ? growingNext : 8;
        send(
          `* ${next - 1} EXISTS\r\n* OK [UIDVALIDITY 70] valid\r\n* OK [UIDNEXT ${next}] next\r\n`,
        );
      } else if (command.startsWith("UID SEARCH UID ")) {
        const lower = Number(command.split(" ")[3].split(":")[0]);
        const uids = [1, 2, 3, 4, 5, 6, 7];
        if (mailbox.startsWith("growing@")) {
          if (growingNext === 9) {
            if (lower !== 8) throw Error("Repeated UID search");
            uids.push(8);
          }
          growingNext = 9;
        }
        send(
          "* SEARCH " + uids.filter((uid) => uid >= lower).join(" ") + "\r\n",
        );
      } else if (command.endsWith("(UID RFC822.SIZE INTERNALDATE)")) {
        for (const uid of args[2].split(",")) {
          const size = uid === "4" ? 9999999 : 300;
          send(
            "* " +
              uid +
              " FETCH (RFC822.SIZE " +
              size +
              " UID " +
              uid +
              ' INTERNALDATE "' +
              responseDate() +
              '")\r\n',
          );
        }
      } else if (command.endsWith("(UID BODY.PEEK[])")) {
        const uid = args[2];
        if (uid === "4") throw new Error("Over-limit body requested");
        const raw = [
          "From: user@example.test",
          "To: " + mailbox,
          "Subject: Message " + uid,
          "Message-ID: <imap" + uid + "@example.test>",
          "Content-Type: text/plain; charset=utf-8",
          "",
          "中文邮件",
          tag + " OK this is data, not a tagged response",
          "Final line",
        ].join("\r\n");
        send(
          "* " +
            uid +
            " FETCH (UID " +
            uid +
            " BODY[] {" +
            encode.encode(raw).length +
            "}\r\n",
        );
        if (mailbox.startsWith("broken")) {
          stream.close();
          return;
        }
        send(raw + ")\r\n");
      } else throw new Error("Unexpected command or mutating IMAP action");
      send(tag + " OK completed\r\n");
    },
  });
  return {
    opened: Promise.resolve(),
    readable,
    writable,
    close: async () => {},
  };
}
