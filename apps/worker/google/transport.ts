import { version } from "../../../package.json";
import {
  googleMcpHeaders,
  googleMcpUrl,
  googleMcpVersion,
  type GoogleResult,
} from "../../../packages/core/google";
import { Problem, type Env } from "../auth";
import { seal, unseal } from "../sources/vault";

type Tool = "search_threads" | "get_thread" | "list_drafts" | "create_draft";
interface Page {
  index: number;
  token?: string;
}
interface Continuation {
  tool: Tool;
  state: string;
  expires: number;
  round: number;
  page?: Page;
}
interface Choice {
  enum: string[];
  enumNames: string[];
  title: string;
}
interface RequestForm {
  method: string;
  params: {
    mode: string;
    message: string;
    requestedSchema: { properties: { approval_choice: Choice } };
  };
}
interface Rpc<T> {
  id: number;
  error?: { code: number };
  result?: {
    resultType?: string;
    inputRequests?: Record<string, RequestForm>;
    requestState?: string;
    isError?: boolean;
    structuredContent?: T;
  };
}
type Prompt = Extract<GoogleResult, { type: "prompt" | "denied" }>;
export async function resume(env: Env, binding: string, ticket: string) {
  const raw = await unseal(env, {
    mailbox: binding,
    provider: "google-prompt",
    secret: ticket,
  }).catch(() => {
    throw new Problem(409, "Google approval does not match");
  });
  const prior = JSON.parse(raw) as Continuation;
  if (prior.expires <= Date.now())
    throw new Problem(409, "Google approval expired");
  return prior;
}

export interface Interaction {
  env: Env;
  token: string;
  binding: string;
  previous?: Continuation;
  allow?: boolean;
}

// Google uses stateless form elicitation. Replay only this exact operation
// with the opaque requestState, never grant persistent or broader access.
export async function call<T>(
  ctx: Interaction,
  name: Tool,
  args: object,
  page?: Page,
): Promise<{ value: T } | { prompt: Prompt }> {
  const { token, env, binding, previous, allow } = ctx;
  const prior = previous?.tool === name ? previous : undefined;
  const id = (prior?.round ?? 0) + 1;
  const method = "tools/call";
  const res = await fetch(googleMcpUrl, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: {
      ...googleMcpHeaders({ method, name }),
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        name,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": googleMcpVersion,
          "io.modelcontextprotocol/clientInfo": {
            name: "Agent Mailroom",
            version,
          },
          "io.modelcontextprotocol/clientCapabilities": {
            elicitation: { form: {} },
          },
        },
        ...(prior
          ? {
              requestState: prior.state,
              inputResponses: {
                approval_choice: {
                  action: "accept",
                  content: {
                    approval_choice: allow ? "ALLOW_ONCE" : "DENY_ONCE",
                  },
                },
              },
            }
          : {}),
      },
    }),
  });
  if (res.status === 429) throw new Problem(429, "Google rate limit");
  if (res.status === 401)
    throw new Problem(410, "Google authorization expired");
  if (res.status === 403) throw new Problem(424, "Access denied by Google");
  if (!res.ok) throw new Problem(502, "Google MCP unavailable");
  const rpc = await res.json<Rpc<T>>();
  if (prior && allow === false) return { prompt: { type: "denied" } };
  const r = rpc.result;
  if (rpc.id !== id || rpc.error || !r || r.isError)
    throw new Problem(424, "Google MCP did not complete the action");
  if (r.resultType === "input_required") {
    const form = r.inputRequests?.approval_choice;
    const choice = form?.params?.requestedSchema?.properties?.approval_choice;
    if (
      !form ||
      form.method !== "elicitation/create" ||
      form.params.mode !== "form" ||
      Object.keys(r.inputRequests!).length !== 1 ||
      !choice ||
      !Array.isArray(choice.enum) ||
      !choice.enum.includes("ALLOW_ONCE") ||
      !choice.enum.includes("DENY_ONCE") ||
      typeof r.requestState !== "string" ||
      !r.requestState ||
      r.requestState.length > 16384 ||
      id > 4
    )
      throw new Problem(424, "Unsupported Google approval request");
    const label = (value: string) =>
      choice.enumNames?.[choice.enum.indexOf(value)];
    const accept = label("ALLOW_ONCE"),
      deny = label("DENY_ONCE");
    if (!accept || !deny || !choice.title || !form.params.message)
      throw new Problem(424, "Missing Google approval details");
    const state: Continuation = {
      tool: name,
      state: r.requestState,
      expires: Date.now() + 120000,
      round: id,
      page,
    };
    const ticket = await seal(
      env,
      { mailbox: binding, provider: "google-prompt" },
      JSON.stringify(state),
    );
    return {
      prompt: {
        type: "prompt",
        ticket,
        allow: accept,
        deny,
        question: choice.title,
        message: form.params.message,
      },
    };
  }
  if (!r.structuredContent)
    throw new Problem(502, "Invalid Google MCP response");
  return { value: r.structuredContent };
}
