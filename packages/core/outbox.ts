export type Outbound = "none" | "reply" | "compose";
export type State =
  | "pending"
  | "rejected"
  | "cancelled"
  | "sending"
  | "sent"
  | "failed"
  | "unknown"
  | "simulated"
  | "inactive";
export interface Submission {
  mailbox: string;
  requestId: string;
  text: string;
}
export interface Compose extends Submission {
  to: string;
  subject: string;
}
export interface Reply extends Submission {
  replyToId: string;
}
export interface DraftSummary {
  needsReview?: boolean;
  seq: number;
  id: string;
  agent: string | null;
  automation: string | null;
  name: string;
  mailbox: string;
  to: string;
  subject: string;
  parent: string | null;
  state: State;
  created: number;
  updated: number;
}
export interface ReplyContext {
  through: number;
  taskRevision: string | null;
  latest: string;
  replyTo: string | null;
  received: number;
  sender: string;
  receipt: number;
  replied: number | null;
  responder: string | null;
  result: "external" | "sending" | "sent" | "unknown" | "simulated" | null;
  stale: boolean;
  conflict: boolean;
}
export interface DraftVersion {
  revision: string;
  previous: string;
  reviewedMessage: string | null;
  reviewedReply: number;
  reviewedTask: string | null;
  reviewedThrough: number | null;
  body: string;
  actor: string;
  reason: string;
  at: number;
}
export interface Draft extends DraftSummary {
  text: string;
  reason: string | null;
  providerId: string | null;
  approved: number | null;
  approvedRevision: string | null;
  revision: string;
  originalSender: string | null;
  mode: "demo" | "resend" | "disabled";
  retryable: boolean;
  /** Only returned to reviewers. Revisions store the previous text. */
  versions?: DraftVersion[];
  context?: ReplyContext;
  confirmRecipient: boolean;
}
export interface DraftPage {
  items: DraftSummary[];
  next: number | null;
  pending: number;
}
export interface OutboxQuery {
  view?: "pending" | "history" | "all";
  before?: number;
}
