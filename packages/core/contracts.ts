import type { Outbound } from "./outbox";
export type * from "./outbox";
export type * from "./tasks";
export type * from "./automation";
export interface Mailbox {
  agentRestricted?: boolean;
  legacyGoogle?: number;
  address: string;
  label: string;
  count: number;
  latest: number | null;
}
export type Scope = "headers" | "read";
export interface Agent {
  tasks: boolean;
  outbound: Outbound;
  attachments: boolean;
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
  bodyConflict: boolean;
  canReply: boolean;
  attachments?: FileInfo[];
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

export interface FileInfo {
  part: number;
  filename: string;
  mime: string;
  size: number;
  available: boolean;
}
export interface FileData extends Omit<FileInfo, "available"> {
  content: string;
  encoding: "base64";
  untrusted: true;
}
export interface DeliveryInfo {
  message: string;
  received: number;
  attempts: number;
  status: number | null;
  state: "pending" | "delivered" | "cancelled" | "failed";
  due: number | null;
}
export interface InboundSettings {
  mailbox: string;
  attachments: boolean;
  notify: boolean;
  host: string | null;
  destination: string | null;
  deliveries: DeliveryInfo[];
}
