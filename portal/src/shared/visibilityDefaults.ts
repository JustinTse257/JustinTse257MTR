import type { VisibilityRole, VisibilitySectionKey } from "./types";

export const VISIBILITY_SECTIONS: readonly VisibilitySectionKey[] = [
  "site_maintenance",
  "server_connection",
  "install_sync",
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
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  install_sync: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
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
