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
export interface Draft extends DraftSummary {
  text: string;
  reason: string | null;
  providerId: string | null;
  approved: number | null;
  revision: string;
  originalSender: string | null;
  mode: "demo" | "resend" | "disabled";
  retryable: boolean;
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
