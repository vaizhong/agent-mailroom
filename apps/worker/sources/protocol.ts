import type { Provider, SyncError } from "../../../packages/core/sources";

export const batchSize = 5;
export interface Cursor {
  since: number;
  gmail?: { history: string; initial: boolean; page?: string };
  outlook?: string;
  imap?: { validity: number; next: number };
  offset?: number;
}

export interface Connection {
  mailbox: string;
  provider: Provider;
  secret: string;
  cursor: string;
  lease: string;
}

export type RemoteMail = {
  remote: string;
  load: () => Promise<
    { raw: Uint8Array<ArrayBuffer>; received: number } | "size" | "gone"
  >;
};
export interface Page {
  items: RemoteMail[];
  next: Cursor;
  more: boolean;
}

export class SyncFailure extends Error {
  constructor(
    readonly reason: SyncError,
    readonly retryAfterMs?: number,
  ) {
    super(reason);
  }
}

// One history record can include many messages. Advance its continuation only
// after every item in that page is either imported or accounted for.
export function pageOf(
  cursor: Cursor,
  items: RemoteMail[],
  next: Cursor,
  more: boolean,
): Page {
  const offset = cursor.offset ?? 0;
  const end = offset + batchSize;
  return {
    items: items.slice(offset, end),
    next: end < items.length ? { ...cursor, offset: end } : next,
    more: more || end < items.length,
  };
}
