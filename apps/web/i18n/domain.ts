import type { Provider, SyncError } from "../../../packages/core/sources";
import type { Copy, TextKey } from "./index";

// This value is part of existing records and filters. Only localize it for display.
export const defaultCategory = "未分类";
export function displayCategory(value: string, ui: Copy) {
  return value === defaultCategory ? ui.uncategorized : value;
}

export function providerName(provider: Provider, ui: Copy) {
  return {
    gmail: "Gmail",
    outlook: "Outlook",
    qq: ui.qqMail,
    "163": ui.netease,
  }[provider];
}

export const sourceErrors = {
  credentials: "authExpired",
  unavailable: "sourceUnavailable",
  throttled: "throttled",
  protocol: "protocolError",
  config: "configError",
  storage: "storageError",
} satisfies Record<SyncError, TextKey>;
