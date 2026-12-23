export interface Mailbox {
  address: string;
  label: string;
  count: number;
  latest: number | null;
}
export type Scope = "headers" | "read";
export interface Agent {
  id: string;
  name: string;
  scope: Scope;
  created: number;
  expires: number;
  revoked: number | null;
  mailboxes: string[];
}
export interface Entry {
  actor: string;
  action: string;
  mailbox: string | null;
  target: string | null;
  at: number;
}
export interface Summary {
  id: string;
  sender: string;
  subject: string;
  received: number;
  mailbox: string;
}
export interface Page {
  items: Summary[];
  next: string | null;
}
export type Format = "markdown" | "text";
export interface Message extends Summary {
  format: Format;
  content: string;
  nextOffset: number | null;
  untrusted: true;
}
export interface Query {
  mailbox: string;
  q?: string;
  before?: string;
  after?: string;
  limit?: number;
}
export interface Read {
  mailbox: string;
  id: string;
  format?: Format;
  offset?: number;
  limit?: number;
}
