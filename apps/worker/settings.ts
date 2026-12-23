import { addressOf, audit, Problem, type Env, type Actor } from "./auth";
import { endpoint } from "./webhooks";
import type {
  DeliveryInfo,
  InboundSettings,
} from "../../packages/core/contracts";

export async function settings(
  env: Env,
  actor: Actor,
  input: Record<string, unknown>,
  save: boolean,
): Promise<InboundSettings> {
  const db = env.DB,
    mailbox = addressOf(input.mailbox);
  const row = await db
    .prepare(
      "SELECT s.attachments,s.destination FROM mailboxes b LEFT JOIN inbound_settings s ON s.mailbox=b.address WHERE b.address=?",
    )
    .bind(mailbox)
    .first<{ attachments: number | null; destination: string | null }>();
  if (!row) throw new Problem(404, "Unknown mailbox");
  const target = await endpoint(env);
  if (save) {
    if (
      typeof input.attachments !== "boolean" ||
      typeof input.notify !== "boolean"
    )
      throw new Problem(400, "Both settings are required");
    if (input.notify && (!target || input.destination !== target.destination))
      throw new Problem(409, "Review webhook destination");
    const destination = input.notify ? target!.destination : null;
    await db.batch([
      db
        .prepare(
          "INSERT INTO inbound_settings(mailbox,attachments,destination) VALUES(?,?,?) ON CONFLICT(mailbox) DO UPDATE SET attachments=excluded.attachments,destination=excluded.destination",
        )
        .bind(mailbox, Number(input.attachments), destination),
      db
        .prepare(
          "UPDATE deliveries SET state='cancelled',due=NULL WHERE mailbox=? AND state='pending' AND destination IS NOT ?",
        )
        .bind(mailbox, destination),
      audit(
        db,
        actor,
        "inbound.update",
        mailbox,
        JSON.stringify({
          attachments: input.attachments,
          notify: input.notify,
        }),
      ),
    ]);
    row.attachments = Number(input.attachments);
    row.destination = destination;
  }
  const { results } = await db
    .prepare(
      "SELECT message,received,attempts,status,state,due FROM deliveries WHERE mailbox=? ORDER BY received DESC LIMIT 10",
    )
    .bind(mailbox)
    .all<DeliveryInfo>();
  return {
    mailbox,
    attachments: Boolean(row.attachments),
    notify: !!target && target.destination === row.destination,
    host: target?.url.host ?? null,
    destination: target?.destination ?? null,
    deliveries: results,
  };
}
