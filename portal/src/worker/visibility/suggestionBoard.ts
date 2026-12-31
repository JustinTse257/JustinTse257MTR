import type {
  PublicUser,
  SuggestionBoardSettings,
  VisibilityRole
} from "../../shared/types";
import {
  DEFAULT_SUGGESTION_BLOCKED_EN,
  DEFAULT_SUGGESTION_BLOCKED_ZH,
  DEFAULT_SUGGESTION_BOARD_SETTINGS
} from "../../shared/visibilityDefaults";
import { kvPutWithRetry } from "../kv/shared";
import { resolveUserVisibilityRole, sameStringSet } from "./helpers";

export const SUGGESTION_BOARD_SETTINGS_KEY = "portal:suggestions_settings:v1";

export function createDefaultSuggestionBoardSettings(): SuggestionBoardSettings {
  return {
    allowSubmitRoles: [...DEFAULT_SUGGESTION_BOARD_SETTINGS.allowSubmitRoles],
    blockedMessageZh: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedMessageZh,
    blockedMessageEn: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedMessageEn,
    blockedShowAuthButtons: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedShowAuthButtons,
    anonymizeRoles: [...DEFAULT_SUGGESTION_BOARD_SETTINGS.anonymizeRoles]
  };
}

export function sanitizeSuggestionBoardSettings(
  raw: unknown,
  fallback?: SuggestionBoardSettings
): SuggestionBoardSettings {
  const base = fallback || createDefaultSuggestionBoardSettings();
  if (!raw || typeof raw !== "object") return { ...base, allowSubmitRoles: [...base.allowSubmitRoles], anonymizeRoles: [...base.anonymizeRoles] };
  const obj = raw as Partial<SuggestionBoardSettings>;

  let allowSubmitRoles = [...base.allowSubmitRoles];
  if (Array.isArray(obj.allowSubmitRoles)) {
    const set = new Set<"approved" | "pending">();
    for (const r of obj.allowSubmitRoles) {
      if (r === "approved" || r === "pending") set.add(r);
    }
    allowSubmitRoles = Array.from(set);
  }

  let anonymizeRoles = [...base.anonymizeRoles];
  if (Array.isArray(obj.anonymizeRoles)) {
    const set = new Set<"guest" | "pending" | "approved">();
    for (const r of obj.anonymizeRoles) {
      if (r === "guest" || r === "pending" || r === "approved") set.add(r);
    }
    anonymizeRoles = Array.from(set);
  }

  const blockedMessageZh =
    obj.blockedMessageZh !== undefined
      ? String(obj.blockedMessageZh).trim().slice(0, 240) || DEFAULT_SUGGESTION_BLOCKED_ZH
      : base.blockedMessageZh;
  const blockedMessageEn =
    obj.blockedMessageEn !== undefined
      ? String(obj.blockedMessageEn).trim().slice(0, 240) || DEFAULT_SUGGESTION_BLOCKED_EN
      : base.blockedMessageEn;

  const blockedShowAuthButtons =
    obj.blockedShowAuthButtons !== undefined
      ? Boolean(obj.blockedShowAuthButtons)
      : base.blockedShowAuthButtons;

  return {
    allowSubmitRoles,
    blockedMessageZh,
    blockedMessageEn,
    blockedShowAuthButtons,
    anonymizeRoles
  };
}

export async function getSuggestionBoardSettings(kv: KVNamespace): Promise<SuggestionBoardSettings> {
  const raw = await kv.get(SUGGESTION_BOARD_SETTINGS_KEY);
  if (!raw) return createDefaultSuggestionBoardSettings();
  try {
    return sanitizeSuggestionBoardSettings(JSON.parse(raw));
  } catch {
    return createDefaultSuggestionBoardSettings();
  }
}

export async function saveSuggestionBoardSettings(
  kv: KVNamespace,
  settings: SuggestionBoardSettings
): Promise<void> {
  await kvPutWithRetry(kv, SUGGESTION_BOARD_SETTINGS_KEY, JSON.stringify(settings));
}

export function canUserSubmitSuggestion(
  user: PublicUser | null,
  settings: SuggestionBoardSettings
): boolean {
  if (!user) return false;
  if (user.role === "owner" || user.role === "admin" || user.id === "admin") return true;
  if (user.status === "disabled") return false;
  if (user.status === "approved") return settings.allowSubmitRoles.includes("approved");
  if (user.status === "pending") return settings.allowSubmitRoles.includes("pending");
  return false;
}

export function shouldAnonymizeSuggestionForUser(
  user: PublicUser | null,
  settings: SuggestionBoardSettings
): boolean {
  const role = resolveUserVisibilityRole(user);
  if (role === "owner" || role === "admin") return false;
  return settings.anonymizeRoles.includes(role);
}

export function areSuggestionBoardSettingsEqual(a: SuggestionBoardSettings, b: SuggestionBoardSettings): boolean {
  return (
    sameStringSet(a.allowSubmitRoles, b.allowSubmitRoles) &&
    sameStringSet(a.anonymizeRoles, b.anonymizeRoles) &&
    a.blockedMessageZh === b.blockedMessageZh &&
    a.blockedMessageEn === b.blockedMessageEn &&
    Boolean(a.blockedShowAuthButtons) === Boolean(b.blockedShowAuthButtons)
  );
}
