import type {
  AdminVisibilityItem,
  HighlightTone,
  ItemHighlightBadge,
  PinnedNoticeBanner,
  PublicUser,
  SectionVisibilityState,
  SuggestionBoardSettings,
  VisibilityDisplayMode,
  VisibilityMap,
  VisibilityRole,
  VisibilityRoleMessageOverride,
  VisibilityRoleMessages,
  VisibilityRuleRecord,
  VisibilitySectionKey
} from "../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
  DEFAULT_PACK_CATEGORIES,
  DEFAULT_SERVER_CONN_ROLE_MESSAGES,
  DEFAULT_SUGGESTION_BLOCKED_EN,
  DEFAULT_SUGGESTION_BLOCKED_ZH,
  DEFAULT_SUGGESTION_BOARD_SETTINGS,
  DEFAULT_VISIBILITY_MESSAGES,
  VISIBILITY_SECTIONS
} from "../shared/visibilityDefaults";
import { detectMtr3Locked } from "../shared/mtr3";
import type { StoredUserRecord } from "./types";

export {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
  DEFAULT_PACK_CATEGORIES,
  DEFAULT_SERVER_CONN_ROLE_MESSAGES,
  DEFAULT_SUGGESTION_BLOCKED_EN,
  DEFAULT_SUGGESTION_BLOCKED_ZH,
  DEFAULT_SUGGESTION_BOARD_SETTINGS,
  DEFAULT_VISIBILITY_MESSAGES,
  VISIBILITY_SECTIONS
};

export const VISIBILITY_STORAGE_KEY = "portal:visibility:v1";

export function isVisibilitySectionKey(raw: string): raw is VisibilitySectionKey {
  return (VISIBILITY_SECTIONS as readonly string[]).includes(raw);
}

export function createDefaultVisibilityRule(section: VisibilitySectionKey): VisibilityRuleRecord {
  const msg = DEFAULT_VISIBILITY_MESSAGES[section];
  if (section === "server_connection") {
    return {
      section,
      enabled: true,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: true,
      messageZh: msg.zh,
      messageEn: msg.en,
      roleMessages: {
        guest: { ...DEFAULT_SERVER_CONN_ROLE_MESSAGES.guest },
        pending: { ...DEFAULT_SERVER_CONN_ROLE_MESSAGES.pending }
      },
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: []
    };
  }
  return {
    section,
    enabled: false,
    displayMode: "notice",
    hideMessage: false,
    showAuthButtons: false,
    messageZh: msg.zh,
    messageEn: msg.en,
    allowedRoles: ["admin"],
    allowUserIds: [],
    denyUserIds: []
  };
}

export function createDefaultVisibilityRules(): Record<VisibilitySectionKey, VisibilityRuleRecord> {
  return {
    site_maintenance: createDefaultVisibilityRule("site_maintenance"),
    server_connection: createDefaultVisibilityRule("server_connection"),
    install_sync: createDefaultVisibilityRule("install_sync"),
    install_sync_macos: createDefaultVisibilityRule("install_sync_macos"),
    install_sync_windows: createDefaultVisibilityRule("install_sync_windows"),
    install_sync_linux: createDefaultVisibilityRule("install_sync_linux"),
    mods: createDefaultVisibilityRule("mods"),
    resourcepacks: createDefaultVisibilityRule("resourcepacks"),
    suggestions: createDefaultVisibilityRule("suggestions")
  };
}

function sanitizeRoleList(raw: unknown, fallback: VisibilityRole[]): VisibilityRole[] {
  if (!Array.isArray(raw)) return [...fallback];
  const valid = new Set<VisibilityRole>();
  for (const item of raw) {
    if (item === "admin" || item === "approved" || item === "pending" || item === "guest") {
      valid.add(item);
    }
  }
  return Array.from(valid);
}

