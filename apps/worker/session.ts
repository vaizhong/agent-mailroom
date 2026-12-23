import { admin, authorize, digest, Problem, type Env } from "./auth";

const cookie = "__Host-mailroom";
const lifetime = 8 * 60 * 60;

function check(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (
    url.protocol !== "https:" ||
    request.headers.get("X-Mailroom-Console") !== "1" ||
    ((request.method !== "GET" || origin) && origin !== url.origin)
  ) {
    throw new Problem(403, "Same-origin console required");
  }
}

async function key(request: Request, env: Env, value?: string) {
  const id =
    value ??
    request.headers
      .get("Cookie")
      ?.match(/(?:^|;\s*)__Host-mailroom=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!id || !(env.ADMIN_TOKEN?.length >= 32))
    throw new Problem(401, "Sign in again");
  return digest([new URL(request.url).origin, env.ADMIN_TOKEN, id].join("\n"));
}

export async function consoleActor(request: Request, env: Env) {
  check(request);
  const found = await env.DB.prepare(
    "SELECT 1 FROM console_sessions WHERE digest=? AND expires>?",
  )
    .bind(await key(request, env), Date.now())
    .first();
  if (!found) throw new Problem(401, "Sign in again");
  return admin;
}

export async function session(request: Request, env: Env) {
  check(request);
  let id = "";
  if (request.method === "POST") {
    if ((await authorize(request, env)).scope !== "admin")
      throw new Problem(403, "Admin only");
    id = crypto.randomUUID();
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM console_sessions WHERE expires<=?").bind(now),
      env.DB.prepare("INSERT INTO console_sessions VALUES(?,?)").bind(
        await key(request, env, id),
        now + lifetime * 1000,
      ),
    ]);
  } else if (request.method === "DELETE") {
    if (request.headers.get("Cookie")?.includes(cookie + "="))
      await env.DB.prepare("DELETE FROM console_sessions WHERE digest=?")
        .bind(await key(request, env))
        .run();
  } else throw new Problem(405, "Unsupported operation");
  return Response.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "private, no-store",
        "Set-Cookie":
          cookie +
          "=" +
          id +
          "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          (id ? lifetime : 0),
      },
    },
  );
}
