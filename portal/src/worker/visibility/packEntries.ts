import type {
  AdminPackItemVisibilityEntry,
  PackDisplayEntry,
  PackDisplaySettings,
  PackModItem,
  PackResourcePackItem,
  PublicUser
} from "../../shared/types";
import { detectMtr3Locked } from "../../shared/mtr3";
import type { StoredUserRecord } from "../types";
import { sanitizeRoleMessages, stripAdminRoleMessage } from "./helpers";
import {
  DEFAULT_ITEM_NOTICE_EN,
  DEFAULT_ITEM_NOTICE_ZH,
  DEFAULT_MERGED_LOCKED_TEMPLATE_EN,
  DEFAULT_MERGED_LOCKED_TEMPLATE_ZH,
  createDefaultPackItemRule,
  evaluatePackItemVisibility,
  formatMergedLockedText,
  resolveActiveItemHighlight,
  resolveItemMaskedMessage,
  sanitizePackCategories
} from "./packDisplay";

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

  const sortedMods = [...mods].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const sortedRps = [...rps].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  const allSource: Array<{
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
    optional?: boolean;
    categoryId?: string;
  }> = [
    ...sortedMods.map((m) => {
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
    ...sortedRps.map((r) => {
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