function sanitizeUserIdList(raw: unknown): string[] {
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

function sanitizeRoleMessageOverride(raw: unknown): VisibilityRoleMessageOverride | undefined {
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

function sanitizeRoleMessages(raw: unknown): VisibilityRoleMessages | undefined {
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

function normalizeStoredRule(section: VisibilitySectionKey, raw: unknown): VisibilityRuleRecord {
  const def = createDefaultVisibilityRule(section);
  if (!raw || typeof raw !== "object") return def;
  const r = raw as Partial<VisibilityRuleRecord>;
  const displayMode: VisibilityDisplayMode = r.displayMode === "hidden" ? "hidden" : "notice";
  const messageZh =
    typeof r.messageZh === "string" && r.messageZh.trim() ? r.messageZh.trim().slice(0, 240) : def.messageZh;
  const messageEn =
    typeof r.messageEn === "string" && r.messageEn.trim() ? r.messageEn.trim().slice(0, 240) : def.messageEn;
  const roleMessages = sanitizeRoleMessages(r.roleMessages);

  return {
    section,
    enabled: Boolean(r.enabled),
    displayMode,
    hideMessage: Boolean(r.hideMessage),
    showAuthButtons: r.showAuthButtons !== undefined ? Boolean(r.showAuthButtons) : Boolean(def.showAuthButtons),
    messageZh,
    messageEn,
    ...(roleMessages ? { roleMessages } : {}),
    allowedRoles: sanitizeRoleList(r.allowedRoles, def.allowedRoles),
    allowUserIds: sanitizeUserIdList(r.allowUserIds),
    denyUserIds: sanitizeUserIdList(r.denyUserIds),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : undefined,
    updatedBy: typeof r.updatedBy === "string" ? r.updatedBy : undefined
  };
}

export async function getVisibilityRules(
  kv: KVNamespace
): Promise<Record<VisibilitySectionKey, VisibilityRuleRecord>> {
  const defaults = createDefaultVisibilityRules();
  const raw = await kv.get(VISIBILITY_STORAGE_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return defaults;
    const out = { ...defaults };
    for (const sec of VISIBILITY_SECTIONS) {
      if (parsed[sec]) {
        out[sec] = normalizeStoredRule(sec, parsed[sec]);
      }
    }
    return out;
  } catch {
    return defaults;
  }
}

export async function saveVisibilityRules(
  kv: KVNamespace,
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>
): Promise<void> {
  await kv.put(VISIBILITY_STORAGE_KEY, JSON.stringify(rules));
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

function buildMaskedState(
  rule: VisibilityRuleRecord,
  role: "owner" | VisibilityRole
): SectionVisibilityState {
  if (rule.displayMode === "hidden") {
    return { visible: false, displayMode: "hidden" };
  }
  const authFlag = rule.showAuthButtons ? { showAuthButtons: true as const } : {};
  if (rule.hideMessage) {
    return {
      visible: false,
      displayMode: "notice",
      hideMessage: true,
      ...authFlag,
      messageZh: "",
      messageEn: ""
    };
  }
  const { messageZh, messageEn } = resolveMaskedMessageForRole(rule, role);
  return {
    visible: false,
    displayMode: "notice",
    ...authFlag,
    messageZh,
    messageEn
  };
}

/**
 * Strict server-side visibility evaluation order:
 * 1. Owner is ALWAYS exempt (cannot be locked out by any rule or denyUserIds)
 * 2. If enabled === false -> visible
 * 3. If user in denyUserIds -> masked (overrides allowedRoles & allowUserIds)
 * 4. If user in allowUserIds -> visible (overrides role blocks)
 * 5. If user's visibility role in allowedRoles -> visible
 * 6. Otherwise -> masked (with per-role message fallback to default, zero leakage of other roles)
 */
export function evaluateSectionVisibility(
  rule: VisibilityRuleRecord,
  user: PublicUser | null
): SectionVisibilityState {
  const role = resolveUserVisibilityRole(user);
  if (role === "owner") {
    return { visible: true };
  }
  if (!rule.enabled) {
    return { visible: true };
  }
  const userId = user?.id;
  if (userId && rule.denyUserIds.includes(userId)) {
    return buildMaskedState(rule, role);
  }
  if (userId && rule.allowUserIds.includes(userId)) {
    return { visible: true };
  }
  if (rule.allowedRoles.includes(role)) {
    return { visible: true };
  }
  return buildMaskedState(rule, role);
}

/**
 * Evaluates effective visibility for a target section, respecting `site_maintenance` first
 * and `install_sync` before `install_sync_macos` / `install_sync_windows` / `install_sync_linux`.
 * Owner always bypasses site_maintenance and every section rule.
 */
export function getEffectiveSectionVisibility(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  section: VisibilitySectionKey,
  user: PublicUser | null
): SectionVisibilityState {
  const maint = evaluateSectionVisibility(rules.site_maintenance, user);
  if (!maint.visible) {
    return maint;
  }
  if (section === "site_maintenance") {
    return { visible: true };
  }
  if (
    section === "install_sync_macos" ||
    section === "install_sync_windows" ||
    section === "install_sync_linux"
  ) {
    const parent = evaluateSectionVisibility(rules.install_sync, user);
    if (!parent.visible) {
      return parent;
    }
  }
  return evaluateSectionVisibility(rules[section], user);
}

/**
 * Produces the minimal per-section visibility map safe to return to the client.
 * Never includes allowedRoles, allowUserIds, denyUserIds, roleMessages, or full rule records.
 */
export function evaluateAllVisibility(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  user: PublicUser | null
): VisibilityMap {
  const maint = evaluateSectionVisibility(rules.site_maintenance, user);
  const installSync = !maint.visible ? maint : evaluateSectionVisibility(rules.install_sync, user);
  return {
    site_maintenance: maint,
    server_connection: !maint.visible ? maint : evaluateSectionVisibility(rules.server_connection, user),
    install_sync: installSync,
    install_sync_macos: !installSync.visible
      ? installSync
      : evaluateSectionVisibility(rules.install_sync_macos, user),
    install_sync_windows: !installSync.visible
      ? installSync
      : evaluateSectionVisibility(rules.install_sync_windows, user),
    install_sync_linux: !installSync.visible
      ? installSync
      : evaluateSectionVisibility(rules.install_sync_linux, user),
    mods: !maint.visible ? maint : evaluateSectionVisibility(rules.mods, user),
    resourcepacks: !maint.visible ? maint : evaluateSectionVisibility(rules.resourcepacks, user),
    suggestions: !maint.visible ? maint : evaluateSectionVisibility(rules.suggestions, user)
  };
}

function stripAdminRoleMessage(roleMessages?: VisibilityRoleMessages): VisibilityRoleMessages | undefined {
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

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

function sameRoleMessageOverride(
  a?: VisibilityRoleMessageOverride,
  b?: VisibilityRoleMessageOverride
): boolean {
  return (a?.messageZh || "") === (b?.messageZh || "") && (a?.messageEn || "") === (b?.messageEn || "");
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
  await saveVisibilityRules(kv, nextRules);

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

// ─── v1.5.0: Per-Item Pack Visibility, Sorting & Adjacent Locked Merging ─────

import type {
  AdminPackItemVisibilityEntry,
  PackCategory,
  PackDisplayEntry,
  PackDisplaySettings,
  PackItemVisibilityRule,
  PackModItem,
  PackResourcePackItem,
  PackSortMode
} from "../shared/types";

export const PACK_DISPLAY_STORAGE_KEY = "portal:pack_display:v1";

export const DEFAULT_ITEM_NOTICE_ZH = "籌備中，敬請期待";
export const DEFAULT_ITEM_NOTICE_EN = "In preparation — check back soon.";

export const DEFAULT_MERGED_LOCKED_TEMPLATE_ZH = "{count} 個籌備中項目";
export const DEFAULT_MERGED_LOCKED_TEMPLATE_EN = "{count} items in preparation";

/**
 * Formats a merged locked card label:
 * - If the template includes `{count}`, replaces every `{count}` with the merged item count.
 * - If it does NOT include `{count}`, returns the custom text as-is (without appending count).
 */
export function formatMergedLockedText(template: string | undefined, count: number, fallback: string): string {
  const clean = typeof template === "string" && template.trim() ? template.trim().slice(0, 120) : fallback;
  if (clean.includes("{count}")) {
    return clean.replace(/\{count\}/g, String(count));
  }
  return clean;
}

export function cloneDefaultPackCategories(): PackCategory[] {
  return DEFAULT_PACK_CATEGORIES.map((c, idx) => ({ ...c, order: idx }));
}

export function sanitizePackCategories(raw: unknown): PackCategory[] {
  if (!Array.isArray(raw)) return cloneDefaultPackCategories();
  const seen = new Set<string>();
  const out: PackCategory[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<PackCategory>;
    const rawId = typeof obj.id === "string" ? obj.id.trim().toLowerCase() : "";
    const id = rawId.replace(/[^a-z0-9_-]/g, "").slice(0, 48);
    if (!id || id === "__uncategorized__" || seen.has(id)) continue;
    const nameZh = typeof obj.nameZh === "string" ? obj.nameZh.trim().slice(0, 40) : "";
    const nameEn = typeof obj.nameEn === "string" ? obj.nameEn.trim().slice(0, 40) : "";
    if (!nameZh && !nameEn) continue;
    seen.add(id);
    out.push({
      id,
      nameZh: nameZh || nameEn,
      nameEn: nameEn || nameZh,
      order: typeof obj.order === "number" && Number.isFinite(obj.order) ? obj.order : out.length
    });
  }
  out.sort((a, b) => a.order - b.order);
  return out.map((c, idx) => ({ ...c, order: idx })).slice(0, 40);
}

export function sanitizeItemCategories(
  raw: unknown,
  validCategoryIds: Set<string>
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim();
    const cleanCat = typeof v === "string" ? v.trim().toLowerCase() : "";
    if (
      cleanKey &&
      cleanKey.length <= 240 &&
      !cleanKey.includes("..") &&
      cleanCat &&
      validCategoryIds.has(cleanCat)
    ) {
      out[cleanKey] = cleanCat;
    }
  }
  return out;
}

export function createDefaultPackDisplaySettings(): PackDisplaySettings {
  return {
    sortMode: "default",
    customOrderMods: [],
    customOrderRps: [],
    mergeAdjacentLocked: true,
    mergedLockedTemplateZh: DEFAULT_MERGED_LOCKED_TEMPLATE_ZH,
    mergedLockedTemplateEn: DEFAULT_MERGED_LOCKED_TEMPLATE_EN,
    mergeInstallTerminalLocks: false,
    mergedInstallTerminalMessageZh: DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
    mergedInstallTerminalMessageEn: DEFAULT_MERGED_INSTALL_TERMINAL_EN,
    mergeInstallTerminalRoles: [...ALL_VISIBILITY_ROLES],
    mergedInstallTerminalHideMessage: false,
    mergedInstallTerminalShowAuthButtons: false,
    categories: cloneDefaultPackCategories(),
    itemCategories: {},
    items: {}
  };
}

// ─── v1.7.1: Per-role merged install-terminal lock card ─────────────────────

export interface InstallTerminalMergePatch {
  mergeInstallTerminalLocks?: boolean;
  mergeInstallTerminalRoles?: string[];
  mergedInstallTerminalMessageZh?: string;
  mergedInstallTerminalMessageEn?: string;
  mergedInstallTerminalHideMessage?: boolean;
  mergedInstallTerminalShowAuthButtons?: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessagePatch | null;
}

export type InstallTerminalMergeStored = Pick<
  PackDisplaySettings,
  | "mergeInstallTerminalLocks"
  | "mergeInstallTerminalRoles"
  | "mergedInstallTerminalMessageZh"
  | "mergedInstallTerminalMessageEn"
  | "mergedInstallTerminalHideMessage"
  | "mergedInstallTerminalShowAuthButtons"
  | "mergedInstallTerminalRoleMessages"
>;

/**
 * Applies a merge-settings patch on top of the current settings.
 * Legacy settings (merge enabled but no roles stored) are treated as "merge for every role".
 * Non-owner admins can never touch the `admin` role selection or `admin` role message override.
 */
export function applyInstallTerminalMergePatch(
  current: PackDisplaySettings,
  patch: InstallTerminalMergePatch,
  isActorOwner: boolean
): InstallTerminalMergeStored {
  const currentRoles = Array.isArray(current.mergeInstallTerminalRoles)
    ? sanitizeRoleList(current.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];

  let nextRoles = currentRoles;
  if (patch.mergeInstallTerminalRoles !== undefined) {
    const sanitized = sanitizeRoleList(patch.mergeInstallTerminalRoles, []);
    if (isActorOwner) {
      nextRoles = sanitized;
    } else {
      const nonAdmin = sanitized.filter((r) => r !== "admin");
      nextRoles = currentRoles.includes("admin") ? ["admin", ...nonAdmin] : nonAdmin;
    }
  }

  let nextRoleMessages: VisibilityRoleMessages | undefined = sanitizeRoleMessages(
    current.mergedInstallTerminalRoleMessages
  );
  if (patch.mergedInstallTerminalRoleMessages === null) {
    if (isActorOwner) {
      nextRoleMessages = undefined;
    } else {
      const keepAdmin = sanitizeRoleMessageOverride(nextRoleMessages?.admin);
      nextRoleMessages = keepAdmin ? { admin: keepAdmin } : undefined;
    }
  } else if (
    patch.mergedInstallTerminalRoleMessages &&
    typeof patch.mergedInstallTerminalRoleMessages === "object"
  ) {
    const editable = isActorOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;
    const merged: VisibilityRoleMessages = {};
    const prevAdmin = sanitizeRoleMessageOverride(nextRoleMessages?.admin);
    if (!isActorOwner && prevAdmin) merged.admin = prevAdmin;
    for (const role of editable) {
      if (Object.prototype.hasOwnProperty.call(patch.mergedInstallTerminalRoleMessages, role)) {
        const rawVal = patch.mergedInstallTerminalRoleMessages[role];
        const cleaned = rawVal === null ? undefined : sanitizeRoleMessageOverride(rawVal);
        if (cleaned) merged[role] = cleaned;
      } else {
        const prev = sanitizeRoleMessageOverride(nextRoleMessages?.[role]);
        if (prev) merged[role] = prev;
      }
    }
    nextRoleMessages = Object.keys(merged).length > 0 ? merged : undefined;
  }

  return {
    mergeInstallTerminalLocks:
      patch.mergeInstallTerminalLocks !== undefined
        ? Boolean(patch.mergeInstallTerminalLocks)
        : Boolean(current.mergeInstallTerminalLocks),
    mergeInstallTerminalRoles: nextRoles,
    mergedInstallTerminalMessageZh:
      patch.mergedInstallTerminalMessageZh !== undefined
        ? String(patch.mergedInstallTerminalMessageZh).trim().slice(0, 240) || DEFAULT_MERGED_INSTALL_TERMINAL_ZH
        : current.mergedInstallTerminalMessageZh || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
    mergedInstallTerminalMessageEn:
      patch.mergedInstallTerminalMessageEn !== undefined
        ? String(patch.mergedInstallTerminalMessageEn).trim().slice(0, 240) || DEFAULT_MERGED_INSTALL_TERMINAL_EN
        : current.mergedInstallTerminalMessageEn || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
    mergedInstallTerminalHideMessage:
      patch.mergedInstallTerminalHideMessage !== undefined
        ? Boolean(patch.mergedInstallTerminalHideMessage)
        : Boolean(current.mergedInstallTerminalHideMessage),
    mergedInstallTerminalShowAuthButtons:
      patch.mergedInstallTerminalShowAuthButtons !== undefined
        ? Boolean(patch.mergedInstallTerminalShowAuthButtons)
        : Boolean(current.mergedInstallTerminalShowAuthButtons),
    ...(nextRoleMessages ? { mergedInstallTerminalRoleMessages: nextRoleMessages } : {})
  };
}

/** Full merge-settings payload for the admin API (owner sees every role; admins never see `admin`-role data). */
export function buildAdminInstallTerminalMergeView(
  settings: PackDisplaySettings,
  isActorOwner: boolean
): {
  mergeInstallTerminalLocks: boolean;
  mergedInstallTerminalMessageZh: string;
  mergedInstallTerminalMessageEn: string;
  mergeInstallTerminalRoles: VisibilityRole[];
  mergedInstallTerminalHideMessage: boolean;
  mergedInstallTerminalShowAuthButtons: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessages;
} {
  const roles = Array.isArray(settings.mergeInstallTerminalRoles)
    ? sanitizeRoleList(settings.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];
  const rawMsgs = sanitizeRoleMessages(settings.mergedInstallTerminalRoleMessages);
  const msgs = isActorOwner ? rawMsgs : stripAdminRoleMessage(rawMsgs);
  return {
    mergeInstallTerminalLocks: Boolean(settings.mergeInstallTerminalLocks),
    mergedInstallTerminalMessageZh: settings.mergedInstallTerminalMessageZh || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
    mergedInstallTerminalMessageEn: settings.mergedInstallTerminalMessageEn || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
    mergeInstallTerminalRoles: isActorOwner ? roles : roles.filter((r) => r !== "admin"),
    mergedInstallTerminalHideMessage: Boolean(settings.mergedInstallTerminalHideMessage),
    mergedInstallTerminalShowAuthButtons: Boolean(settings.mergedInstallTerminalShowAuthButtons),
    ...(msgs ? { mergedInstallTerminalRoleMessages: msgs } : {})
  };
}

/**
 * Resolves the merged-lock settings for ONE viewer. `enabled` is true only when the master switch is on
 * and the viewer's role is selected; message is resolved per role (override → default). Zero leakage of other roles.
 */
export function resolveInstallTerminalMergeForUser(
  settings: PackDisplaySettings,
  user: PublicUser | null
): { enabled: boolean; messageZh: string; messageEn: string; hideMessage: boolean; showAuthButtons: boolean } {
  const role = resolveUserVisibilityRole(user);
  const roles = Array.isArray(settings.mergeInstallTerminalRoles)
    ? sanitizeRoleList(settings.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];
  const lookupRole: VisibilityRole = role === "owner" ? "admin" : role;
  const enabled = Boolean(settings.mergeInstallTerminalLocks) && roles.includes(lookupRole);
  const baseZh = settings.mergedInstallTerminalMessageZh?.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
  const baseEn = settings.mergedInstallTerminalMessageEn?.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_EN;
  const override = role === "owner" ? undefined : settings.mergedInstallTerminalRoleMessages?.[lookupRole];
  return {
    enabled,
    messageZh: override?.messageZh?.trim() || baseZh,
    messageEn: override?.messageEn?.trim() || baseEn,
    hideMessage: Boolean(settings.mergedInstallTerminalHideMessage),
    showAuthButtons: Boolean(settings.mergedInstallTerminalShowAuthButtons)
  };
}

export function createDefaultPackItemRule(): PackItemVisibilityRule {
  return {
    enabled: false,
    displayMode: "notice",
    hideMessage: false,
    messageZh: DEFAULT_ITEM_NOTICE_ZH,
    messageEn: DEFAULT_ITEM_NOTICE_EN,
    allowedRoles: ["admin"],
    allowUserIds: [],
    denyUserIds: []
  };
}

function normalizePackItemRule(raw: unknown): PackItemVisibilityRule {
  const def = createDefaultPackItemRule();
  if (!raw || typeof raw !== "object") return def;
  const r = raw as Partial<PackItemVisibilityRule>;
  const displayMode: VisibilityDisplayMode = r.displayMode === "hidden" ? "hidden" : "notice";
  const messageZh =
    typeof r.messageZh === "string" && r.messageZh.trim() ? r.messageZh.trim().slice(0, 240) : def.messageZh;
  const messageEn =
    typeof r.messageEn === "string" && r.messageEn.trim() ? r.messageEn.trim().slice(0, 240) : def.messageEn;
  const roleMessages = sanitizeRoleMessages(r.roleMessages);

  const highlight = sanitizeItemHighlightBadge(r.highlight);

  return {
    enabled: Boolean(r.enabled),
    displayMode,
    hideMessage: Boolean(r.hideMessage),
    messageZh,
    messageEn,
    ...(roleMessages ? { roleMessages } : {}),
    allowedRoles: sanitizeRoleList(r.allowedRoles, def.allowedRoles),
    allowUserIds: sanitizeUserIdList(r.allowUserIds),
    denyUserIds: sanitizeUserIdList(r.denyUserIds),
    ...(highlight ? { highlight } : {}),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : undefined,
    updatedBy: typeof r.updatedBy === "string" ? r.updatedBy : undefined
  };
}

function sanitizePathList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const clean = item.trim();
      if (clean && clean.length <= 240 && !clean.includes("..")) {
        out.add(clean);
      }
    }
  }
  return Array.from(out).slice(0, 500);
}

export async function getPackDisplaySettings(kv: KVNamespace): Promise<PackDisplaySettings> {
  const defaults = createDefaultPackDisplaySettings();
  const raw = await kv.get(PACK_DISPLAY_STORAGE_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<PackDisplaySettings>;
    if (!parsed || typeof parsed !== "object") return defaults;
    const sortMode: PackSortMode =
      parsed.sortMode === "name_asc" || parsed.sortMode === "custom" || parsed.sortMode === "category"
        ? parsed.sortMode
        : "default";
    const items: Record<string, PackItemVisibilityRule> = {};
    if (parsed.items && typeof parsed.items === "object") {
      for (const [key, val] of Object.entries(parsed.items)) {
        const cleanKey = key.trim();
        if (cleanKey && cleanKey.length <= 240 && !cleanKey.includes("..")) {
          items[cleanKey] = normalizePackItemRule(val);
        }
      }
    }
    const mergedLockedTemplateZh =
      typeof parsed.mergedLockedTemplateZh === "string" && parsed.mergedLockedTemplateZh.trim()
        ? parsed.mergedLockedTemplateZh.trim().slice(0, 120)
        : DEFAULT_MERGED_LOCKED_TEMPLATE_ZH;
    const mergedLockedTemplateEn =
      typeof parsed.mergedLockedTemplateEn === "string" && parsed.mergedLockedTemplateEn.trim()
        ? parsed.mergedLockedTemplateEn.trim().slice(0, 120)
        : DEFAULT_MERGED_LOCKED_TEMPLATE_EN;
    const mergedInstallTerminalMessageZh =
      typeof parsed.mergedInstallTerminalMessageZh === "string" && parsed.mergedInstallTerminalMessageZh.trim()
        ? parsed.mergedInstallTerminalMessageZh.trim().slice(0, 240)
        : DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
    const mergedInstallTerminalMessageEn =
      typeof parsed.mergedInstallTerminalMessageEn === "string" && parsed.mergedInstallTerminalMessageEn.trim()
        ? parsed.mergedInstallTerminalMessageEn.trim().slice(0, 240)
        : DEFAULT_MERGED_INSTALL_TERMINAL_EN;
    const pinnedNoticeMods = sanitizePinnedNoticeBanner(parsed.pinnedNoticeMods);
    const pinnedNoticeRps = sanitizePinnedNoticeBanner(parsed.pinnedNoticeRps);
    const categories = sanitizePackCategories(parsed.categories);
    const validCatIds = new Set(categories.map((c) => c.id));
    const itemCategories = sanitizeItemCategories(parsed.itemCategories, validCatIds);
    return {
      sortMode,
      customOrderMods: sanitizePathList(parsed.customOrderMods),
      customOrderRps: sanitizePathList(parsed.customOrderRps),
      mergeAdjacentLocked: parsed.mergeAdjacentLocked !== false,
      mergedLockedTemplateZh,
      mergedLockedTemplateEn,
      mergeInstallTerminalLocks: Boolean(parsed.mergeInstallTerminalLocks),
      mergedInstallTerminalMessageZh,
      mergedInstallTerminalMessageEn,
      mergeInstallTerminalRoles: Array.isArray(parsed.mergeInstallTerminalRoles)
        ? sanitizeRoleList(parsed.mergeInstallTerminalRoles, [])
        : [...ALL_VISIBILITY_ROLES],
      mergedInstallTerminalHideMessage: Boolean(parsed.mergedInstallTerminalHideMessage),
      mergedInstallTerminalShowAuthButtons: Boolean(parsed.mergedInstallTerminalShowAuthButtons),
      ...(sanitizeRoleMessages(parsed.mergedInstallTerminalRoleMessages)
        ? { mergedInstallTerminalRoleMessages: sanitizeRoleMessages(parsed.mergedInstallTerminalRoleMessages) }
        : {}),
      ...(pinnedNoticeMods ? { pinnedNoticeMods } : {}),
      ...(pinnedNoticeRps ? { pinnedNoticeRps } : {}),
      categories,
      itemCategories,
      items
    };
  } catch {
    return defaults;
  }
}

export async function savePackDisplaySettings(
  kv: KVNamespace,
  settings: PackDisplaySettings
): Promise<void> {
  await kv.put(PACK_DISPLAY_STORAGE_KEY, JSON.stringify(settings));
}

function resolveItemMaskedMessage(
  rule: PackItemVisibilityRule,
  role: "owner" | VisibilityRole
): { messageZh: string; messageEn: string } {
  const fallbackZh = rule.messageZh?.trim() || DEFAULT_ITEM_NOTICE_ZH;
  const fallbackEn = rule.messageEn?.trim() || DEFAULT_ITEM_NOTICE_EN;
  if (role === "owner") {
    return { messageZh: fallbackZh, messageEn: fallbackEn };
  }
  const ov = rule.roleMessages?.[role];
  return {
    messageZh: ov?.messageZh?.trim() || fallbackZh,
    messageEn: ov?.messageEn?.trim() || fallbackEn
  };
}

function buildItemNoticeState(
  rule: PackItemVisibilityRule,
  role: "owner" | VisibilityRole
): SectionVisibilityState {
  if (rule.displayMode === "hidden") return { visible: false, displayMode: "hidden" };
  if (rule.hideMessage) {
    return { visible: false, displayMode: "notice", hideMessage: true, messageZh: "", messageEn: "" };
  }
  return { visible: false, displayMode: "notice", ...resolveItemMaskedMessage(rule, role) };
}

export function evaluatePackItemVisibility(
  rule: PackItemVisibilityRule | undefined,
  user: PublicUser | null
): SectionVisibilityState {
  const role = resolveUserVisibilityRole(user);
  if (role === "owner") return { visible: true };
  if (!rule || !rule.enabled) return { visible: true };
  const userId = user?.id;
  if (userId && rule.denyUserIds.includes(userId)) {
    return buildItemNoticeState(rule, role);
  }
  if (userId && rule.allowUserIds.includes(userId)) {
    return { visible: true };
  }
  if (rule.allowedRoles.includes(role)) {
    return { visible: true };
  }
  return buildItemNoticeState(rule, role);
}

export interface TeaserSlot {
  id: string;
  messageZh?: string;
  messageEn?: string;
}

/**
 * Evaluates, orders, and optionally merges adjacent locked entries for Mods or Resource Packs.
 * - Hidden items are strictly omitted (zero holes, zero leakage).
 * - Notice-locked items emit ONLY opaque token + localized message (never name/path/URL/hash).
 * - Teaser drafts emit ONLY opaque token + localized message (never name/URL/notes).
 */
export function buildOrderedDisplayEntries<T extends PackModItem | PackResourcePackItem>(params: {
  items: T[];
  settings: PackDisplaySettings;
  user: PublicUser | null;
  kind: "mod" | "resourcepack";
  teasers?: TeaserSlot[];
}): { visibleItems: T[]; displayEntries: PackDisplayEntry<T>[] } {
  const { items, settings, user, kind, teasers = [] } = params;
  const customOrder = kind === "mod" ? settings.customOrderMods : settings.customOrderRps;
  const orderIndex = new Map<string, number>();
  customOrder.forEach((p, idx) => orderIndex.set(p, idx));

  type InternalEntry = {
    isLocked: boolean;
    isOptional: boolean;
    isServerOnly: boolean;
    sortName: string;
    customIdx: number;
    pathKey: string;
    entry: PackDisplayEntry<T>;
    rawItem?: T;
  };

  const bucket: InternalEntry[] = [];
  let lockSeq = 0;

  for (const item of items) {
    const rule = settings.items[item.path];
    const vis = evaluatePackItemVisibility(rule, user);
    if (!vis.visible) {
      if (vis.displayMode === "hidden") {
        // Strictly omit hidden items (zero grid gaps, zero leakage)
        continue;
      }
      lockSeq += 1;
      bucket.push({
        isLocked: true,
        isOptional: false,
        isServerOnly: false,
        sortName: "\uffff",
        customIdx: orderIndex.has(item.path) ? orderIndex.get(item.path)! : Number.MAX_SAFE_INTEGER,
        pathKey: item.path,
        entry: {
          kind: "locked",
          token: `locked-${kind}-${lockSeq}`,
          ...(vis.hideMessage ? { hideMessage: true } : {}),
          messageZh: vis.messageZh,
          messageEn: vis.messageEn,
          source: "item"
        }
      });
      continue;
    }
    const activeHighlight = resolveActiveItemHighlight(rule?.highlight);
    const enrichedItem: T = activeHighlight ? { ...item, highlight: activeHighlight } : item;
    const isServerOnly = kind === "mod" && "side" in item && item.side === "server";
    bucket.push({
      isLocked: false,
      isOptional: !isServerOnly && Boolean(item.optional),
      isServerOnly,
      sortName: item.name.toLowerCase(),
      customIdx: orderIndex.has(item.path) ? orderIndex.get(item.path)! : Number.MAX_SAFE_INTEGER,
      pathKey: item.path,
      entry: { kind: "item", item: enrichedItem },
      rawItem: enrichedItem
    });
  }

  for (let i = 0; i < teasers.length; i += 1) {
    const t = teasers[i];
    lockSeq += 1;
    bucket.push({
      isLocked: true,
      isOptional: false,
      isServerOnly: false,
      sortName: "\uffff",
      customIdx: Number.MAX_SAFE_INTEGER,
      pathKey: `teaser:${t.id}`,
      entry: {
        kind: "locked",
        token: `teaser-${kind}-${lockSeq}`,
        messageZh: t.messageZh?.trim() || DEFAULT_ITEM_NOTICE_ZH,
        messageEn: t.messageEn?.trim() || DEFAULT_ITEM_NOTICE_EN,
        source: "teaser"
      }
    });
  }

  // 4-layer default sort: 0 Required -> 1 Optional -> 2 Server-only -> 3 Locked
  const cmpDefault = (a: InternalEntry, b: InternalEntry) => {
    const rank = (e: InternalEntry) => (e.isLocked ? 3 : e.isServerOnly ? 2 : e.isOptional ? 1 : 0);
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (a.isLocked && b.isLocked) return 0;
    return a.sortName.localeCompare(b.sortName);
  };

  if (settings.sortMode === "name_asc") {
    bucket.sort((a, b) => {
      // Keep locked/teaser entries at the end so alphabetical position never leaks hidden item names
      if (a.isLocked !== b.isLocked) return a.isLocked ? 1 : -1;
      if (a.isLocked && b.isLocked) return 0;
      return a.sortName.localeCompare(b.sortName);
    });
  } else if (settings.sortMode === "custom") {
    bucket.sort((a, b) => {
      if (a.customIdx !== b.customIdx) return a.customIdx - b.customIdx;
      return cmpDefault(a, b);
    });
  } else {
    bucket.sort(cmpDefault);
  }

  const categories = sanitizePackCategories(settings.categories);
  const itemCategories = settings.itemCategories || {};
  const validCatIds = new Set(categories.map((c) => c.id));

  const visibleItems: T[] = [];
  for (const b of bucket) {
    if (b.rawItem) {
      const catId = itemCategories[b.rawItem.path];
      let enriched = catId && validCatIds.has(catId) ? ({ ...b.rawItem, categoryId: catId } as T) : b.rawItem;
      if (kind === "mod" && "mtr3Locked" in enriched) {
        const modObj = enriched as unknown as PackModItem;
        const dynamicMtr3 = detectMtr3Locked({
          slug: modObj.slug,
          name: modObj.name,
          filename: modObj.filename,
          versionLabel: modObj.versionLabel,
          categoryId: modObj.categoryId,
          mtr3Locked: modObj.mtr3Locked
        });
        if (dynamicMtr3 !== modObj.mtr3Locked) {
          enriched = { ...modObj, mtr3Locked: dynamicMtr3 } as unknown as T;
        }
      }
      visibleItems.push(enriched);
      b.entry = { kind: "item", item: enriched };
      b.rawItem = enriched;
    }
  }

  const formatLockedRuns = (list: PackDisplayEntry<T>[]): PackDisplayEntry<T>[] => {
    if (!settings.mergeAdjacentLocked) return list;
    const merged: PackDisplayEntry<T>[] = [];
    let pendingLocks: Array<Extract<PackDisplayEntry<T>, { kind: "locked" }>> = [];
    let groupSeq = 0;

    const flushLocks = () => {
      if (pendingLocks.length === 0) return;
      if (pendingLocks.length === 1) {
        merged.push(pendingLocks[0]);
      } else {
        groupSeq += 1;
        const count = pendingLocks.length;
        merged.push({
          kind: "locked_group",
          token: `locked-group-${kind}-${groupSeq}`,
          count,
          messageZh: formatMergedLockedText(
            settings.mergedLockedTemplateZh,
            count,
            DEFAULT_MERGED_LOCKED_TEMPLATE_ZH
          ),
          messageEn: formatMergedLockedText(
            settings.mergedLockedTemplateEn,
            count,
            DEFAULT_MERGED_LOCKED_TEMPLATE_EN
          )
        });
      }
      pendingLocks = [];
    };

    for (const entry of list) {
      if (entry.kind === "locked") {
        pendingLocks.push(entry);
      } else {
        flushLocks();
        merged.push(entry);
      }
    }
    flushLocks();
    return merged;
  };

  if (settings.sortMode === "category") {
    const groupedVisible = new Map<string, InternalEntry[]>();
    const uncategorized: InternalEntry[] = [];
    const lockedEntries: InternalEntry[] = [];

    for (const b of bucket) {
      if (b.isLocked) {
        // Keep locked & teaser slots strictly at the end without disclosing private category/name hints
        lockedEntries.push(b);
        continue;
      }
      const catId = b.rawItem?.categoryId;
      if (catId && validCatIds.has(catId)) {
        const list = groupedVisible.get(catId) || [];
        list.push(b);
        groupedVisible.set(catId, list);
      } else {
        uncategorized.push(b);
      }
    }

    const assembled: PackDisplayEntry<T>[] = [];
    const orderedVisibleItems: T[] = [];
    let hasCategorized = false;

    for (const cat of categories) {
      const list = groupedVisible.get(cat.id);
      if (!list || list.length === 0) continue; // Never render empty categories
      hasCategorized = true;
      list.sort(cmpDefault);
      assembled.push({
        kind: "category_header",
        token: `cat-${kind}-${cat.id}`,
        categoryId: cat.id,
        nameZh: cat.nameZh,
        nameEn: cat.nameEn,
        count: list.length
      });
      for (const e of list) {
        if (e.rawItem) orderedVisibleItems.push(e.rawItem);
        assembled.push(e.entry);
      }
    }

    if (uncategorized.length > 0) {
      uncategorized.sort(cmpDefault);
      if (hasCategorized) {
        assembled.push({
          kind: "category_header",
          token: `cat-${kind}-__uncategorized__`,
          categoryId: "__uncategorized__",
          nameZh: "其他／未分類",
          nameEn: "Other / Uncategorized",
          count: uncategorized.length
        });
      }
      for (const e of uncategorized) {
        if (e.rawItem) orderedVisibleItems.push(e.rawItem);
        assembled.push(e.entry);
      }
    }

    const trailingLocked = formatLockedRuns(lockedEntries.map((e) => e.entry));
    return {
      visibleItems: orderedVisibleItems,
      displayEntries: [...assembled, ...trailingLocked]
    };
  }

  return {
    visibleItems,
    displayEntries: formatLockedRuns(bucket.map((b) => b.entry))
  };
}

export function buildAdminPackItemEntries(
  mods: PackModItem[],
  rps: PackResourcePackItem[],
  settings: PackDisplaySettings,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): AdminPackItemVisibilityEntry[] {
  const isActorOwner = actor.role === "owner";
  const staffIds = new Set<string>(["admin"]);
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
  }

  const categories = sanitizePackCategories(settings.categories);
  const validCatIds = new Set(categories.map((c) => c.id));
  const itemCategories = settings.itemCategories || {};

  const allSource: Array<{
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
    optional?: boolean;
    categoryId?: string;
  }> = [
    ...mods.map((m) => {
      const catId = itemCategories[m.path];
      return {
        path: m.path,
        name: m.name,
        kind: "mod" as const,
        side: m.side,
        optional: m.optional,
        categoryId: catId && validCatIds.has(catId) ? catId : ""
      };
    }),
    ...rps.map((r) => {
      const catId = itemCategories[r.path];
      return {
        path: r.path,
        name: r.name,
        kind: "resourcepack" as const,
        optional: r.optional,
        categoryId: catId && validCatIds.has(catId) ? catId : ""
      };
    })
  ];

  const out: AdminPackItemVisibilityEntry[] = [];
  for (const src of allSource) {
    const r = settings.items[src.path] || createDefaultPackItemRule();
    if (isActorOwner) {
      const cleanedRoleMsgs = sanitizeRoleMessages(r.roleMessages);
      out.push({
        ...src,
        enabled: r.enabled,
        displayMode: r.displayMode,
        hideMessage: Boolean(r.hideMessage),
        messageZh: r.messageZh,
        messageEn: r.messageEn,
        ...(cleanedRoleMsgs ? { roleMessages: cleanedRoleMsgs } : {}),
        ...(r.highlight ? { highlight: r.highlight } : {}),
        readOnly: false,
        allowedRoles: [...r.allowedRoles],
        allowUserIds: [...r.allowUserIds],
        denyUserIds: [...r.denyUserIds],
        updatedAt: r.updatedAt,
        updatedBy: r.updatedBy
      });
      continue;
    }

    const evalState = evaluatePackItemVisibility(r, actor);
    if (!evalState.visible) {
      if (evalState.displayMode === "hidden") {
        continue; // Stealth omit
      }
      const resolved = r.hideMessage ? { messageZh: "", messageEn: "" } : resolveItemMaskedMessage(r, "admin");
      out.push({
        path: src.path,
        name: src.name,
        kind: src.kind,
        side: src.side,
        optional: src.optional,
        enabled: true,
        displayMode: "notice",
        hideMessage: Boolean(r.hideMessage),
        messageZh: resolved.messageZh,
        messageEn: resolved.messageEn,
        readOnly: true,
        lockedNotice: true
      });
      continue;
    }

    const filteredRoleMsgs = stripAdminRoleMessage(r.roleMessages);
    out.push({
      ...src,
      enabled: r.enabled,
      displayMode: r.displayMode,
      hideMessage: Boolean(r.hideMessage),
      messageZh: r.messageZh,
      messageEn: r.messageEn,
      ...(filteredRoleMsgs ? { roleMessages: filteredRoleMsgs } : {}),
      ...(r.highlight ? { highlight: r.highlight } : {}),
      readOnly: false,
      allowedRoles: r.allowedRoles.filter((role) => role !== "admin"),
      allowUserIds: r.allowUserIds.filter((id) => !staffIds.has(id)),
      denyUserIds: r.denyUserIds.filter((id) => !staffIds.has(id)),
      updatedAt: r.updatedAt,
      updatedBy: r.updatedBy
    });
  }

  return out;
}

export async function updatePackItemVisibilityRule(
  kv: KVNamespace,
  itemPath: string,
  patch: VisibilityRulePatch & { categoryId?: string | null; highlight?: ItemHighlightBadge | null },
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): Promise<
  | { ok: true; settings: PackDisplaySettings; rule: PackItemVisibilityRule; ownerOnlyAudit: boolean; changed: boolean }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = itemPath.trim();
  if (!cleanPath || cleanPath.length > 240 || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }

  const settings = await getPackDisplaySettings(kv);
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
  await savePackDisplaySettings(kv, nextSettings);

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
    const res = await updateVisibilityRule(kv, p.section, p, actor, allUsers);
    if (!res.ok) return res;
    latestRules = res.rules;
    if (res.ownerOnlyAudit) anyOwnerOnly = true;
    updatedSections.push(p.section);
    if (res.changed) changedSections.push(p.section);
    if (res.newlyOpened) newlyOpenedSections.push(p.section);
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

// ─── v1.6.3: Pinned Notices, Item Highlights & Custom Suggestion Board Rules ───

function sanitizeHighlightTone(raw: unknown): HighlightTone {
  if (raw === "warning" || raw === "danger" || raw === "featured") return raw;
  return "info";
}

export function sanitizePinnedNoticeBanner(raw: unknown): PinnedNoticeBanner | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Partial<PinnedNoticeBanner>;
  const messageZh = typeof obj.messageZh === "string" ? obj.messageZh.trim().slice(0, 240) : "";
  const messageEn = typeof obj.messageEn === "string" ? obj.messageEn.trim().slice(0, 240) : "";
  const enabled = Boolean(obj.enabled) && Boolean(messageZh || messageEn);
  return {
    enabled,
    tone: sanitizeHighlightTone(obj.tone),
    messageZh,
    messageEn
  };
}

