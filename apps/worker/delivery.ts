import type { Actor, Env } from "./auth";
import { event } from "./drafts";
import { transmit, type Payload } from "./resend";

// Both the admin decision and the rule engine must atomically claim a row first.
export async function finishDelivery(
  env: Env,
  actor: Pick<Actor, "id">,
  row: Payload,
  rev: string,
) {
  const db = env.DB,
    id = row.id;
  const result = await transmit(env, row);
  const end = Date.now(),
    done = crypto.randomUUID();
  const update = db
    .prepare(
      "UPDATE outbox SET state=?,updated=?,provider_id=?,reason=?,revision=? WHERE id=? AND revision=? AND state='sending'",
    )
    .bind(
      result.state,
      end,
      result.providerId ?? null,
      result.reason ?? null,
      done,
      id,
      rev,
    );
  await db.batch([
    update,
    event(db, actor, "outbox." + result.state, id, done, end),
  ]);
}
