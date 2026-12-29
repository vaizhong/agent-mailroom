import type { Transition } from "./automation";

// A rule records its own fixed UTC offset. Editing from another device must
// never silently change the time at which the team expects a handoff.
export function dueAt(next: Transition | undefined, received: number) {
  if (!next || next.on === "complete") return null;
  if (next.on === "timeout") return received + next.minutes * 60000;
  const [hours, minutes] = next.time.split(":").map(Number);
  const offset = next.utcOffset * 60000;
  const local = new Date(received + offset);
  local.setUTCHours(hours, minutes, 0, 0);
  if (local.getTime() - offset <= received)
    local.setUTCDate(local.getUTCDate() + 1);
  if (next.weekdays) {
    const day = local.getUTCDay();
    if (day === 6 || day === 0)
      local.setUTCDate(local.getUTCDate() + (day === 6 ? 2 : 1));
  }
  return local.getTime() - offset;
}

export function offsetLabel(minutes: number) {
  const value = Math.abs(minutes);
  return (
    "UTC" +
    (minutes < 0 ? "−" : "+") +
    String(Math.floor(value / 60)).padStart(2, "0") +
    ":" +
    String(value % 60).padStart(2, "0")
  );
}
