import { useState } from "react";

export function usePreference(key: "collapsedSidebar" | "compactMail") {
  const storageKey = "mailroom." + key;
  const [enabled, set] = useState(
    () => localStorage.getItem(storageKey) === "1",
  );
  function toggle() {
    localStorage.setItem(storageKey, enabled ? "0" : "1");
    set(!enabled);
  }
  return [enabled, toggle] as const;
}
