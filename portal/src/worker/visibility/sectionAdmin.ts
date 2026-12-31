import type {
  AdminVisibilityItem,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilityRuleRecord,
  VisibilitySectionKey
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_VISIBILITY_MESSAGES,
  VISIBILITY_SECTIONS
} from "../../shared/visibilityDefaults";
import type { StoredUserRecord } from "../types";
import {
  type VisibilityRulePatch,
  resolveMaskedMessageForRole,
  sameRoleMessageOverride,
  sameStringSet,
  sanitizeRoleList,
  sanitizeRoleMessageOverride,
  sanitizeRoleMessages,
  sanitizeUserIdList,
  stripAdminRoleMessage
} from "./helpers";
import {
  createDefaultVisibilityRule,
  evaluateSectionVisibility,
  getVisibilityRules,
  saveVisibilityRules
} from "./sectionRules";

/**
 * Builds the Admin Console visibility management payload with strict Owner vs Admin isolation:
 * - Owner sees all 6 sections, all roles (including `admin`), all per-role message overrides, and all allow/deny user IDs.
 * - Admin:
 *   - If a section masks this admin with `displayMode === "hidden"`, it is completely omitted (invisible).
 *   - If a section masks this admin with `displayMode === "notice"`, it is returned as readOnly locked state
 *     with ONLY the notice message resolved for `admin`, WITHOUT exposing roleMessages, allowedRoles, allowUserIds, denyUserIds, or any admin list.
 *   - If a section is visible to this admin, `admin` role is stripped from `allowedRoles`, `admin` key is stripped from `roleMessages`,
 *     and all admin/owner IDs are stripped from `allowUserIds` and `denyUserIds`.
 */
export function buildAdminVisibilityView(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): AdminVisibilityItem[] {
  if (actor.role === "owner") {
    return VISIBILITY_SECTIONS.map((section) => {
      const r = rules[section] ?? createDefaultVisibilityRule(section);
      const cleanedRoleMsgs = sanitizeRoleMessages(r.roleMessages);
      return {
        section: r.section,
        enabled: r.enabled,
        displayMode: r.displayMode,
        hideMessage: Boolean(r.hideMessage),
        showAuthButtons: Boolean(r.showAuthButtons),
        messageZh: r.messageZh,
        messageEn: r.messageEn,
        ...(cleanedRoleMsgs ? { roleMessages: cleanedRoleMsgs } : {}),
        readOnly: false,
        allowedRoles: [...r.allowedRoles],
        allowUserIds: [...r.allowUserIds],
        denyUserIds: [...r.denyUserIds],
        updatedAt: r.updatedAt,
        updatedBy: r.updatedBy
      };
    });
  }

  const staffIds = new Set<string>(["admin"]);
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
  }

  const items: AdminVisibilityItem[] = [];
  for (const section of VISIBILITY_SECTIONS) {
    const r = rules[section] ?? createDefaultVisibilityRule(section);
    const evalState = evaluateSectionVisibility(r, actor);
    if (!evalState.visible) {
      if (evalState.displayMode === "hidden") {
        // Completely invisible in this admin's console — do not leak existence or "locked by owner"
        continue;
      }
      // Read-only locked notice — return ONLY the message resolved for this admin; zero leakage of rules/overrides/staff
      const resolved = r.hideMessage ? { messageZh: "", messageEn: "" } : resolveMaskedMessageForRole(r, "admin");
      items.push({
        section: r.section,
        enabled: true,
        displayMode: "notice",
        hideMessage: Boolean(r.hideMessage),
        showAuthButtons: Boolean(r.showAuthButtons),
        messageZh: resolved.messageZh,
        messageEn: resolved.messageEn,
        readOnly: true,
        lockedNotice: true
      });
      continue;
    }

    const filteredRoleMsgs = stripAdminRoleMessage(r.roleMessages);
    items.push({
      section: r.section,
      enabled: r.enabled,
      displayMode: r.displayMode,
      hideMessage: Boolean(r.hideMessage),
      showAuthButtons: Boolean(r.showAuthButtons),
      messageZh: r.messageZh,
      messageEn: r.messageEn,
      ...(filteredRoleMsgs ? { roleMessages: filteredRoleMsgs } : {}),
      readOnly: false,
      allowedRoles: r.allowedRoles.filter((role) => role !== "admin"),
      allowUserIds: r.allowUserIds.filter((id) => !staffIds.has(id)),
      denyUserIds: r.denyUserIds.filter((id) => !staffIds.has(id)),
      updatedAt: r.updatedAt,
      updatedBy: r.updatedBy
    });
  }

  return items;
}