export function sanitizeItemHighlightBadge(
  raw: unknown,
  existing?: ItemHighlightBadge,
  nowMs: number = Date.now()
): ItemHighlightBadge | undefined {
  if (raw === null) return undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Partial<ItemHighlightBadge>;
  const labelZh = typeof obj.labelZh === "string" ? obj.labelZh.trim().slice(0, 80) : "";
  const labelEn = typeof obj.labelEn === "string" ? obj.labelEn.trim().slice(0, 80) : "";
  const enabled = Boolean(obj.enabled) && Boolean(labelZh || labelEn);
  const rawExpire = Number(obj.expireDays);
  const expireDays: 0 | 3 | 7 | 14 =
    rawExpire === 3 || rawExpire === 7 || rawExpire === 14 ? rawExpire : 0;

  let createdAt =
    typeof obj.createdAt === "string" && obj.createdAt.trim()
      ? obj.createdAt.trim()
      : existing?.createdAt || new Date(nowMs).toISOString();
  let expiresAt: string | undefined;

  if (enabled && expireDays > 0) {
    // Recompute expiry when enabling fresh, changing expireDays, or if missing
    const shouldRefreshExpiry =
      !existing?.enabled ||
      existing.expireDays !== expireDays ||
      !existing.expiresAt ||
      (typeof obj.expiresAt === "string" && obj.expiresAt.trim() === "");
    if (shouldRefreshExpiry) {
      createdAt = new Date(nowMs).toISOString();
      expiresAt = new Date(nowMs + expireDays * 86_400_000).toISOString();
    } else if (typeof obj.expiresAt === "string" && !Number.isNaN(Date.parse(obj.expiresAt))) {
      expiresAt = obj.expiresAt;
    } else {
      expiresAt = existing?.expiresAt;
    }
  } else {
    expiresAt = undefined;
  }

  return {
    enabled,
    tone: sanitizeHighlightTone(obj.tone),
    labelZh,
    labelEn,
    expireDays,
    createdAt,
    ...(expiresAt ? { expiresAt } : {})
  };
}

