import type {
  ItemHighlightBadge,
  PackDisplaySettings,
  PackItemVisibilityRule,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilityRuleRecord,
  VisibilitySectionKey
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES
} from "../../shared/visibilityDefaults";
import type { StoredUserRecord } from "../types";
import {
  type VisibilityRulePatch,
  sameRoleMessageOverride,
  sameStringSet,
  sanitizeRoleList,
  sanitizeRoleMessageOverride,
  sanitizeRoleMessages,
  sanitizeUserIdList
} from "./helpers";
import {
  evaluateSectionVisibility,
  getVisibilityRules,
  isVisibilitySectionKey,
  saveVisibilityRules
} from "./sectionRules";
import { applyVisibilityRulePatchInMemory } from "./sectionAdmin";
import {
  DEFAULT_ITEM_NOTICE_EN,
  DEFAULT_ITEM_NOTICE_ZH,
  createDefaultPackItemRule,
  evaluatePackItemVisibility,
  getPackDisplaySettings,
  sanitizeItemHighlightBadge,
  sanitizePackCategories,
  savePackDisplaySettings
} from "./packDisplay";

export type PackItemVisibilityPatch = VisibilityRulePatch & {
  categoryId?: string | null;
  highlight?: ItemHighlightBadge | null;
};

export function applyPackItemVisibilityPatchInMemory(
  settings: PackDisplaySettings,
  itemPath: string,
  patch: PackItemVisibilityPatch,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
):
  | { ok: true; settings: PackDisplaySettings; rule: PackItemVisibilityRule; ownerOnlyAudit: boolean; changed: boolean }
  | { ok: false; status: number; error: string } {
  const cleanPath = itemPath.trim();
  if (!cleanPath || cleanPath.length > 240 || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }

  const existing = settings.items[cleanPath] || createDefaultPackItemRule();
  const isActorOwner = actor.role === "owner";

  const staffIds = new Set<string>(["admin"]);
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
  }

  if (!isActorOwner) {
    const actorEval = evaluatePackItemVisibility(existing, actor);
    if (!actorEval.visible) {
      if (actorEval.displayMode === "hidden") {
        return { ok: false, status: 404, error: "Not found" };
      }
      return {
        ok: false,
        status: 403,
        error: "此項目目前已鎖定為唯讀狀態，無法修改 / This item is locked read-only."
      };
    }
    if (Array.isArray(patch.allowedRoles) && patch.allowedRoles.includes("admin")) {
      return {
        ok: false,
        status: 403,
        error: "權限不足：管理員不可修改 Admin 身份組權限 / Forbidden: cannot modify admin role toggle."
      };
    }
    if (
      patch.roleMessages &&
      typeof patch.roleMessages === "object" &&
      Object.prototype.hasOwnProperty.call(patch.roleMessages, "admin")
    ) {
      return {
        ok: false,
        status: 403,
        error: "權限不足：管理員不可修改 Admin 身份組提示詞 / Forbidden: cannot modify admin role messages."
      };
    }
    const touchedIds = [
      ...(Array.isArray(patch.allowUserIds) ? patch.allowUserIds : []),
      ...(Array.isArray(patch.denyUserIds) ? patch.denyUserIds : [])
    ];
    for (const rawId of touchedIds) {
      const clean = String(rawId || "").trim();
      if (clean && staffIds.has(clean)) {
        return {
          ok: false,
          status: 403,
          error: "權限不足：管理員不可將 Admin 或 Owner 加入成員例外 / Forbidden: cannot target admin or owner."
        };
      }
    }
  }

  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
  const nextDisplayMode: VisibilityDisplayMode =
    patch.displayMode === "hidden" || patch.displayMode === "notice" ? patch.displayMode : existing.displayMode;
  const nextMessageZh =
    patch.messageZh !== undefined
      ? String(patch.messageZh).trim().slice(0, 240) || DEFAULT_ITEM_NOTICE_ZH
      : existing.messageZh;
  const nextMessageEn =
    patch.messageEn !== undefined
      ? String(patch.messageEn).trim().slice(0, 240) || DEFAULT_ITEM_NOTICE_EN
      : existing.messageEn;

  let nextRoleMessages: VisibilityRoleMessages | undefined;
  if (patch.roleMessages === null) {
    if (isActorOwner) {
      nextRoleMessages = undefined;
    } else {
      const preservedAdmin = sanitizeRoleMessageOverride(existing.roleMessages?.admin);
      nextRoleMessages = preservedAdmin ? { admin: preservedAdmin } : undefined;
    }
  } else if (patch.roleMessages !== undefined && typeof patch.roleMessages === "object") {
    const allowedRolesToEdit = isActorOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;
    const merged: VisibilityRoleMessages = {};
    if (!isActorOwner) {
      const preservedAdmin = sanitizeRoleMessageOverride(existing.roleMessages?.admin);
      if (preservedAdmin) merged.admin = preservedAdmin;
    }
    for (const role of allowedRolesToEdit) {
      if (Object.prototype.hasOwnProperty.call(patch.roleMessages, role)) {
        const rawVal = patch.roleMessages[role];
        const cleaned = rawVal === null ? undefined : sanitizeRoleMessageOverride(rawVal);
        if (cleaned) merged[role] = cleaned;
      } else {
        const prev = sanitizeRoleMessageOverride(existing.roleMessages?.[role]);
        if (prev) merged[role] = prev;
      }
    }
    nextRoleMessages = Object.keys(merged).length > 0 ? merged : undefined;
  } else {
    nextRoleMessages = sanitizeRoleMessages(existing.roleMessages);
  }

  let nextAllowedRoles: VisibilityRole[];
  if (patch.allowedRoles !== undefined) {
    const sanitized = sanitizeRoleList(patch.allowedRoles, []);
    if (isActorOwner) {
      nextAllowedRoles = sanitized;
    } else {
      const hadAdmin = existing.allowedRoles.includes("admin");
      const nonAdmin = sanitized.filter((r) => r !== "admin");
      nextAllowedRoles = hadAdmin ? ["admin", ...nonAdmin] : nonAdmin;
    }
  } else {
    nextAllowedRoles = [...existing.allowedRoles];
  }

  let nextAllowUserIds: string[];
  if (patch.allowUserIds !== undefined) {
    const cleaned = sanitizeUserIdList(patch.allowUserIds);
    if (isActorOwner) {
      nextAllowUserIds = cleaned;
    } else {
      const preserved = existing.allowUserIds.filter((id) => staffIds.has(id));
      nextAllowUserIds = Array.from(new Set([...preserved, ...cleaned.filter((id) => !staffIds.has(id))]));
    }
  } else {
    nextAllowUserIds = [...existing.allowUserIds];
  }

  let nextDenyUserIds: string[];
  if (patch.denyUserIds !== undefined) {
    const cleaned = sanitizeUserIdList(patch.denyUserIds);
    if (isActorOwner) {
      nextDenyUserIds = cleaned;
    } else {
      const preserved = existing.denyUserIds.filter((id) => staffIds.has(id));
      nextDenyUserIds = Array.from(new Set([...preserved, ...cleaned.filter((id) => !staffIds.has(id))]));
    }
  } else {
    nextDenyUserIds = [...existing.denyUserIds];
  }

  const denySet = new Set(nextDenyUserIds);
  nextAllowUserIds = nextAllowUserIds.filter((id) => !denySet.has(id));

  const nextHideMessage =
    patch.hideMessage !== undefined ? Boolean(patch.hideMessage) : Boolean(existing.hideMessage);

  const nextHighlight =
    patch.highlight !== undefined
      ? sanitizeItemHighlightBadge(patch.highlight, existing.highlight)
      : existing.highlight;

  const updatedRule: PackItemVisibilityRule = {
    enabled: nextEnabled,
    displayMode: nextDisplayMode,
    hideMessage: nextHideMessage,
    messageZh: nextMessageZh,
    messageEn: nextMessageEn,
    ...(nextRoleMessages ? { roleMessages: nextRoleMessages } : {}),
    allowedRoles: nextAllowedRoles,
    allowUserIds: nextAllowUserIds,
    denyUserIds: nextDenyUserIds,
    ...(nextHighlight ? { highlight: nextHighlight } : {}),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.displayName
  };

  const validCatIds = new Set(sanitizePackCategories(settings.categories).map((c) => c.id));
  const nextItemCategories: Record<string, string> = { ...(settings.itemCategories || {}) };
  if (patch.categoryId !== undefined) {
    const cleanCat = typeof patch.categoryId === "string" ? patch.categoryId.trim().toLowerCase() : "";
    if (!cleanCat) {
      delete nextItemCategories[cleanPath];
    } else if (validCatIds.has(cleanCat)) {
      nextItemCategories[cleanPath] = cleanCat;
    }
  }

  const prevCat = settings.itemCategories?.[cleanPath] || "";
  const nextCat = nextItemCategories[cleanPath] || "";
  const sameRoleMsgs = ALL_VISIBILITY_ROLES.every((r) =>
    sameRoleMessageOverride(existing.roleMessages?.[r], updatedRule.roleMessages?.[r])
  );
  const sameHighlight = JSON.stringify(existing.highlight || null) === JSON.stringify(updatedRule.highlight || null);
  const changed =
    existing.enabled !== updatedRule.enabled ||
    existing.displayMode !== updatedRule.displayMode ||
    Boolean(existing.hideMessage) !== Boolean(updatedRule.hideMessage) ||
    existing.messageZh !== updatedRule.messageZh ||
    existing.messageEn !== updatedRule.messageEn ||
    !sameRoleMsgs ||
    !sameStringSet(existing.allowedRoles, updatedRule.allowedRoles) ||
    !sameStringSet(existing.allowUserIds, updatedRule.allowUserIds) ||
    !sameStringSet(existing.denyUserIds, updatedRule.denyUserIds) ||
    !sameHighlight ||
    prevCat !== nextCat;

  if (!changed) {
    return {
      ok: true,
      settings,
      rule: existing,
      ownerOnlyAudit: false,
      changed: false
    };
  }

  const nextSettings: PackDisplaySettings = {
    ...settings,
    itemCategories: nextItemCategories,
    items: {
      ...settings.items,
      [cleanPath]: updatedRule
    }
  };

  const prevAdminAllowed = existing.allowedRoles.includes("admin");
  const nextAdminAllowed = updatedRule.allowedRoles.includes("admin");
  const adminRoleAffected =
    prevAdminAllowed !== nextAdminAllowed ||
    (updatedRule.enabled && !nextAdminAllowed) ||
    (existing.enabled && !prevAdminAllowed) ||
    !sameRoleMessageOverride(existing.roleMessages?.admin, updatedRule.roleMessages?.admin);
  const perUserModified =
    !sameStringSet(existing.allowUserIds, updatedRule.allowUserIds) ||
    !sameStringSet(existing.denyUserIds, updatedRule.denyUserIds);
  const hasStaffInLists =
    updatedRule.allowUserIds.some((id) => staffIds.has(id)) ||
    updatedRule.denyUserIds.some((id) => staffIds.has(id));

  return {
    ok: true,
    settings: nextSettings,
    rule: updatedRule,
    ownerOnlyAudit: adminRoleAffected || perUserModified || hasStaffInLists,
    changed: true
  };
}

