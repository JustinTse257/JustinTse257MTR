import type {
  HighlightTone,
  ItemHighlightBadge,
  PackCategory,
  PackDisplaySettings,
  PackItemVisibilityRule,
  PackSortMode,
  PinnedNoticeBanner,
  PublicUser,
  SectionVisibilityState,
  VisibilityDisplayMode,
  VisibilityRole
} from "../../shared/types";
import { kvPutWithRetry } from "../kv/shared";
import {
  ALL_VISIBILITY_ROLES,
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
  DEFAULT_PACK_CATEGORIES,
  PACK_CATEGORY_SCHEMA_VERSION
} from "../../shared/visibilityDefaults";
import {
  resolveUserVisibilityRole,
  sanitizeRoleList,
  sanitizeRoleMessages,
  sanitizeUserIdList
} from "./helpers";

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

const LEGACY_CATEGORY_NAME_UPGRADES: Record<
  string,
  { oldZh: readonly string[]; newZh: string; oldEn: readonly string[]; newEn: string }
> = {
  "mtr-core": {
    oldZh: ["MTR 核心／擴展"],
    newZh: "MTR 系列",
    oldEn: ["MTR Core & Addons"],
    newEn: "MTR & Addons"
  },
  performance: {
    oldZh: ["畫面優化"],
    newZh: "效能優化",
    oldEn: ["Performance & Visuals"],
    newEn: "Performance"
  },
  "general-pack": {
    oldZh: ["一般材質／音效包"],
    newZh: "一般資源包",
    oldEn: ["General Textures & Audio"],
    newEn: "General Resource Packs"
  }
};

/**
 * Smoothly upgrades legacy v1 KV categories (without schema version 2):
 * - Updates untouched legacy default labels to their v2 labels (preserving any admin custom renames).
 * - Inserts missing `visuals` and `audio` categories in their canonical positions without removing
 *   existing categories or breaking stored `itemCategories` mappings.
 */
export function upgradeLegacyPackCategories(
  categories: PackCategory[],
  schemaVersion?: number
): PackCategory[] {
  if (schemaVersion !== undefined && schemaVersion >= PACK_CATEGORY_SCHEMA_VERSION) {
    return categories;
  }
  const upgraded = categories.map((cat) => {
    const rule = LEGACY_CATEGORY_NAME_UPGRADES[cat.id];
    if (!rule) return { ...cat };
    return {
      ...cat,
      nameZh: rule.oldZh.includes(cat.nameZh) ? rule.newZh : cat.nameZh,
      nameEn: rule.oldEn.includes(cat.nameEn) ? rule.newEn : cat.nameEn
    };
  });

  const existingIds = new Set(upgraded.map((c) => c.id));
  const insertAfterOrBefore = (
    catToInsert: PackCategory,
    afterIds: readonly string[],
    beforeIds: readonly string[]
  ) => {
    if (existingIds.has(catToInsert.id)) return;
    for (const afterId of afterIds) {
      const idx = upgraded.findIndex((c) => c.id === afterId);
      if (idx !== -1) {
        upgraded.splice(idx + 1, 0, { ...catToInsert });
        existingIds.add(catToInsert.id);
        return;
      }
    }
    for (const beforeId of beforeIds) {
      const idx = upgraded.findIndex((c) => c.id === beforeId);
      if (idx !== -1) {
        upgraded.splice(idx, 0, { ...catToInsert });
        existingIds.add(catToInsert.id);
        return;
      }
    }
    upgraded.push({ ...catToInsert });
    existingIds.add(catToInsert.id);
  };

  const visualsDef = DEFAULT_PACK_CATEGORIES.find((c) => c.id === "visuals");
  const audioDef = DEFAULT_PACK_CATEGORIES.find((c) => c.id === "audio");
  if (visualsDef) {
    insertAfterOrBefore(visualsDef, ["performance"], ["utility", "mtr-vehicles", "general-pack"]);
  }
  if (audioDef) {
    insertAfterOrBefore(audioDef, ["visuals", "performance"], ["utility", "mtr-vehicles", "general-pack"]);
  }

  return upgraded.map((c, idx) => ({ ...c, order: idx })).slice(0, 40);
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
    categorySchemaVersion: PACK_CATEGORY_SCHEMA_VERSION,
    itemCategories: {},
    items: {}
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
    const sanitizedCategories = sanitizePackCategories(parsed.categories);
    const categories = upgradeLegacyPackCategories(sanitizedCategories, parsed.categorySchemaVersion);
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
      categorySchemaVersion: PACK_CATEGORY_SCHEMA_VERSION,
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
  await kvPutWithRetry(
    kv,
    PACK_DISPLAY_STORAGE_KEY,
    JSON.stringify({
      ...settings,
      categorySchemaVersion: PACK_CATEGORY_SCHEMA_VERSION
    })
  );
}

export function resolveItemMaskedMessage(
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
