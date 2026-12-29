import type { Provider, SyncError } from "../../../packages/core/sources";

export const batchSize = 5;
export interface Cursor {
  since: number;
  gmail?: { history: string; initial: boolean; page?: string };
  outlook?: string;
  imap?: { validity: number; next: number; pending?: number[] };
  pending?: {
    items: { id: string; received?: number }[];
    next: Cursor;
    more: boolean;
  };
}

export interface Connection {
  mailbox: string;
  provider: Provider;
  secret: string;
  cursor: string;
  lease: string;
  paused: number;
  failures: number;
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
