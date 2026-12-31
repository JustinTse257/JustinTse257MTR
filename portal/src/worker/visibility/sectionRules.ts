import type {
  PublicUser,
  SectionVisibilityState,
  VisibilityDisplayMode,
  VisibilityMap,
  VisibilityRole,
  VisibilityRuleRecord,
  VisibilitySectionKey
} from "../../shared/types";
import {
  DEFAULT_SERVER_CONN_ROLE_MESSAGES,
  DEFAULT_VISIBILITY_MESSAGES,
  VISIBILITY_SECTIONS
} from "../../shared/visibilityDefaults";
import { kvPutWithRetry } from "../kv/shared";
import {
  resolveMaskedMessageForRole,
  resolveUserVisibilityRole,
  sanitizeRoleList,
  sanitizeRoleMessages,
  sanitizeUserIdList
} from "./helpers";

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
  await kvPutWithRetry(kv, VISIBILITY_STORAGE_KEY, JSON.stringify(rules));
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
