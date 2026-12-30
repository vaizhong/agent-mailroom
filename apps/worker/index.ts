import { version } from "../../package.json";
import { runSources } from "./sources/sync";
import { consoleActor, session } from "./session";
import { workspace } from "./workspace";
import { tasks } from "./tasks";
import { outbox } from "./outbox";
import { authorize, type Env, Problem } from "./auth";
import { dispatch } from "./webhooks";
import { acceptMail } from "./receive";
import { finishDelivery } from "./delivery";
import { runTimers } from "./automation/schedule";
import { inbox } from "./inbox";
import { manage } from "./admin";

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/v1/health") return json({ version });
    try {
      if (!url.pathname.startsWith("/v1/"))
        throw new Problem(404, "Unknown endpoint");
      const path = url.pathname.slice(3);
      if (path === "/session") return await session(request, env);
      const useSession =
        !request.headers.has("Authorization") &&
        request.headers.has("X-Mailroom-Console");
      const actor = useSession
        ? await consoleActor(request, env)
        : await authorize(request, env);
      if (path === "/threads" || path.startsWith("/threads/"))
        return json(await workspace(env.DB, actor, request, path));
      if (/^\/tasks(?:\/|$)/.test(path))
        return json(await tasks(env.DB, actor, request, path));
      if (/^\/(?:admin\/)?outbox(?:\/|$)/.test(path))
        return json(await outbox(env, actor, request, path));
      if (path.startsWith("/admin/"))
        return json(await manage(env, actor, request, path, ctx));
      if (request.method !== "GET")
        throw new Problem(405, "Read-only endpoint");
      if (path === "/me") return json(actor);
      return json(await inbox(env.DB, actor, path, url.searchParams));
    } catch (error) {
      if (error instanceof Problem)
        return json({ error: error.message }, error.status);
      console.error(
        "mailroom.request_failed",
        error instanceof Error ? error.name : "Error",
      );
      return json({ error: "Internal error" }, 500);
    }
  },
  async scheduled(event: ScheduledController, env: Env) {
    // The inbox poll runs every minute. Retain the five-minute timer and webhook cadence.
    if (
      event.cron === "* * * * *" &&
      Math.floor(event.scheduledTime / 60000) % 5 !== 0
    )
      return runSources(env);
    await Promise.all([dispatch(env), runTimers(env.DB), runSources(env)]);
  },
  async email(
    message: ForwardableEmailMessage,
    env: Env,
    ctx: ExecutionContext,
  ) {
    const result = await acceptMail(env, message);
    if (result?.webhook) ctx.waitUntil(dispatch(env, result.webhook));
    if (result?.reply) {
      const { item, revision } = result.reply;
      ctx.waitUntil(finishDelivery(env, { id: "system" }, item, revision));
    }
  },
};
