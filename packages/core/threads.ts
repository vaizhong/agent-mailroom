import type { State } from "./outbox";
export type Folder =
  | "inbox"
  | "sent"
  | "pending"
  | "starred"
  | "archive"
  | "all"
  | "unread"
  | "unanswered"
  | "tasks";
export interface MailFlags {
  starred: boolean;
  unread: boolean;
  archived: boolean;
  labels: string[];
  through: number;
}
export interface MailEntry {
  bodyConflict: boolean;
  id: string;
  subject: string;
  peer: string;
  at: number;
  state: State | "received";
  task: boolean;
  files: boolean;
}
export interface Conversation extends MailEntry, MailFlags {
  mailbox: string;
  count: number;
  pending: number;
  taskCount: number;
  ownerName: string | null;
  preview: string;
}
export interface ThreadPage {
  items: Conversation[];
  next: string | null;
  labels: string[];
}
export interface ThreadDetail extends MailFlags {
  latest: string | null;
  answered: number | null;
  items: MailEntry[];
  next: string | null;
}
export interface MailAction {
  action:
    | "answered"
    | "star"
    | "unstar"
    | "read"
    | "unread"
    | "archive"
    | "restore"
    | "label"
    | "unlabel";
  label?: string;
  through?: number;
}
export interface MailTarget {
  mailbox: string;
  id: string;
}
