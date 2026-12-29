import { connect } from "cloudflare:sockets";
import type { ImapProvider } from "../../../packages/core/sources";
import { maxMessageBytes } from "../receive";
import { ImapWire } from "./imap-wire";
import {
  batchSize,
  SyncFailure,
  type Cursor,
  type Page,
  type RemoteMail,
} from "./protocol";

const hosts = { qq: "imap.qq.com", "163": "imap.163.com" };
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

function quote(value: string) {
  if (!/^[!-~]+$/.test(value)) throw new SyncFailure("credentials");
  return '"' + value.replace(/["\\]/g, "\\$&") + '"';
}

type Inbox = { wire: ImapWire; validity: number; next: number };

export async function withImap<T>(
  provider: ImapProvider,
  mailbox: string,
  password: string,
  run: (inbox: Inbox) => Promise<T>,
) {
  const socket = connect(
    { hostname: hosts[provider], port: 993 },
    { secureTransport: "on", allowHalfOpen: false },
  );
  const close = () => socket.close().catch(() => {});
  const timer = setTimeout(close, 30000);
  try {
    await socket.opened;
    const wire = new ImapWire(socket);
    if (!/^\* OK\b/i.test(await wire.line())) throw new SyncFailure("protocol");
    await wire.command("LOGIN " + quote(mailbox) + " " + quote(password));
    const caps = await wire.command("CAPABILITY");
    // NetEase requires a client identity before opening the folder.
    if (provider === "163" || caps.lines.some((l) => /\bID\b/i.test(l)))
      await wire.command(
        'ID ("name" "Agent Mailroom" "version" "2.4" "vendor" "Agent Mailroom")',
      );
    const response = (await wire.command("EXAMINE INBOX")).lines.join("\n");
    const validity = Number(response.match(/\[UIDVALIDITY (\d+)\]/i)?.[1]);
    const next = Number(response.match(/\[UIDNEXT (\d+)\]/i)?.[1]);
    if (
      !validity ||
      !next ||
      !Number.isSafeInteger(validity) ||
      !Number.isSafeInteger(next)
    )
      throw new SyncFailure("protocol");
    return await run({ wire, validity, next });
  } finally {
    clearTimeout(timer);
    await close();
  }
}

// Keep a bounded UID window. The high-water mark belongs to that SEARCH,
// even if the next connection sees newer arrivals in the same folder.
async function search({ wire, validity, next }: Inbox, cursor: Cursor) {
  const previous = cursor.imap?.validity === validity ? cursor.imap : undefined;
  if (previous?.pending)
    return { uids: previous.pending, until: previous.next };
  const lower = previous?.next ?? 1;
  if (lower >= next) return { uids: [], until: next };

  // SINCE compares calendar days in the server timezone. Filter the exact
  // instant against INTERNALDATE after fetching the small metadata page.
  const date = new Date(cursor.since - 86400000);
  const since = [
    date.getUTCDate(),
    months[date.getUTCMonth()],
    date.getUTCFullYear(),
  ].join("-");
  const result = await wire.command(
    "UID SEARCH UID " + lower + ":" + (next - 1) + " SINCE " + since,
  );
  const matches = result.lines.find((l) => /^\* SEARCH\b/i.test(l));
  if (!matches) throw new SyncFailure("protocol");
  const uids = matches
    .split(/\s+/)
    .slice(2)
    .map(Number)
    .filter((uid) => Number.isSafeInteger(uid) && uid >= lower && uid < next)
    .sort((a, b) => a - b);
  const limit = 100;
  return uids.length > limit
    ? { uids: uids.slice(0, limit), until: uids[limit - 1] + 1 }
    : { uids, until: next };
}

export async function imapPage(inbox: Inbox, cursor: Cursor): Promise<Page> {
  const { wire, validity, next } = inbox;
  const { uids, until } = await search(inbox, cursor);
  const pending = uids.slice(batchSize);
  const checkpoint: Cursor = {
    since: cursor.since,
    imap: { validity, next: until, ...(pending.length ? { pending } : {}) },
  };
  const more = pending.length > 0 || until < next;
  const ids = uids.slice(0, batchSize);
  if (!ids.length) return { items: [], next: checkpoint, more: false };
  const metadata = await wire.command(
    "UID FETCH " + ids.join(",") + " (UID RFC822.SIZE INTERNALDATE)",
  );
  const items: RemoteMail[] = [];
  for (const line of metadata.lines) {
    if (!/^\* \d+ FETCH /i.test(line)) continue;
    const uid = Number(line.match(/\bUID (\d+)/i)?.[1]);
    if (!ids.includes(uid)) continue;
    const size = Number(line.match(/\bRFC822\.SIZE (\d+)/i)?.[1]);
    const received = Date.parse(
      line.match(/\bINTERNALDATE "([^"]+)"/i)?.[1] ?? "",
    );
    if (!Number.isSafeInteger(size) || !Number.isFinite(received))
      throw new SyncFailure("protocol");
    if (received < cursor.since) continue;
    items.push({
      remote: validity + ":" + uid,
      async load() {
        if (size > maxMessageBytes) return "size";
        const response = await wire.command(
          "UID FETCH " + uid + " (UID BODY.PEEK[])",
        );
        if (!response.body) return "gone";
        if (Number(response.lines.join(" ").match(/\bUID (\d+)/i)?.[1]) !== uid)
          throw new SyncFailure("protocol");
        return { raw: response.body, received };
      },
    });
  }
  return { items, next: checkpoint, more };
}