export function applyVisibilityRulePatchInMemory(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  section: VisibilitySectionKey,
  patch: VisibilityRulePatch,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
):
  | {
      ok: true;
      rule: VisibilityRuleRecord;
      rules: Record<VisibilitySectionKey, VisibilityRuleRecord>;
      ownerOnlyAudit: boolean;
      changed: boolean;
      newlyOpened: boolean;
    }
  | { ok: false; status: number; error: string } {
  const existing = rules[section];
  const isActorOwner = actor.role === "owner";

  const staffIds = new Set<string>(["admin"]);
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
  }

  if (!isActorOwner) {
    const actorEval = evaluateSectionVisibility(existing, actor);
    if (!actorEval.visible) {
      if (actorEval.displayMode === "hidden") {
        // Stealth 404 so admin cannot probe hidden owner-locked sections
        return { ok: false, status: 404, error: "Not found" };
      }
      return {
        ok: false,
        status: 403,
        error: "此版塊目前已鎖定為唯讀狀態，無法修改 / This section is locked read-only and cannot be modified."
      };
    }

    // Admin must NEVER touch "admin" role, "admin" roleMessages, or add/modify any admin/owner in allow/deny lists
    if (Array.isArray(patch.allowedRoles) && patch.allowedRoles.includes("admin")) {
      return {
        ok: false,
        status: 403,
        error: "權限不足：管理員不可修改 Admin 身份組權限 / Forbidden: admins cannot modify the admin role toggle."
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
        error: "權限不足：管理員不可修改 Admin 身份組提示詞 / Forbidden: admins cannot modify admin role notice messages."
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
          error: "權限不足：管理員不可將 Admin 或 Owner 加入成員例外 / Forbidden: cannot target admin or owner accounts."
        };
      }
    }
  }

  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
  const nextDisplayMode: VisibilityDisplayMode =
    patch.displayMode === "hidden" || patch.displayMode === "notice" ? patch.displayMode : existing.displayMode;

  const def = createDefaultVisibilityRule(section);
  const nextMessageZh =
    patch.messageZh !== undefined
      ? String(patch.messageZh).trim().slice(0, 240) || def.messageZh
      : existing.messageZh;
  const nextMessageEn =
    patch.messageEn !== undefined
      ? String(patch.messageEn).trim().slice(0, 240) || def.messageEn
      : existing.messageEn;

  let nextRoleMessages: VisibilityRoleMessages | undefined;
  if (patch.roleMessages === null) {
    if (isActorOwner) {
      nextRoleMessages = undefined;
    } else {
      // Preserve owner's existing "admin" role message override unconditionally
      const preservedAdmin = sanitizeRoleMessageOverride(existing.roleMessages?.admin);
      nextRoleMessages = preservedAdmin ? { admin: preservedAdmin } : undefined;
    }
  } else if (patch.roleMessages !== undefined && typeof patch.roleMessages === "object") {
    const allowedToEditRoles = isActorOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;
    const merged: VisibilityRoleMessages = {};
    if (!isActorOwner) {
      const preservedAdmin = sanitizeRoleMessageOverride(existing.roleMessages?.admin);
      if (preservedAdmin) merged.admin = preservedAdmin;
    }
    for (const role of allowedToEditRoles) {
      if (Object.prototype.hasOwnProperty.call(patch.roleMessages, role)) {
        const rawVal = patch.roleMessages[role];
        const cleaned = rawVal === null ? undefined : sanitizeRoleMessageOverride(rawVal);
        if (cleaned) {
          merged[role] = cleaned;
        }
      } else {
        const prev = sanitizeRoleMessageOverride(existing.roleMessages?.[role]);
        if (prev) {
          merged[role] = prev;
        }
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
      // Preserve owner's existing "admin" role state unconditionally
      const hadAdmin = existing.allowedRoles.includes("admin");
      const nonAdminRoles = sanitized.filter((r) => r !== "admin");
      nextAllowedRoles = hadAdmin ? ["admin", ...nonAdminRoles] : nonAdminRoles;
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
      // Preserve any owner-configured staff IDs, replace only regular member IDs
      const preservedStaff = existing.allowUserIds.filter((id) => staffIds.has(id));
      const cleanMembers = cleaned.filter((id) => !staffIds.has(id));
      nextAllowUserIds = Array.from(new Set([...preservedStaff, ...cleanMembers]));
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
      const preservedStaff = existing.denyUserIds.filter((id) => staffIds.has(id));
      const cleanMembers = cleaned.filter((id) => !staffIds.has(id));
      nextDenyUserIds = Array.from(new Set([...preservedStaff, ...cleanMembers]));
    }
  } else {
    nextDenyUserIds = [...existing.denyUserIds];
  }

  // Ensure a user isn't accidentally stored in both lists (deny wins if both sent)
  const denySet = new Set(nextDenyUserIds);
  nextAllowUserIds = nextAllowUserIds.filter((id) => !denySet.has(id));

  const nextHideMessage =
    patch.hideMessage !== undefined ? Boolean(patch.hideMessage) : Boolean(existing.hideMessage);
  const nextShowAuthButtons =
    patch.showAuthButtons !== undefined
      ? Boolean(patch.showAuthButtons)
      : Boolean(existing.showAuthButtons);

  const sameRoleMsgs = ALL_VISIBILITY_ROLES.every((r) =>
    sameRoleMessageOverride(existing.roleMessages?.[r], nextRoleMessages?.[r])
  );
  const changed =
    existing.enabled !== nextEnabled ||
    existing.displayMode !== nextDisplayMode ||
    Boolean(existing.hideMessage) !== nextHideMessage ||
    Boolean(existing.showAuthButtons) !== nextShowAuthButtons ||
    existing.messageZh !== nextMessageZh ||
    existing.messageEn !== nextMessageEn ||
    !sameRoleMsgs ||
    !sameStringSet(existing.allowedRoles, nextAllowedRoles) ||
    !sameStringSet(existing.allowUserIds, nextAllowUserIds) ||
    !sameStringSet(existing.denyUserIds, nextDenyUserIds);

  const newlyOpened = existing.enabled === true && nextEnabled === false;

  if (!changed) {
    return {
      ok: true,
      rule: existing,
      rules,
      ownerOnlyAudit: false,
      changed: false,
      newlyOpened: false
    };
  }

  const updatedRule: VisibilityRuleRecord = {
    section,
    enabled: nextEnabled,
    displayMode: nextDisplayMode,
    hideMessage: nextHideMessage,
    showAuthButtons: nextShowAuthButtons,
    messageZh: nextMessageZh,
    messageEn: nextMessageEn,
    ...(nextRoleMessages ? { roleMessages: nextRoleMessages } : {}),
    allowedRoles: nextAllowedRoles,
    allowUserIds: nextAllowUserIds,
    denyUserIds: nextDenyUserIds,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.displayName
  };

  const nextRules: Record<VisibilitySectionKey, VisibilityRuleRecord> = {
    ...rules,
    [section]: updatedRule
  };

  // Privacy & Anti-Leak Audit Rule:
  // Mark ownerOnly=true whenever admin-role masking / admin roleMessages override is involved OR any per-user allow/deny list is modified.
  const prevAdminAllowed = existing.allowedRoles.includes("admin");
  const nextAdminAllowed = updatedRule.allowedRoles.includes("admin");
  const adminRoleAffected =
    prevAdminAllowed !== nextAdminAllowed ||
    (updatedRule.enabled && !nextAdminAllowed) ||
    (existing.enabled && !prevAdminAllowed) ||
    !sameRoleMessageOverride(existing.roleMessages?.admin, updatedRule.roleMessages?.admin);
  const perUserListModified =
    !sameStringSet(existing.allowUserIds, updatedRule.allowUserIds) ||
    !sameStringSet(existing.denyUserIds, updatedRule.denyUserIds);
  const hasStaffInLists =
    updatedRule.allowUserIds.some((id) => staffIds.has(id)) ||
    updatedRule.denyUserIds.some((id) => staffIds.has(id));

  const ownerOnlyAudit = adminRoleAffected || perUserListModified || hasStaffInLists;

  return {
    ok: true,
    rule: updatedRule,
    rules: nextRules,
    ownerOnlyAudit,
    changed: true,
    newlyOpened
  };
}

export async function updateVisibilityRule(
  kv: KVNamespace,
  section: VisibilitySectionKey,
  patch: VisibilityRulePatch,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): Promise<
  | {
      ok: true;
      rule: VisibilityRuleRecord;
      rules: Record<VisibilitySectionKey, VisibilityRuleRecord>;
      ownerOnlyAudit: boolean;
      changed: boolean;
      newlyOpened: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const rules = await getVisibilityRules(kv);
  const res = applyVisibilityRulePatchInMemory(rules, section, patch, actor, allUsers);
  if (!res.ok || !res.changed) {
    return res;
  }
  await saveVisibilityRules(kv, res.rules);
  return res;
}
