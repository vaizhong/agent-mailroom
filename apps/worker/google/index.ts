import * as z from "zod/mini";
import {
  addressOf,
  digest,
  input,
  type Env,
  Problem,
  recipientOf,
} from "../auth";
import { draftText } from "../drafts";
import { convertHtml } from "../../../packages/core/mail";
import { selectContent } from "../../../packages/core/content";
import type {
  GoogleOperation,
  GoogleResult,
} from "../../../packages/core/google";
import { access, open } from "./session";
import { call, resume, type Interaction } from "./transport";

const id = z.string().check(z.minLength(1), z.maxLength(256));
const operation = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("search"),
    query: z.string().check(z.trim(), z.minLength(1), z.maxLength(250)),
  }),
  z.strictObject({ type: z.literal("thread"), threadId: id }),
  z.strictObject({
    type: z.literal("draft"),
    threadId: id,
    messageId: id,
    confirmedTo: id,
    subject: z.string().check(z.maxLength(512)),
    text: z.string(),
  }),
]);
const payload = z.strictObject({
  mailbox: id,
  session: z.string().check(z.maxLength(16384)),
  operation,
  answer: z.optional(
    z.strictObject({
      ticket: z.string().check(z.maxLength(32768)),
      allow: z.boolean(),
    }),
  ),
});
interface Message {
  id: string;
  sender: string;
  subject?: string;
  snippet?: string;
  plaintextBody?: string;
  htmlBody?: string;
  labelIds?: string[];
}
interface Thread {
  id: string;
  messages: Message[];
  messageCount?: number;
}
interface DraftList {
  drafts?: { threadId: string }[];
  nextPageToken?: string;
  omittedContent?: unknown;
}

// get_thread excludes drafts. Check metadata separately and stop if the
// account is too large or Google hides results. No draft content is retained.
async function checkDrafts(ctx: Interaction, threadId: string) {
  let page = ctx.previous?.page ?? { index: 0 };
  while (page.index < 4) {
    const result = await call<DraftList>(
      ctx,
      "list_drafts",
      {
        view: "DRAFT_VIEW_METADATA_ONLY",
        pageSize: 50,
        pageToken: page.token,
      },
      page,
    );
    if ("prompt" in result) return result.prompt;
    const { drafts = [], nextPageToken, omittedContent } = result.value;
    if (
      omittedContent ||
      drafts.some((d) => !d.threadId || d.threadId === threadId)
    )
      throw new Problem(412, "Check existing Gmail drafts");
    if (!nextPageToken) return;
    page = { index: page.index + 1, token: nextPageToken };
    ctx = { ...ctx, previous: undefined, allow: undefined };
  }
  throw new Problem(412, "Cannot verify all Gmail drafts");
}

function read(
  thread: Thread,
  mailbox: string,
): Extract<GoogleResult, { type: "thread" }> {
  const items = thread.messages.map((m) => {
    const body = selectContent(
      m.plaintextBody ?? "",
      convertHtml(m.htmlBody ?? ""),
    );
    return {
      id: m.id,
      sender: m.sender,
      subject: m.subject ?? "",
      text: body.plain,
      conflict: body.bodyConflict,
    };
  });
  const last = thread.messages.at(-1);
  const sender = recipientOf(last?.sender);
  const eligible =
    sender &&
    sender.toLowerCase() !== mailbox &&
    !items.at(-1)?.conflict &&
    Array.isArray(last?.labelIds) &&
    !last.labelIds.some((id) =>
      ["SENT", "DRAFT", "SPAM", "TRASH"].includes(id),
    ) &&
    !thread.messages.some((m) => m.labelIds?.includes("DRAFT")) &&
    (thread.messageCount === undefined || thread.messageCount === items.length);
  return {
    type: "thread",
    threadId: thread.id,
    items,
    replyTo: eligible ? sender : null,
  };
}

async function execute(
  ctx: Interaction,
  op: GoogleOperation,
  mailbox: string,
  drafts: boolean,
): Promise<GoogleResult> {
  if (op.type === "search") {
    const result = await call<{ threads?: Thread[] }>(ctx, "search_threads", {
      query: op.query,
      pageSize: 8,
      view: "THREAD_VIEW_SUMMARY",
    });
    if ("prompt" in result) return result.prompt;
    return {
      type: "search",
      items: (result.value.threads ?? []).map((t) => {
        const m = t.messages.at(-1);
        return {
          threadId: t.id,
          subject: m?.subject ?? "",
          sender: m?.sender ?? "",
          snippet: m?.snippet ?? "",
        };
      }),
    };
  }
  if (
    op.type === "draft" &&
    (!drafts ||
      !draftText(op.text) ||
      recipientOf(op.confirmedTo) !== op.confirmedTo)
  )
    throw new Problem(
      424,
      "Draft creation requires separate consent and a confirmed recipient",
    );
  // The sealed continuation binds the checks to the exact session,
  // thread, body, recipient and pagination position.
  if (
    op.type === "thread" ||
    !ctx.previous ||
    ctx.previous.tool === "get_thread"
  ) {
    const result = await call<Thread>(ctx, "get_thread", {
      threadId: op.threadId,
      messageFormat: "FULL_CONTENT",
    });
    if ("prompt" in result) return result.prompt;
    if (result.value.id !== op.threadId || !result.value.messages?.length)
      throw new Problem(409, "Gmail thread unavailable");
    const current = read(result.value, mailbox);
    if (op.type === "thread") return current;
    const latest = current.items.at(-1)!;
    if (
      latest.id !== op.messageId ||
      latest.subject !== op.subject ||
      current.replyTo !== op.confirmedTo
    )
      throw new Problem(409, "Gmail thread changed");
  }
  if (ctx.previous?.tool !== "create_draft") {
    const prompt = await checkDrafts(ctx, op.threadId);
    if (prompt) return prompt;
  }
  const result = await call<{ id: string; threadId: string }>(
    ctx,
    "create_draft",
    {
      replyToMessageId: op.messageId,
      to: [op.confirmedTo],
      subject: op.subject,
      body: op.text,
      includeSignature: false,
    },
  );
  if ("prompt" in result) return result.prompt;
  if (!result.value.id || result.value.threadId !== op.threadId)
    throw new Problem(502, "Check the draft in Gmail");
  return { type: "draft", id: result.value.id, threadId: op.threadId };
}

export async function google(env: Env, request: Request, path: string) {
  if (request.method !== "POST") throw new Problem(405, "Use POST");
  const data = await input(request);
  const mailbox = addressOf(data.mailbox);
  try {
    if (path === "/admin/google/session")
      return await open(env, request, mailbox, data);
    if (path !== "/admin/google/call")
      throw new Problem(404, "Unknown Google operation");
    const parsed = payload.safeParse(data);
    if (!parsed.success) throw new Problem(400, "Invalid Google operation");
    const { session, operation, answer } = parsed.data;
    const { token, drafts } = await access(env, mailbox, session);
    const binding = await digest(JSON.stringify([session, operation]));
    const previous = answer
      ? await resume(env, binding, answer.ticket)
      : undefined;
    return await execute(
      { env, token, binding, previous, allow: answer?.allow },
      operation,
      mailbox,
      drafts,
    );
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(502, "Google operation could not be verified");
  }
}
