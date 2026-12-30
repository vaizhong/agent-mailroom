import { useCopy } from "../i18n";
import "./identity.css";
import { Send } from "lucide-react";

function tone(address: string) {
  let hash = 0;
  for (const char of address) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash ^ (hash >>> 16)) % 7;
}
export function AccountDot({ address }: { address: string }) {
  return (
    <i aria-hidden="true" className={"account-dot tone-" + tone(address)} />
  );
}

function initials(address: string) {
  const parts = address
    .split(/[+@]/, 1)[0]
    .split(/[._-]+/)
    .filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
}
export function Correspondent({
  address,
  outgoing = false,
}: {
  address: string;
  outgoing?: boolean;
}) {
  return (
    <span className={"avatar tone-" + tone(address)} aria-hidden="true">
      {outgoing ? <Send /> : initials(address)}
    </span>
  );
}

export function MessageTime({
  at,
  full = false,
}: {
  at: number;
  full?: boolean;
}) {
  const ui = useCopy();
  const date = new Date(at);
  const now = new Date();
  const clock = ui.time(date);
  const day =
    date.getFullYear() === now.getFullYear() ? ui.day(date) : ui.fullDay(date);
  const today = now.toDateString() === date.toDateString();
  const yesterday =
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 1,
    ).toDateString() === date.toDateString();
  return (
    <time title={ui.dateTime(date)} dateTime={date.toISOString()}>
      {full
        ? ui.dateTime(date)
        : today
          ? clock
          : yesterday
            ? ui.yesterday
            : day}
    </time>
  );
}
