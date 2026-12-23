import { authorize, type Env, Problem } from "./auth";
import { acceptMail } from "./receive";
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
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === "/v1/health") return json({ version: "1.0.0" });
    try {
      if (!url.pathname.startsWith("/v1/"))
        throw new Problem(404, "Unknown endpoint");
      const path = url.pathname.slice(3);
      const actor = await authorize(request, env);
      if (path.startsWith("/admin/"))
        return json(await manage(env.DB, actor, request, path));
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
  async email(message: ForwardableEmailMessage, env: Env) {
    await acceptMail(env.DB, message);
  },
};