export async function updatePackItemVisibilityRule(
  kv: KVNamespace,
  itemPath: string,
  patch: PackItemVisibilityPatch,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): Promise<
  | { ok: true; settings: PackDisplaySettings; rule: PackItemVisibilityRule; ownerOnlyAudit: boolean; changed: boolean }
  | { ok: false; status: number; error: string }
> {
  const settings = await getPackDisplaySettings(kv);
  const res = applyPackItemVisibilityPatchInMemory(settings, itemPath, patch, actor, allUsers);
  if (!res.ok || !res.changed) {
    return res;
  }
  await savePackDisplaySettings(kv, res.settings);
  return res;
}

export async function batchUpdateVisibilityRules(
  kv: KVNamespace,
  patches: Array<{ section: VisibilitySectionKey } & VisibilityRulePatch>,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): Promise<
  | {
      ok: true;
      rules: Record<VisibilitySectionKey, VisibilityRuleRecord>;
      updatedSections: VisibilitySectionKey[];
      changedSections: VisibilitySectionKey[];
      newlyOpenedSections: VisibilitySectionKey[];
      ownerOnlyAudit: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  if (!Array.isArray(patches) || patches.length === 0) {
    return { ok: false, status: 400, error: "未提供要儲存的版塊設定 / No section updates provided." };
  }
  const rules = await getVisibilityRules(kv);
  const isActorOwner = actor.role === "owner";
  const staffIds = new Set<string>(["admin"]);
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
  }

  // Validate ALL patches before persisting any change (atomic permission check)
  for (const p of patches) {
    if (!isVisibilitySectionKey(p.section)) {
      return { ok: false, status: 400, error: `無效的版塊代號：${String(p.section)}` };
    }
    const existing = rules[p.section];
    if (!isActorOwner) {
      const actorEval = evaluateSectionVisibility(existing, actor);
      if (!actorEval.visible) {
        if (actorEval.displayMode === "hidden") {
          return { ok: false, status: 404, error: "Not found" };
        }
        return {
          ok: false,
          status: 403,
          error: "部分版塊已鎖定唯讀，無法儲存 / One or more sections are locked read-only."
        };
      }
      if (Array.isArray(p.allowedRoles) && p.allowedRoles.includes("admin")) {
        return {
          ok: false,
          status: 403,
          error: "權限不足：管理員不可修改 Admin 身份組權限 / Forbidden: cannot modify admin role toggle."
        };
      }
      if (
        p.roleMessages &&
        typeof p.roleMessages === "object" &&
        Object.prototype.hasOwnProperty.call(p.roleMessages, "admin")
      ) {
        return {
          ok: false,
          status: 403,
          error: "權限不足：管理員不可修改 Admin 身份組提示詞 / Forbidden: cannot modify admin role messages."
        };
      }
      const touched = [
        ...(Array.isArray(p.allowUserIds) ? p.allowUserIds : []),
        ...(Array.isArray(p.denyUserIds) ? p.denyUserIds : [])
      ];
      for (const rawId of touched) {
        const clean = String(rawId || "").trim();
        if (clean && staffIds.has(clean)) {
          return {
            ok: false,
            status: 403,
            error: "權限不足：管理員不可將 Admin 或 Owner 加入成員例外 / Forbidden: cannot target admin or owner."
          };
        }
      }
    }
  }

  let latestRules = rules;
  let anyOwnerOnly = false;
  const updatedSections: VisibilitySectionKey[] = [];
  const changedSections: VisibilitySectionKey[] = [];
  const newlyOpenedSections: VisibilitySectionKey[] = [];

  for (const p of patches) {
    const res = applyVisibilityRulePatchInMemory(latestRules, p.section, p, actor, allUsers);
    if (!res.ok) return res;
    latestRules = res.rules;
    if (res.ownerOnlyAudit) anyOwnerOnly = true;
    updatedSections.push(p.section);
    if (res.changed) changedSections.push(p.section);
    if (res.newlyOpened) newlyOpenedSections.push(p.section);
  }

  if (changedSections.length > 0) {
    await saveVisibilityRules(kv, latestRules);
  }

  return {
    ok: true,
    rules: latestRules,
    updatedSections,
    changedSections,
    newlyOpenedSections,
    ownerOnlyAudit: anyOwnerOnly
  };
}
