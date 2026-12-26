import type { PackCategory, VisibilityRole, VisibilityRoleMessages, VisibilitySectionKey } from "./types";

export const VISIBILITY_SECTIONS: readonly VisibilitySectionKey[] = [
  "site_maintenance",
  "server_connection",
  "install_sync",
  "install_sync_macos",
  "install_sync_windows",
  "install_sync_linux",
  "mods",
  "resourcepacks",
  "suggestions"
] as const;

export const ALL_VISIBILITY_ROLES: readonly VisibilityRole[] = [
  "admin",
  "approved",
  "pending",
  "guest"
] as const;

export const ADMIN_MANAGEABLE_ROLES: readonly VisibilityRole[] = [
  "approved",
  "pending",
  "guest"
] as const;

export const DEFAULT_VISIBILITY_MESSAGES: Record<VisibilitySectionKey, { zh: string; en: string }> = {
  site_maintenance: {
    zh: "網站維護中，請稍後再訪",
    en: "Site is under maintenance. Please check back soon."
  },
  server_connection: {
    zh: "登入並通過審批後即可查看伺服器連線位址",
    en: "Sign in and get approved to view the server address."
  },
  install_sync: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  install_sync_macos: {
    zh: "macOS 安裝指令維護中，暫未開放",
    en: "macOS sync command is temporarily unavailable."
  },
  install_sync_windows: {
    zh: "Windows 安裝指令維護中，暫未開放",
    en: "Windows sync command is temporarily unavailable."
  },
  install_sync_linux: {
    zh: "Linux 安裝指令維護中，暫未開放",
    en: "Linux sync command is temporarily unavailable."
  },
  mods: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  resourcepacks: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  suggestions: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  }
};

export const DEFAULT_MERGED_INSTALL_TERMINAL_ZH = "一鍵同步指令維護中，暫未開放";
export const DEFAULT_MERGED_INSTALL_TERMINAL_EN = "One-line sync commands are temporarily unavailable.";

export const DEFAULT_SERVER_CONN_ROLE_MESSAGES: VisibilityRoleMessages = {
  guest: {
    messageZh: "登入並通過審批後即可查看伺服器連線位址",
    messageEn: "Sign in and get approved to view the server address."
  },
  pending: {
    messageZh: "帳號審批通過後即可查看伺服器連線位址",
    messageEn: "Your account is pending approval. The server address will appear once approved."
  }
};

export const DEFAULT_PACK_CATEGORIES: readonly PackCategory[] = [
  { id: "mtr-core", nameZh: "MTR 核心／擴展", nameEn: "MTR Core & Addons", order: 0 },
  { id: "library", nameZh: "前置 API", nameEn: "Libraries & APIs", order: 1 },
  { id: "performance", nameZh: "畫面優化", nameEn: "Performance & Visuals", order: 2 },
  { id: "utility", nameZh: "實用輔助", nameEn: "Utilities", order: 3 },
  { id: "mtr-vehicles", nameZh: "列車／載具包", nameEn: "Trains & Vehicles", order: 4 },
  { id: "mtr-decor", nameZh: "站牌與裝飾包", nameEn: "Signs & Decor", order: 5 },
  { id: "general-pack", nameZh: "一般材質／音效包", nameEn: "General Textures & Audio", order: 6 }
];

export const DEFAULT_SUGGESTION_BLOCKED_ZH = "登入並通過管理員批核後即可提交建議與投票。";
export const DEFAULT_SUGGESTION_BLOCKED_EN =
  "Sign in with an approved member account to submit suggestions and vote.";

export const DEFAULT_SUGGESTION_BOARD_SETTINGS = {
  allowSubmitRoles: ["approved"] as Array<"approved" | "pending">,
  blockedMessageZh: DEFAULT_SUGGESTION_BLOCKED_ZH,
  blockedMessageEn: DEFAULT_SUGGESTION_BLOCKED_EN,
  blockedShowAuthButtons: true,
  anonymizeRoles: ["guest", "pending"] as Array<"guest" | "pending" | "approved">
};

export const HIGHLIGHT_PRESETS = [
  { key: "new_mod", tone: "featured" as const, zh: "✨ 新模組", en: "✨ New" },
  { key: "updated", tone: "info" as const, zh: "🔄 已更新", en: "🔄 Updated" },
  { key: "recommended", tone: "warning" as const, zh: "⭐ 推薦", en: "⭐ Recommended" }
] as const;

