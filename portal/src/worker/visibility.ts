import type {
  AdminVisibilityItem,
  PublicUser,
  SectionVisibilityState,
  VisibilityDisplayMode,
  VisibilityMap,
  VisibilityRole,
  VisibilityRuleRecord,
  VisibilitySectionKey
} from "../shared/types";
import type { StoredUserRecord } from "./types";

export const VISIBILITY_STORAGE_KEY = "portal:visibility:v1";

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

export function isVisibilitySectionKey(raw: string): raw is VisibilitySectionKey {
  return (VISIBILITY_SECTIONS as readonly string[]).includes(raw);
}

export function createDefaultVisibilityRule(section: VisibilitySectionKey): VisibilityRuleRecord {
  const msg = DEFAULT_VISIBILITY_MESSAGES[section];
  return {
    section,
    enabled: false,
    displayMode: "notice",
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

function normalizeStoredRule(section: VisibilitySectionKey, raw: unknown): VisibilityRuleRecord {
  const def = createDefaultVisibilityRule(section);
  if (!raw || typeof raw !== "object") return def;
  const r = raw as Partial<VisibilityRuleRecord>;
  const displayMode: VisibilityDisplayMode = r.displayMode === "hidden" ? "hidden" : "notice";
  const messageZh =
    typeof r.messageZh === "string" && r.messageZh.trim() ? r.messageZh.trim().slice(0, 240) : def.messageZh;
  const messageEn =
    typeof r.messageEn === "string" && r.messageEn.trim() ? r.messageEn.trim().slice(0, 240) : def.messageEn;

  return {
    section,
    enabled: Boolean(r.enabled),
    displayMode,
    messageZh,
    messageEn,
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

function buildMaskedState(rule: VisibilityRuleRecord): SectionVisibilityState {
  if (rule.displayMode === "hidden") {
    return { visible: false, displayMode: "hidden" };
  }
  return {
    visible: false,
    displayMode: "notice",
    messageZh: rule.messageZh,
    messageEn: rule.messageEn
  };
}

/**
 * Strict server-side visibility evaluation order:
 * 1. Owner is ALWAYS exempt (cannot be locked out by any rule or denyUserIds)
 * 2. If enabled === false -> visible
 * 3. If user in denyUserIds -> masked (overrides allowedRoles & allowUserIds)
 * 4. If user in allowUserIds -> visible (overrides role blocks)
 * 5. If user's visibility role in allowedRoles -> visible
 * 6. Otherwise -> masked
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
    return buildMaskedState(rule);
  }
  if (userId && rule.allowUserIds.includes(userId)) {
    return { visible: true };
  }
  if (rule.allowedRoles.includes(role)) {
    return { visible: true };
  }
  return buildMaskedState(rule);
}

/**
 * Evaluates effective visibility for a target section, respecting `site_maintenance` first.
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
  return evaluateSectionVisibility(rules[section], user);
}

/**
 * Produces the minimal per-section visibility map safe to return to the client.
 * Never includes allowedRoles, allowUserIds, denyUserIds, or full rule records.
 */
export function evaluateAllVisibility(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  user: PublicUser | null
): VisibilityMap {
  const maint = evaluateSectionVisibility(rules.site_maintenance, user);
  return {
    site_maintenance: maint,
    server_connection: !maint.visible ? maint : evaluateSectionVisibility(rules.server_connection, user),
    install_sync: !maint.visible ? maint : evaluateSectionVisibility(rules.install_sync, user),
    mods: !maint.visible ? maint : evaluateSectionVisibility(rules.mods, user),
    resourcepacks: !maint.visible ? maint : evaluateSectionVisibility(rules.resourcepacks, user),
    suggestions: !maint.visible ? maint : evaluateSectionVisibility(rules.suggestions, user)
  };
}

/**
 * Builds the Admin Console visibility management payload with strict Owner vs Admin isolation:
 * - Owner sees all 6 sections, all roles (including `admin`), and all allow/deny user IDs.
 * - Admin:
 *   - If a section masks this admin with `displayMode === "hidden"`, it is completely omitted (invisible).
 *   - If a section masks this admin with `displayMode === "notice"`, it is returned as readOnly locked state
 *     WITHOUT exposing allowedRoles, allowUserIds, denyUserIds, or any admin list.
 *   - If a section is visible to this admin, `admin` role is stripped from `allowedRoles`, and all admin/owner
 *     IDs are stripped from `allowUserIds` and `denyUserIds`.
 */
export function buildAdminVisibilityView(
  rules: Record<VisibilitySectionKey, VisibilityRuleRecord>,
  actor: PublicUser,
  allUsers: StoredUserRecord[]
): AdminVisibilityItem[] {
  if (actor.role === "owner") {
    return VISIBILITY_SECTIONS.map((section) => {
      const r = rules[section];
      return {
        section: r.section,
        enabled: r.enabled,
        displayMode: r.displayMode,
        messageZh: r.messageZh,
        messageEn: r.messageEn,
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
    const r = rules[section];
    const evalState = evaluateSectionVisibility(r, actor);
    if (!evalState.visible) {
      if (evalState.displayMode === "hidden") {
        // Completely invisible in this admin's console — do not leak existence or "locked by owner"
        continue;
      }
      // Read-only locked notice — zero leakage of roles, allowUserIds, denyUserIds, or other admins
      items.push({
        section: r.section,
        enabled: true,
        displayMode: "notice",
        messageZh: r.messageZh,
        messageEn: r.messageEn,
        readOnly: true,
        lockedNotice: true
      });
      continue;
    }

    items.push({
      section: r.section,
      enabled: r.enabled,
      displayMode: r.displayMode,
      messageZh: r.messageZh,
      messageEn: r.messageEn,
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

export interface VisibilityRulePatch {
  enabled?: boolean;
  displayMode?: VisibilityDisplayMode;
  messageZh?: string;
  messageEn?: string;
  allowedRoles?: string[];
  allowUserIds?: string[];
  denyUserIds?: string[];
}

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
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
    }
  | { ok: false; status: number; error: string }
> {
  const rules = await getVisibilityRules(kv);
  const existing = rules[section];
  const isActorOwner = actor.role === "owner";

  const staffIds = new Set<string>(["admin"]);
  const memberIds = new Set<string>();
  for (const u of allUsers) {
    if (u.role === "admin") staffIds.add(u.id);
    else memberIds.add(u.id);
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

    // Admin must NEVER touch "admin" role or add/modify any admin/owner in allow/deny lists
    if (Array.isArray(patch.allowedRoles) && patch.allowedRoles.includes("admin")) {
      return {
        ok: false,
        status: 403,
        error: "權限不足：管理員不可修改 Admin 身份組權限 / Forbidden: admins cannot modify the admin role toggle."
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
          error: "權限不足：管理員不可將 Admin 或 Owner 加入黑／白名單 / Forbidden: cannot target admin or owner accounts."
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
      const cleanMembers = cleaned.filter((id) => !staffIds.has(id) && (memberIds.size === 0 || memberIds.has(id) || true));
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

  const updatedRule: VisibilityRuleRecord = {
    section,
    enabled: nextEnabled,
    displayMode: nextDisplayMode,
    messageZh: nextMessageZh,
    messageEn: nextMessageEn,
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
  // Mark ownerOnly=true whenever admin-role masking is involved OR any per-user allow/deny list is modified.
  const prevAdminAllowed = existing.allowedRoles.includes("admin");
  const nextAdminAllowed = updatedRule.allowedRoles.includes("admin");
  const adminRoleAffected =
    prevAdminAllowed !== nextAdminAllowed ||
    (updatedRule.enabled && !nextAdminAllowed) ||
    (existing.enabled && !prevAdminAllowed);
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
    ownerOnlyAudit
  };
}
