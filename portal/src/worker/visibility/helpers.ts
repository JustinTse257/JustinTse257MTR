import type {
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilityRoleMessageOverride,
  VisibilityRoleMessages,
  VisibilityRuleRecord
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_VISIBILITY_MESSAGES
} from "../../shared/visibilityDefaults";

export function sanitizeRoleList(raw: unknown, fallback: VisibilityRole[]): VisibilityRole[] {
  if (!Array.isArray(raw)) return [...fallback];
  const valid = new Set<VisibilityRole>();
  for (const item of raw) {
    if (item === "admin" || item === "approved" || item === "pending" || item === "guest") {
      valid.add(item);
    }
  }
  return Array.from(valid);
}

export function sanitizeUserIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const clean = item.trim();
      if (clean && clean !== "admin" && clean.length <= 80) {
        unique.add(clean);
      }
    }
  }
  return Array.from(unique);
}

export function sanitizeRoleMessageOverride(raw: unknown): VisibilityRoleMessageOverride | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as { messageZh?: unknown; messageEn?: unknown };
  const messageZh = typeof obj.messageZh === "string" ? obj.messageZh.trim().slice(0, 240) : "";
  const messageEn = typeof obj.messageEn === "string" ? obj.messageEn.trim().slice(0, 240) : "";
  if (!messageZh && !messageEn) return undefined;
  const out: VisibilityRoleMessageOverride = {};
  if (messageZh) out.messageZh = messageZh;
  if (messageEn) out.messageEn = messageEn;
  return out;
}

export function sanitizeRoleMessages(raw: unknown): VisibilityRoleMessages | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const out: VisibilityRoleMessages = {};
  let hasAny = false;
  for (const role of ALL_VISIBILITY_ROLES) {
    const cleaned = sanitizeRoleMessageOverride(obj[role]);
    if (cleaned) {
      out[role] = cleaned;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function resolveUserVisibilityRole(user: PublicUser | null): "owner" | VisibilityRole {
  if (!user) return "guest";
  if (user.role === "owner" || user.id === "admin") return "owner";
  if (user.role === "admin") return "admin";
  if (user.status === "approved") return "approved";
  return "pending";
}

export function resolveMaskedMessageForRole(
  rule: VisibilityRuleRecord,
  role: "owner" | VisibilityRole
): { messageZh: string; messageEn: string } {
  const def = DEFAULT_VISIBILITY_MESSAGES[rule.section];
  const fallbackZh = rule.messageZh?.trim() || def.zh;
  const fallbackEn = rule.messageEn?.trim() || def.en;
  if (role === "owner") {
    return { messageZh: fallbackZh, messageEn: fallbackEn };
  }
  const override = rule.roleMessages?.[role];
  return {
    messageZh: override?.messageZh?.trim() || fallbackZh,
    messageEn: override?.messageEn?.trim() || fallbackEn
  };
}

export function stripAdminRoleMessage(roleMessages?: VisibilityRoleMessages): VisibilityRoleMessages | undefined {
  if (!roleMessages) return undefined;
  const out: VisibilityRoleMessages = {};
  let hasAny = false;
  for (const role of ADMIN_MANAGEABLE_ROLES) {
    const ov = sanitizeRoleMessageOverride(roleMessages[role]);
    if (ov) {
      out[role] = ov;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export type VisibilityRoleMessagePatch = Partial<
  Record<string, { messageZh?: string | null; messageEn?: string | null } | null>
>;

export interface VisibilityRulePatch {
  enabled?: boolean;
  displayMode?: VisibilityDisplayMode;
  hideMessage?: boolean;
  showAuthButtons?: boolean;
  messageZh?: string;
  messageEn?: string;
  roleMessages?: VisibilityRoleMessagePatch | null;
  allowedRoles?: string[];
  allowUserIds?: string[];
  denyUserIds?: string[];
}

export function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

export function sameRoleMessageOverride(
  a?: VisibilityRoleMessageOverride,
  b?: VisibilityRoleMessageOverride
): boolean {
  return (a?.messageZh || "") === (b?.messageZh || "") && (a?.messageEn || "") === (b?.messageEn || "");
}
