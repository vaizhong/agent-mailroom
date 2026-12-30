import type { State } from "../../packages/core/contracts";
import type { TextKey } from "./i18n";
export const labels: Record<State, TextKey> = {
  pending: "pending",
  sending: "sending",
  sent: "accepted",
  simulated: "simulated",
  rejected: "rejected",
  cancelled: "withdrawn",
  inactive: "inactive",
  unknown: "unknownResult",
  failed: "sendFailed",
};
