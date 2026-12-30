import * as z from "zod/mini";
import type { Draft, State } from "./outbox";

const line = (limit: number) =>
  z
    .string()
    .check(
      z.trim(),
      z.maxLength(limit),
      z.regex(/^[^\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]+$/),
    );
const transition = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal("complete"), agent: z.uuid() }),
  z.strictObject({
    on: z.literal("timeout"),
    minutes: z.int().check(z.minimum(5), z.maximum(43200)),
    agent: z.optional(z.uuid()),
  }),
  z.strictObject({
    on: z.literal("schedule"),
    time: z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)),
    utcOffset: z.int().check(z.minimum(-720), z.maximum(840)),
    weekdays: z.boolean(),
    agent: z.optional(z.uuid()),
  }),
]);
export const automationRule = z
  .strictObject({
    name: line(48),
    enabled: z.boolean(),
    match: z
      .strictObject({
        sender: z.optional(line(254)),
        subject: z.optional(line(100)),
        body: z.optional(line(100)),
      })
      .check(z.refine((m) => !!(m.sender || m.subject || m.body))),
    label: z.optional(line(32)),
    star: z.optional(z.boolean()),
    task: z.optional(
      z.strictObject({
        category: line(32),
        owner: z.optional(z.uuid()),
        next: z.optional(transition),
      }),
    ),
    reply: z.optional(
      z.strictObject({
        subject: line(120),
        text: z
          .string()
          .check(z.trim(), z.maxLength(2000), z.regex(/^[^\0]+$/)),
        mode: z.enum(["demo", "resend"]),
      }),
    ),
  })
  .check(
    z.refine((r) => !!(r.label || r.star || r.task || r.reply)),
    z.refine((r) => !r.reply || !!r.match.sender),
    z.refine((r) => !r.task?.next?.agent || r.task.owner !== r.task.next.agent),
  );

export const automationConfig = z
  .strictObject({
    enabled: z.boolean(),
    revision: z.nullable(z.uuid()),
    rules: z.array(automationRule).check(z.maxLength(20)),
  })
  .check(
    z.refine(
      ({ rules }) => new Set(rules.map((r) => r.name)).size === rules.length,
    ),
  );

export type AutomationRule = z.infer<typeof automationRule>;
export type Transition = z.infer<typeof transition>;
export type AutomationConfig = z.infer<typeof automationConfig>;
export type AutomationMode = Draft["mode"];
export interface AutomationSettings extends AutomationConfig {
  mode: AutomationMode;
  waiting: number;
}
export type FlowState =
  | "waiting"
  | "handed_off"
  | "reminded"
  | "cancelled"
  | "unavailable"
  | "review";
export type SkipReason =
  | "conflict"
  | "imported"
  | "automatic"
  | "address"
  | "thread"
  | "mode"
  | "cooldown"
  | "limit";
export interface AutomationRun {
  seq: number;
  id: string;
  message: string;
  rule: string;
  subject: string;
  created: number;
  label: string | null;
  starred: boolean;
  category: string | null;
  firstOwner: string | null;
  assigned: boolean;
  nextOwner: string | null;
  due: number | null;
  flow: FlowState | null;
  finished: number | null;
  skipped: SkipReason | null;
  reply: State | null;
}
export interface RunPage {
  items: AutomationRun[];
  next: number | null;
}
