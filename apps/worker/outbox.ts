import { Problem, type Actor, type Env, input } from "./auth";
import {
  active,
  event,
  listDrafts,
  lookup,
  present,
  submit,
  retryWindow,
} from "./drafts";
import { finishDelivery } from "./delivery";
import { claimReceipt, freshReply, reviewDetails, revise } from "./review";

export async function outbox(
  env: Env,
  actor: Actor,
  request: Request,
  path: string,
) {
  const admin = actor.scope === "admin";
  if (
    path.startsWith("/admin/") !== admin ||
    (!admin && actor.outbound === "none")
  )
    throw new Problem(403, "Outbound access denied");
  const route = path.replace(/^\/admin/, "");
  const db = env.DB;
  if (route === "/outbox") {
    if (request.method === "GET")
      return listDrafts(env, actor, new URL(request.url).searchParams);
    if (!admin && request.method === "POST")
      return submit(env, actor, await input(request));
    throw new Problem(405, "Unsupported operation");
  }
  const match = route.match(
    /^\/outbox\/([a-f0-9-]{36})(?:\/(approve|reject|cancel|retry|revise))?$/,
  );
  if (!match) throw new Problem(404, "Unknown draft");
  const [, id, action] = match;
  if (!action && request.method === "GET")
    return reviewDetails(env, actor, await lookup(env, actor, id));
  if (!action || request.method !== "POST")
    throw new Problem(405, "Unsupported operation");
  if ((action === "cancel") === admin)
    throw new Problem(403, "Decision not permitted");
  const data = await input(request);
  const row = await lookup(env, actor, id);
  const draft = present(env, row);
  const now = Date.now(),
    rev = crypto.randomUUID();
  const retry = action === "retry";
  if (
    data.revision !== row.revision ||
    (retry ? !draft.retryable : row.state !== "pending")
  )
    throw new Problem(409, "Review is stale or not actionable");
  if (action === "revise") return revise(env, actor, row, data);
  const sending = action === "approve" || retry;
  if (sending && (draft.mode === "disabled" || data.mode !== draft.mode))
    throw new Problem(409, "Review the current delivery mode");
  if (
    Object.keys(data).some(
      (key) =>
        ![
          "revision",
          ...(sending && draft.confirmRecipient ? ["confirmedTo"] : []),
          ...(sending ? ["mode"] : action === "reject" ? ["reason"] : []),
        ].includes(key),
    )
  )
    throw new Problem(400, "A decision cannot modify the message");
  if (sending && draft.confirmRecipient && data.confirmedTo !== draft.to)
    throw new Problem(409, "Confirm the actual reply address");
  let reason: string | null = null;
  if (action === "reject") {
    if (
      typeof data.reason !== "string" ||
      !data.reason.trim() ||
      data.reason.length > 500
    )
      throw new Problem(400, "Rejection reason required");
    reason = data.reason.trim();
  }
  // Claim the immutable snapshot once. Recheck the grant and expiry in the same write.
  const valid = retry
    ? "(state IN ('failed','unknown') OR (state='sending' AND updated<=?1-60000)) AND approved>?1-" +
      retryWindow
    : "state='pending'";
  const state = sending
    ? "sending"
    : action === "reject"
      ? "rejected"
      : "cancelled";
  const claim = db
    .prepare(
      `UPDATE outbox AS o SET updated=?1,revision=?2,state=?3,reason=?4,
 approved_revision=CASE WHEN ?3='sending' THEN coalesce(approved_revision,revision) ELSE approved_revision END,
 approved=CASE WHEN ?3='sending' THEN coalesce(approved,?1) ELSE approved END
 WHERE id=?5 AND revision=?6 AND ${valid}
 ${sending ? "AND " + freshReply : ""}
 AND EXISTS(SELECT 1 FROM agents a WHERE a.id=o.agent AND ${active})`,
    )
    .bind(now, rev, state, reason, id, row.revision);
  const [changed] = await db.batch([
    claim,
    ...(sending && row.parent ? [claimReceipt(db, id, rev, now)] : []),
    event(db, actor, "outbox." + action, id, rev, now),
  ]);
  if (!changed.meta.changes)
    throw new Problem(409, "Conversation, approval or permission changed");
  if (sending) await finishDelivery(env, actor, row, rev);
  return reviewDetails(env, actor, await lookup(env, actor, id));
}
