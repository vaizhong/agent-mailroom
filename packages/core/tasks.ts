import type { Summary } from "./contracts";
import type { FlowState } from "./automation";
export interface TaskRule {
  field: "subject" | "sender";
  contains: string;
  category: string;
}
export interface TaskSettings {
  enabled: boolean;
  revision: string | null;
  rules: TaskRule[];
}
export type TaskState = "open" | "working" | "done";
export interface Task extends Summary {
  seq: number;
  category: string;
  owner: string | null;
  ownerName: string | null;
  flow: FlowState | null;
  due: number | null;
  nextOwner: string | null;
  state: TaskState;
  updated: number;
  revision: string;
  note: string;
}
export interface TaskQuery {
  mailbox: string;
  view?: TaskState | "mine" | "all" | "reminded";
  category?: string;
  before?: number;
}
export interface TaskPage {
  items: Task[];
  next: number | null;
}
export interface TaskEvent {
  actor: string;
  action: string;
  owner: string | null;
  note: string;
  at: number;
}
export interface TaskChange {
  mailbox: string;
  id: string;
  revision: string;
  action: "claim" | "release" | "complete";
  note?: string;
}