/**
 * Returns the highlight badge ONLY if enabled, non-empty, and not expired.
 * Callers must also ensure the owning item is visible before attaching it.
 */
export function resolveActiveItemHighlight(
  badge: ItemHighlightBadge | undefined,
  nowMs: number = Date.now()
): ItemHighlightBadge | undefined {
  if (!badge || !badge.enabled) return undefined;
  if (!badge.labelZh?.trim() && !badge.labelEn?.trim()) return undefined;
  if (badge.expiresAt) {
    const expMs = Date.parse(badge.expiresAt);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return undefined;
    }
  }
  return badge;
}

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
  await kv.put(SUGGESTION_BOARD_SETTINGS_KEY, JSON.stringify(settings));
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

export function arePackDisplayGlobalSettingsEqual(a: PackDisplaySettings, b: PackDisplaySettings): boolean {
  const stripItems = (s: PackDisplaySettings) => ({
    sortMode: s.sortMode,
    customOrderMods: s.customOrderMods || [],
    customOrderRps: s.customOrderRps || [],
    mergeAdjacentLocked: Boolean(s.mergeAdjacentLocked),
    mergedLockedTemplateZh: s.mergedLockedTemplateZh || "",
    mergedLockedTemplateEn: s.mergedLockedTemplateEn || "",
    mergeInstallTerminalLocks: Boolean(s.mergeInstallTerminalLocks),
    mergedInstallTerminalMessageZh: s.mergedInstallTerminalMessageZh || "",
    mergedInstallTerminalMessageEn: s.mergedInstallTerminalMessageEn || "",
    mergeInstallTerminalRoles: [...(s.mergeInstallTerminalRoles || [])].sort(),
    mergedInstallTerminalHideMessage: Boolean(s.mergedInstallTerminalHideMessage),
    mergedInstallTerminalShowAuthButtons: Boolean(s.mergedInstallTerminalShowAuthButtons),
    mergedInstallTerminalRoleMessages: s.mergedInstallTerminalRoleMessages || null,
    pinnedNoticeMods: s.pinnedNoticeMods || null,
    pinnedNoticeRps: s.pinnedNoticeRps || null,
    categories: s.categories || [],
    itemCategories: s.itemCategories || {}
  });
  return JSON.stringify(stripItems(a)) === JSON.stringify(stripItems(b));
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


