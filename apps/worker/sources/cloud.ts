import { maxMessageBytes } from "../receive";
import { gmailBase, gmailProfile, graphBase, readApi } from "./oauth";
import {
  batchSize,
  pageOf,
  SyncFailure,
  type Cursor,
  type Page,
  type RemoteMail,
} from "./protocol";

async function bounded(response: Response, limit: number) {
  if (!response.body) throw new SyncFailure("protocol");
  const reader = response.body.getReader();
  const pieces = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    pieces.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const piece of pieces) {
    bytes.set(piece, offset);
    offset += piece.byteLength;
  }
  return bytes;
}

interface GmailChange {
  messagesAdded?: { message: { id: string } }[];
  labelsAdded?: { message: { id: string }; labelIds: string[] }[];
}
function gmailMessage(id: string, access: string, since: number): RemoteMail {
  return {
    remote: id,
    async load() {
      const path =
        "/messages/" +
        encodeURIComponent(id) +
        "?format=raw&fields=raw,internalDate,labelIds";
      const res = await readApi(gmailBase + path, access, [404]);
      if (res.status === 404) return "gone";
      const bytes = await bounded(
        res,
        Math.ceil(maxMessageBytes / 3) * 4 + 65536,
      );
      if (!bytes) return "size";
      const value = JSON.parse(new TextDecoder().decode(bytes)) as {
        raw: string;
        internalDate: string;
        labelIds?: string[];
      };
      if (
        !value.labelIds?.includes("INBOX") ||
        value.labelIds.includes("DRAFT")
      )
        return "gone";
      const received = Number(value.internalDate);
      if (received < since) return "gone";
      const binary = atob(value.raw.replace(/-/g, "+").replace(/_/g, "/"));
      if (binary.length > maxMessageBytes) return "size";
      const raw = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) raw[i] = binary.charCodeAt(i);
      return { raw, received };
    },
  };
}

export async function gmailPage(access: string, cursor: Cursor): Promise<Page> {
  const state = cursor.gmail!;
  const query = new URLSearchParams({ maxResults: String(batchSize) });
  if (state.page) query.set("pageToken", state.page);
  if (state.initial) {
    query.set("labelIds", "INBOX");
    query.set("q", "after:" + Math.floor(cursor.since / 1000));
    const response = await readApi(gmailBase + "/messages?" + query, access);
    const data = await response.json<{
      messages?: { id: string }[];
      nextPageToken?: string;
    }>();
    const items = (data.messages ?? [])
      .reverse()
      .map((m) => gmailMessage(m.id, access, cursor.since));
    const next = {
      since: cursor.since,
      gmail: {
        history: state.history,
        initial: !!data.nextPageToken,
        page: data.nextPageToken,
      },
    };
    return pageOf(cursor, items, next, !!data.nextPageToken);
  }
  query.set("startHistoryId", state.history);
  query.append("historyTypes", "messageAdded");
  query.append("historyTypes", "labelAdded");
  query.set("labelId", "INBOX");
  const response = await readApi(gmailBase + "/history?" + query, access, [
    404,
  ]);
  if (response.status === 404) {
    // A history ID can expire. Snapshot the new baseline before re-reading the window.
    const profile = await gmailProfile(access);
    return gmailPage(access, {
      since: cursor.since,
      gmail: { history: profile.historyId, initial: true },
    });
  }
  const data = await response.json<{
    history?: GmailChange[];
    historyId: string;
    nextPageToken?: string;
  }>();
  if (!data.historyId) throw new SyncFailure("protocol");
  const ids = new Set<string>();
  for (const h of data.history ?? []) {
    for (const e of h.messagesAdded ?? []) ids.add(e.message.id);
    for (const e of h.labelsAdded ?? [])
      if (e.labelIds.includes("INBOX")) ids.add(e.message.id);
  }
  const next = {
    since: data.nextPageToken
      ? cursor.since
      : Math.max(cursor.since, Date.now() - 86400000),
    gmail: {
      initial: false,
      history: data.nextPageToken ? state.history : data.historyId,
      page: data.nextPageToken,
    },
  };
  return pageOf(
    cursor,
    Array.from(ids, (id) => gmailMessage(id, access, cursor.since)),
    next,
    !!data.nextPageToken,
  );
}

interface GraphMessage {
  id: string;
  receivedDateTime: string;
  isDraft?: boolean;
  "@removed"?: object;
}

const inbox = graphBase + "/mailFolders/inbox/messages";
export async function outlookPage(
  access: string,
  cursor: Cursor,
): Promise<Page> {
  const params = new URLSearchParams({
    $select: "id,receivedDateTime,isDraft",
    $filter: "receivedDateTime ge " + new Date(cursor.since).toISOString(),
    $orderby: "receivedDateTime desc",
  });
  const url = cursor.outlook ?? inbox + "/delta?" + params;
  if (new URL(url).origin !== "https://graph.microsoft.com")
    throw new SyncFailure("protocol");
  const res = await readApi(url, access, [410]);
  if (res.status === 410 && cursor.outlook)
    return outlookPage(access, { since: cursor.since });
  if (!res.ok) throw new SyncFailure("protocol");
  const data = await res.json<{
    value: GraphMessage[];
    "@odata.nextLink"?: string;
    "@odata.deltaLink"?: string;
  }>();
  const page = data["@odata.nextLink"];
  const outlook = page ?? data["@odata.deltaLink"];
  if (!outlook || new URL(outlook).origin !== "https://graph.microsoft.com")
    throw new SyncFailure("protocol");
  const active = new Map<string, GraphMessage>();
  for (const m of data.value) {
    // Folder delta can also include read-state changes outside the requested window.
    if (
      m["@removed"] ||
      m.isDraft ||
      Date.parse(m.receivedDateTime) < cursor.since
    )
      active.delete(m.id);
    else active.set(m.id, m);
  }
  const items = [...active.values()].reverse().map(
    (message): RemoteMail => ({
      remote: message.id,
      async load() {
        const response = await readApi(
          inbox + "/" + encodeURIComponent(message.id) + "/$value",
          access,
          [404],
        );
        if (response.status === 404) return "gone";
        const raw = await bounded(response, maxMessageBytes);
        return raw
          ? { raw, received: Date.parse(message.receivedDateTime) }
          : "size";
      },
    }),
  );
  return pageOf(
    cursor,
    items,
    {
      outlook,
      since: page
        ? cursor.since
        : Math.max(cursor.since, Date.now() - 86400000),
    },
    !!page,
  );
}
