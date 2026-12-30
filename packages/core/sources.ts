export const providers = {
  gmail: "Gmail",
  outlook: "Outlook",
  qq: "QQ 邮箱",
  "163": "网易 163",
} as const;
export type Provider = keyof typeof providers;
export const providerOrder: Provider[] = ["gmail", "outlook", "qq", "163"];
export const imapDomains = {
  qq: ["qq.com", "foxmail.com", "vip.qq.com"],
  "163": ["163.com"],
};
export type OAuthProvider = "gmail" | "outlook";
export type ImapProvider = Exclude<Provider, OAuthProvider>;
export const sourceErrors = {
  credentials: "授权失效，请重新连接邮箱",
  unavailable: "邮箱服务暂时不可用，请稍后重试",
  throttled: "服务商限制了请求频率，稍后将自动重试",
  protocol: "服务商返回的数据无法处理，请检查邮箱服务设置",
  config: "请核对原接入密钥、OAuth 配置和服务商 API 开通状态",
  storage: "同步未完成，请检查服务端存储和可用额度",
} as const;
export type SyncError = keyof typeof sourceErrors;
export interface MailSource {
  googleInternal?: boolean;
  mailbox: string;
  provider: Provider;
  paused: boolean;
  syncing: boolean;
  more: boolean;
  connected: number;
  synced: number | null;
  attempted: number | null;
  failures: number;
  due: number;
  retryAfter: number | null;
  error: SyncError | null;
  imported: number;
  skipped: number;
}
export interface SourceOverview {
  googleMcp?: string;
  callback: string | null;
  enabled: boolean;
  demo: boolean;
  oauth: Partial<Record<OAuthProvider, string>>;
  sources: MailSource[];
  owners: Record<string, string>;
}
export interface SourceDiagnostics {
  googleMcpReady: boolean;
  demo: boolean;
  key: "missing" | "invalid" | "ready";
  callback: string | null;
  providers: Record<Provider, { ready: boolean; missing: string[] }>;
  scheduler: { lastTick: number | null; overdue: number; pending: number };
  invalidOwners: string[];
}
export type SourceCheck =
  | { ok: true; checkedAt: number }
  | { ok: false; error: SyncError };
export const unified = "*";

export function workspaceDomain(mailbox: string) {
  const domain = mailbox.split("@")[1]?.toLowerCase();
  return domain && !["gmail.com", "googlemail.com"].includes(domain)
    ? domain
    : undefined;
}
