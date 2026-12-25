import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminPackItemVisibilityEntry,
  AdminVisibilityItem,
  Lang,
  PackSortMode,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_VISIBILITY_MESSAGES
} from "../../shared/visibilityDefaults";
import { api } from "../api";
import { CheckIcon, ChevronDownIcon, LockIcon, RefreshIcon, ShieldIcon } from "./Icons";

interface AdminVisibilityPanelProps {
  lang: Lang;
  isOwner: boolean;
  users: PublicUser[];
  isOffline?: boolean;
  isPreviewing?: boolean;
  onlineSyncVersion?: number;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onVisibilityChanged: () => void;
}

const SECTION_META: Record<
  VisibilitySectionKey,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  site_maintenance: {
    zh: "全站維護模式",
    en: "Site-Wide Maintenance",
    descZh: "保留登入／註冊入口，其餘所有受控頁面與 API 同步遮蓋",
    descEn: "Keeps sign-in / registration available while masking all controlled pages & APIs"
  },
  server_connection: {
    zh: "首頁伺服器連線位址卡",
    en: "Server Connection Card",
    descZh: "控制首頁伺服器 IP／備用位址卡片與 /api/server-info 回傳",
    descEn: "Controls the Server Connection card on Home and /api/server-info"
  },
  install_sync: {
    zh: "首頁一鍵同步指令卡",
    en: "One-Line Sync Instructions",
    descZh: "控制首頁 macOS / Windows 一鍵安裝指令區塊",
    descEn: "Controls the macOS / Windows one-line sync command section on Home"
  },
  mods: {
    zh: "模組清單頁",
    en: "Mods Inventory",
    descZh: "控制模組清單分頁與 /api/pack 模組資料回傳",
    descEn: "Controls the Mods inventory tab and /api/pack mods payload"
  },
  resourcepacks: {
    zh: "資源包清單頁",
    en: "Resource Packs Inventory",
    descZh: "控制資源包清單分頁與 /api/pack 資源包資料回傳",
    descEn: "Controls the Resource Packs tab and /api/pack resourcePacks payload"
  },
  suggestions: {
    zh: "建議板頁",
    en: "Suggestions Board",
    descZh: "控制建議板導覽列入口、頁面與 /api/suggestions 讀寫",
    descEn: "Controls the Suggestions navigation tab, page, and /api/suggestions endpoints"
  }
};

const ROLE_LABELS: Record<VisibilityRole, { zh: string; en: string; shortZh: string; shortEn: string }> = {
  admin: { zh: "管理員 (Admin)", en: "Admin", shortZh: "Admin", shortEn: "Admin" },
  approved: { zh: "已批核會員", en: "Approved Member", shortZh: "已批核", shortEn: "Approved" },
  pending: { zh: "待批核會員", en: "Pending Member", shortZh: "待批核", shortEn: "Pending" },
  guest: { zh: "訪客 (未登入)", en: "Guest (Signed Out)", shortZh: "訪客", shortEn: "Guest" }
};

const DEFAULT_ITEM_ZH = "籌備中，敬請期待";
const DEFAULT_ITEM_EN = "In preparation — check back soon.";

function countRoleOverrides(roleMessages: VisibilityRoleMessages | undefined, roles: readonly VisibilityRole[]): number {
  if (!roleMessages) return 0;
  let count = 0;
  for (const role of roles) {
    const ov = roleMessages[role];
    if (ov && (ov.messageZh?.trim() || ov.messageEn?.trim())) {
      count += 1;
    }
  }
  return count;
}

function serializeRuleComparable(
  item: Pick<
    AdminVisibilityItem,
    "enabled" | "displayMode" | "messageZh" | "messageEn" | "allowedRoles" | "allowUserIds" | "denyUserIds" | "roleMessages"
  >,
  roles: readonly VisibilityRole[]
): string {
  const rm: Record<string, { zh: string; en: string }> = {};
  for (const r of roles) {
    const zh = item.roleMessages?.[r]?.messageZh?.trim() || "";
    const en = item.roleMessages?.[r]?.messageEn?.trim() || "";
    if (zh || en) rm[r] = { zh, en };
  }
  return JSON.stringify({
    enabled: item.enabled,
    displayMode: item.displayMode,
    messageZh: item.messageZh.trim(),
    messageEn: item.messageEn.trim(),
    allowedRoles: [...(item.allowedRoles || [])].filter((r) => roles.includes(r)).sort(),
    allowUserIds: [...(item.allowUserIds || [])].sort(),
    denyUserIds: [...(item.denyUserIds || [])].sort(),
    roleMessages: rm
  });
}

export function buildVisibilitySummary(
  item: AdminVisibilityItem,
  lang: Lang,
  visibleRoles: readonly VisibilityRole[]
): string {
  const parts: string[] = [];
  if (item.enabled) {
    parts.push(lang === "zh" ? "已遮蓋" : "Masked");
    parts.push(
      item.displayMode === "hidden"
        ? lang === "zh"
          ? "直接隱藏"
          : "Hidden"
        : lang === "zh"
          ? "提示鎖定"
          : "Notice lock"
    );
    const allowed = (item.allowedRoles || []).filter((r) => visibleRoles.includes(r));
    if (allowed.length > 0) {
      const roleNames = allowed.map((r) => (lang === "zh" ? ROLE_LABELS[r].shortZh : ROLE_LABELS[r].shortEn));
      parts.push(lang === "zh" ? `放行 ${roleNames.join("、")}` : `Allow ${roleNames.join(", ")}`);
    } else {
      parts.push(lang === "zh" ? "無額外身份組放行" : "No role bypass");
    }
  } else {
    parts.push(lang === "zh" ? "未遮蓋" : "Open");
    parts.push(lang === "zh" ? "依預設權限顯示" : "Default access");
  }

  const exceptionCount = (item.allowUserIds?.length || 0) + (item.denyUserIds?.length || 0);
  if (exceptionCount > 0) {
    parts.push(lang === "zh" ? `${exceptionCount} 項成員例外` : `${exceptionCount} member exceptions`);
  }

  const overrideCount = countRoleOverrides(item.roleMessages, visibleRoles);
  if (overrideCount > 0) {
    parts.push(lang === "zh" ? `${overrideCount} 組自訂提示詞` : `${overrideCount} role overrides`);
  }

  return parts.join(" · ");
}

function buildRoleMessagesPatch(
  roleMessages: VisibilityRoleMessages | undefined,
  availableRoles: readonly VisibilityRole[],
  isOwner: boolean,
  isResetPending: boolean
): Partial<Record<VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>> | null {
  if (isResetPending) {
    return isOwner ? null : { approved: null, pending: null, guest: null };
  }
  const cleaned: Partial<
    Record<VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>
  > = {};
  for (const role of availableRoles) {
    const ov = roleMessages?.[role];
    const zh = ov?.messageZh?.trim() || "";
    const en = ov?.messageEn?.trim() || "";
    cleaned[role] = zh || en ? { messageZh: zh || null, messageEn: en || null } : null;
  }
  return cleaned;
}

export function AdminVisibilityPanel({
  lang,
  isOwner,
  users,
  isOffline = false,
  isPreviewing = false,
  onlineSyncVersion = 0,
  onToast,
  onVisibilityChanged
}: AdminVisibilityPanelProps) {
  const writeDisabled = isOffline || isPreviewing;

  const [sections, setSections] = useState<AdminVisibilityItem[]>([]);
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<VisibilitySectionKey | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const [memberPicker, setMemberPicker] = useState<Record<string, string>>({});
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [resetPendingMap, setResetPendingMap] = useState<Record<string, boolean>>({});

  // v1.5.0: Per-item visibility, sorting mode & mergeAdjacentLocked
  const [sortMode, setSortMode] = useState<PackSortMode>("default");
  const [mergeAdjacentLocked, setMergeAdjacentLocked] = useState(true);
  const [mergedTemplateZh, setMergedTemplateZh] = useState("{count} 個籌備中項目");
  const [mergedTemplateEn, setMergedTemplateEn] = useState("{count} items in preparation");
  const [customOrderMods, setCustomOrderMods] = useState<string[]>([]);
  const [customOrderRps, setCustomOrderRps] = useState<string[]>([]);
  const [packItems, setPackItems] = useState<AdminPackItemVisibilityEntry[]>([]);
  const [savingDisplaySettings, setSavingDisplaySettings] = useState(false);
  const [savingItemPath, setSavingItemPath] = useState<string | null>(null);
  const [itemResetPending, setItemResetPending] = useState<Record<string, boolean>>({});
  const [itemMemberPicker, setItemMemberPicker] = useState<Record<string, string>>({});
  const [itemFilterKind, setItemFilterKind] = useState<"mod" | "resourcepack">("mod");

  // v1.5.1: Dedicated drag handle (≡) state & refs for custom item sorting
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [dropTarget, setDropTarget] = useState<{ path: string; position: "before" | "after" } | null>(null);
  const [sortAnnouncement, setSortAnnouncement] = useState("");
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartYRef = useRef(0);
  const dragPathRef = useRef<string | null>(null);
  const dropTargetRef = useRef<{ path: string; position: "before" | "after" } | null>(null);
  const itemRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const availableRoles: readonly VisibilityRole[] = isOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;

  const snapshotAll = useCallback(
    (list: AdminVisibilityItem[]) => {
      const snaps: Record<string, string> = {};
      for (const s of list) {
        if (!s.readOnly) {
          snaps[s.section] = serializeRuleComparable(s, availableRoles);
        }
      }
      return snaps;
    },
    [availableRoles]
  );

  const loadVisibility = useCallback(async () => {
    setLoading(true);
    try {
      const [visRes, pdRes] = await Promise.all([
        api.adminListVisibility(),
        api.adminGetPackDisplay().catch(() => null)
      ]);
      const list = visRes.sections || [];
      setSections(list);
      setSavedSnapshots(snapshotAll(list));
      setResetPendingMap({});
      if (pdRes) {
        setSortMode(pdRes.sortMode);
        setMergeAdjacentLocked(pdRes.mergeAdjacentLocked);
        setMergedTemplateZh(pdRes.mergedLockedTemplateZh || "{count} 個籌備中項目");
        setMergedTemplateEn(pdRes.mergedLockedTemplateEn || "{count} items in preparation");
        setCustomOrderMods(pdRes.customOrderMods || []);
        setCustomOrderRps(pdRes.customOrderRps || []);
        setPackItems(pdRes.items || []);
        setItemResetPending({});
      }
    } catch (err) {
      if (typeof navigator === "undefined" || navigator.onLine) {
        onToast(err instanceof Error ? err.message : "Failed to load visibility settings", "err");
      }
    } finally {
      setLoading(false);
    }
  }, [onToast, snapshotAll]);

  useEffect(() => {
    void loadVisibility();
  }, [loadVisibility, onlineSyncVersion]);

  const assignableUsers = useMemo(() => {
    return users.filter((u) => (isOwner ? u.role !== "owner" : u.role === "member"));
  }, [users, isOwner]);

  const userNameById = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const editableSections = useMemo(() => sections.filter((s) => !s.readOnly), [sections]);
  const dirtySections = useMemo(
    () =>
      editableSections.filter(
        (s) => serializeRuleComparable(s, availableRoles) !== (savedSnapshots[s.section] || "")
      ),
    [editableSections, savedSnapshots, availableRoles]
  );
  const dirtyKeySet = useMemo(() => new Set(dirtySections.map((s) => s.section)), [dirtySections]);

  const allExpanded =
    editableSections.length > 0 && editableSections.every((s) => Boolean(expandedMap[s.section]));

  const toggleAllExpanded = () => {
    const nextState = !allExpanded;
    const nextMap: Record<string, boolean> = {};
    for (const s of editableSections) {
      nextMap[s.section] = nextState;
    }
    setExpandedMap(nextMap);
  };

  const patchLocal = (section: VisibilitySectionKey, updater: (cur: AdminVisibilityItem) => AdminVisibilityItem) => {
    setSections((prev) => prev.map((s) => (s.section === section ? updater(s) : s)));
  };

  const toggleRole = (section: VisibilitySectionKey, role: VisibilityRole) => {
    patchLocal(section, (cur) => {
      const list = new Set(cur.allowedRoles || []);
      if (list.has(role)) list.delete(role);
      else list.add(role);
      return { ...cur, allowedRoles: Array.from(list) };
    });
  };

  const addUserException = (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => {
    if (!userId) return;
    const otherKey = listKey === "allowUserIds" ? "denyUserIds" : "allowUserIds";
    patchLocal(section, (cur) => {
      const target = new Set(cur[listKey] || []);
      const other = new Set(cur[otherKey] || []);
      target.add(userId);
      other.delete(userId);
      return {
        ...cur,
        [listKey]: Array.from(target),
        [otherKey]: Array.from(other)
      };
    });
    setMemberPicker((prev) => ({ ...prev, [section]: "" }));
  };

  const removeUserException = (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => {
    patchLocal(section, (cur) => ({
      ...cur,
      [listKey]: (cur[listKey] || []).filter((id) => id !== userId)
    }));
  };

  const updateRoleMessageField = (
    section: VisibilitySectionKey,
    role: VisibilityRole,
    field: "messageZh" | "messageEn",
    value: string
  ) => {
    setResetPendingMap((prev) => ({ ...prev, [section]: false }));
    patchLocal(section, (cur) => {
      const nextRoleMessages: VisibilityRoleMessages = { ...(cur.roleMessages || {}) };
      const existing = { ...(nextRoleMessages[role] || {}) };
      existing[field] = value;
      if (!existing.messageZh?.trim() && !existing.messageEn?.trim()) {
        delete nextRoleMessages[role];
      } else {
        nextRoleMessages[role] = existing;
      }
      return {
        ...cur,
        roleMessages: Object.keys(nextRoleMessages).length > 0 ? nextRoleMessages : undefined
      };
    });
  };

  const handleResetMessages = (section: VisibilitySectionKey) => {
    const def = DEFAULT_VISIBILITY_MESSAGES[section];
    patchLocal(section, (cur) => ({
      ...cur,
      messageZh: def.zh,
      messageEn: def.en,
      roleMessages: undefined
    }));
    setResetPendingMap((prev) => ({ ...prev, [section]: true }));
    onToast(
      lang === "zh"
        ? "已重設為預設中英文提示詞並清除覆寫（請按儲存套用）"
        : "Reset to default bilingual messages and cleared overrides (click Save to apply)",
      "ok"
    );
  };

  const handleSaveSection = async (item: AdminVisibilityItem) => {
    if (item.readOnly) return;
    if (isPreviewing) {
      onToast(
        lang === "zh" ? "預覽視角模式中已停用儲存" : "Writes are disabled in View As preview mode",
        "err"
      );
      return;
    }
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      onToast(
        lang === "zh"
          ? "目前離線，權限與遮蓋設定寫入已暫停（不會離線排隊）"
          : "Currently offline — visibility changes are paused and will not be queued",
        "err"
      );
      return;
    }

    setSavingKey(item.section);
    try {
      const res = await api.adminUpdateVisibility(item.section, {
        enabled: item.enabled,
        displayMode: item.displayMode,
        messageZh: item.messageZh,
        messageEn: item.messageEn,
        roleMessages: buildRoleMessagesPatch(
          item.roleMessages,
          availableRoles,
          isOwner,
          Boolean(resetPendingMap[item.section])
        ),
        allowedRoles: item.allowedRoles || [],
        allowUserIds: item.allowUserIds || [],
        denyUserIds: item.denyUserIds || []
      });
      const nextList = res.sections || [];
      setSections(nextList);
      setSavedSnapshots(snapshotAll(nextList));
      setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? `已儲存「${SECTION_META[item.section].zh}」可見度設定`
          : `Saved visibility settings for ${SECTION_META[item.section].en}`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save visibility rule", "err");
    } finally {
      setSavingKey(null);
    }
  };

  const handleBatchSaveAll = async () => {
    if (dirtySections.length === 0) return;
    if (isPreviewing) {
      onToast(
        lang === "zh" ? "預覽視角模式中已停用儲存" : "Writes are disabled in View As preview mode",
        "err"
      );
      return;
    }
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      onToast(
        lang === "zh"
          ? "目前離線，權限與遮蓋設定寫入已暫停（不會離線排隊）"
          : "Currently offline — visibility changes are paused and will not be queued",
        "err"
      );
      return;
    }

    setBatchSaving(true);
    try {
      const payload = dirtySections.map((item) => ({
        section: item.section,
        enabled: item.enabled,
        displayMode: item.displayMode,
        messageZh: item.messageZh,
        messageEn: item.messageEn,
        roleMessages: buildRoleMessagesPatch(
          item.roleMessages,
          availableRoles,
          isOwner,
          Boolean(resetPendingMap[item.section])
        ),
        allowedRoles: item.allowedRoles || [],
        allowUserIds: item.allowUserIds || [],
        denyUserIds: item.denyUserIds || []
      }));
      const res = await api.adminBatchUpdateVisibility(payload);
      const nextList = res.sections || [];
      setSections(nextList);
      setSavedSnapshots(snapshotAll(nextList));
      setResetPendingMap({});
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? `已一次儲存 ${res.updatedSections.length} 個已修改版塊！`
          : `Saved ${res.updatedSections.length} modified section(s)!`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Batch save failed", "err");
    } finally {
      setBatchSaving(false);
    }
  };

  // ─── Per-item display helpers ───────────────────────────────────────────────

  const filteredPackItems = useMemo(() => {
    const base = packItems.filter((i) => i.kind === itemFilterKind);
    if (sortMode !== "custom") return base;
    const orderList = itemFilterKind === "mod" ? customOrderMods : customOrderRps;
    const rank = new Map<string, number>();
    orderList.forEach((p, idx) => rank.set(p, idx));
    return [...base].sort((a, b) => {
      const ra = rank.has(a.path) ? rank.get(a.path)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.path) ? rank.get(b.path)! : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
  }, [packItems, itemFilterKind, sortMode, customOrderMods, customOrderRps]);

  const announceOrderPosition = useCallback(
    (itemPath: string, nextPaths: string[]) => {
      const pos = nextPaths.indexOf(itemPath);
      if (pos === -1) return;
      const item = filteredPackItems.find((i) => i.path === itemPath);
      const label = item?.name || itemPath;
      setSortAnnouncement(
        lang === "zh"
          ? `已將「${label}」移至第 ${pos + 1} 項（共 ${nextPaths.length} 項）`
          : `Moved "${label}" to position ${pos + 1} of ${nextPaths.length}`
      );
    },
    [filteredPackItems, lang]
  );

  const moveItemOrder = useCallback(
    (path: string, action: "up" | "down" | "top") => {
      const currentPaths = filteredPackItems.map((i) => i.path);
      const idx = currentPaths.indexOf(path);
      if (idx === -1) return;
      const next = [...currentPaths];
      const [moved] = next.splice(idx, 1);
      if (action === "top") next.unshift(moved);
      else if (action === "up") next.splice(Math.max(0, idx - 1), 0, moved);
      else next.splice(Math.min(next.length, idx + 1), 0, moved);

      if (itemFilterKind === "mod") setCustomOrderMods(next);
      else setCustomOrderRps(next);
      announceOrderPosition(path, next);
    },
    [filteredPackItems, itemFilterKind, announceOrderPosition]
  );

  const cancelItemDrag = useCallback(() => {
    activePointerIdRef.current = null;
    dragPathRef.current = null;
    dropTargetRef.current = null;
    setDragPath(null);
    setDragOffsetY(0);
    setDropTarget(null);
    document.documentElement.classList.remove("vis-dragging");
  }, []);

  const commitItemDrag = useCallback(
    (sourcePath: string, target: { path: string; position: "before" | "after" } | null) => {
      if (!target || target.path === sourcePath) return;
      const currentPaths = filteredPackItems.map((i) => i.path);
      const fromIdx = currentPaths.indexOf(sourcePath);
      const toIdx = currentPaths.indexOf(target.path);
      if (fromIdx === -1 || toIdx === -1) return;
      const next = [...currentPaths];
      const [moved] = next.splice(fromIdx, 1);
      let insertIdx = next.indexOf(target.path);
      if (insertIdx === -1) return;
      if (target.position === "after") insertIdx += 1;
      next.splice(insertIdx, 0, moved);

      if (next.every((p, idx) => p === currentPaths[idx])) return;
      if (itemFilterKind === "mod") setCustomOrderMods(next);
      else setCustomOrderRps(next);
      announceOrderPosition(sourcePath, next);
    },
    [filteredPackItems, itemFilterKind, announceOrderPosition]
  );

  useEffect(() => {
    if (!dragPath) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelItemDrag();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [dragPath, cancelItemDrag]);

  useEffect(() => {
    return () => {
      document.documentElement.classList.remove("vis-dragging");
    };
  }, []);

  const computeDropTarget = useCallback(
    (clientY: number, sourcePath: string): { path: string; position: "before" | "after" } | null => {
      const siblings = filteredPackItems.filter((item) => !item.readOnly && item.path !== sourcePath);
      if (siblings.length === 0) return null;

      let chosen: { path: string; position: "before" | "after" } | null = null;
      for (const item of siblings) {
        const rowEl = itemRowRefs.current.get(item.path);
        if (!rowEl) continue;
        const rect = rowEl.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        if (clientY < midpoint) {
          chosen = { path: item.path, position: "before" };
          break;
        }
        chosen = { path: item.path, position: "after" };
      }
      return chosen;
    },
    [filteredPackItems]
  );

  const handleDragHandlePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    itemPath: string
  ) => {
    if (writeDisabled || sortMode !== "custom") return;
    if (event.button !== 0 || activePointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    activePointerIdRef.current = event.pointerId;
    dragStartYRef.current = event.clientY;
    dragPathRef.current = itemPath;
    dropTargetRef.current = null;
    setDragPath(itemPath);
    setDragOffsetY(0);
    setDropTarget(null);
    document.documentElement.classList.add("vis-dragging");
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Fallback safely if browser denies pointer capture
    }
  };

  const handleDragHandlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    const sourcePath = dragPathRef.current;
    if (!sourcePath) return;
    event.preventDefault();
    setDragOffsetY(event.clientY - dragStartYRef.current);
    const nextTarget = computeDropTarget(event.clientY, sourcePath);
    dropTargetRef.current = nextTarget;
    setDropTarget(nextTarget);
  };

  const handleDragHandlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    const sourcePath = dragPathRef.current;
    const target = dropTargetRef.current;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release failures
    }
    cancelItemDrag();
    if (sourcePath) {
      commitItemDrag(sourcePath, target);
    }
  };

  const handleDragHandlePointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelItemDrag();
  };

  const handleDragHandleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    itemPath: string
  ) => {
    if (writeDisabled || sortMode !== "custom") return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveItemOrder(itemPath, "up");
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveItemOrder(itemPath, "down");
    } else if (event.key === "Home") {
      event.preventDefault();
      moveItemOrder(itemPath, "top");
    }
  };

  const handleSaveDisplaySettings = async () => {
    if (writeDisabled) return;
    setSavingDisplaySettings(true);
    try {
      await api.adminUpdatePackDisplaySettings({
        sortMode,
        mergeAdjacentLocked,
        mergedLockedTemplateZh: mergedTemplateZh.trim() || "{count} 個籌備中項目",
        mergedLockedTemplateEn: mergedTemplateEn.trim() || "{count} items in preparation",
        customOrderMods,
        customOrderRps
      });
      onVisibilityChanged();
      onToast(
        lang === "zh" ? "已儲存清單排列模式與鎖定合併設定" : "Saved list sorting & locked merging settings",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save display settings", "err");
    } finally {
      setSavingDisplaySettings(false);
    }
  };

  const patchPackItemLocal = (
    itemPath: string,
    updater: (cur: AdminPackItemVisibilityEntry) => AdminPackItemVisibilityEntry
  ) => {
    setPackItems((prev) => prev.map((it) => (it.path === itemPath ? updater(it) : it)));
  };

  const handleSavePackItem = async (entry: AdminPackItemVisibilityEntry) => {
    if (entry.readOnly || writeDisabled) return;
    setSavingItemPath(entry.path);
    try {
      const res = await api.adminUpdatePackItemVisibility({
        path: entry.path,
        enabled: entry.enabled,
        displayMode: entry.displayMode,
        messageZh: entry.messageZh,
        messageEn: entry.messageEn,
        roleMessages: buildRoleMessagesPatch(
          entry.roleMessages,
          availableRoles,
          isOwner,
          Boolean(itemResetPending[entry.path])
        ),
        allowedRoles: entry.allowedRoles || [],
        allowUserIds: entry.allowUserIds || [],
        denyUserIds: entry.denyUserIds || []
      });
      setPackItems(res.items || []);
      setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? `已儲存項目「${entry.name}」的可見度設定`
          : `Saved visibility for "${entry.name}"`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save item visibility", "err");
    } finally {
      setSavingItemPath(null);
    }
  };

  const batchButton = (
    <button
      type="button"
      className="btn btn-sm btn-primary btn-nowrap"
      disabled={dirtySections.length === 0 || batchSaving || writeDisabled}
      onClick={() => void handleBatchSaveAll()}
    >
      <CheckIcon size={13} />
      <span>
        {batchSaving
          ? lang === "zh"
            ? "批次儲存中..."
            : "Saving all..."
          : lang === "zh"
            ? `一次儲存全部已修改版塊 (${dirtySections.length})`
            : `Save All Modified (${dirtySections.length})`}
      </span>
    </button>
  );

  return (
    <div className="stack-lg">
      {/* 1. Section-level Visibility Panel */}
      <section className="card stack-md" aria-labelledby="vis-panel-heading">
        <div className="section-toolbar">
          <h2 id="vis-panel-heading" className="section-title icon-heading">
            <ShieldIcon size={17} />
            <span>{lang === "zh" ? "頁面與區塊可見度設定" : "Page & Section Visibility"}</span>
          </h2>
          <div className="row-gap wrap-row">
            {batchButton}
            {editableSections.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                aria-expanded={allExpanded}
                onClick={toggleAllExpanded}
              >
                <span>
                  {allExpanded
                    ? lang === "zh"
                      ? "全部收合"
                      : "Collapse All"
                    : lang === "zh"
                      ? "全部展開"
                      : "Expand All"}
                </span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-nowrap"
              disabled={loading || isOffline}
              onClick={() => void loadVisibility()}
            >
              <RefreshIcon size={13} />
              <span>{lang === "zh" ? "重新整理" : "Refresh"}</span>
            </button>
          </div>
        </div>

        <p className="muted-sm" style={{ margin: 0 }}>
          {isOwner
            ? lang === "zh"
              ? "修改後會於標題列標記「未儲存」，可按「一次儲存全部已修改版塊」即時生效（與右側整合包待發佈清單完全獨立）。"
              : "Modified sections show an Unsaved badge. Save all at once — visibility rules take effect immediately and are independent from the modpack publish queue."
            : lang === "zh"
              ? "可為已批核會員、待批核會員與訪客設定逐頁遮蓋與普通成員例外；修改後可按「一次儲存全部已修改版塊」。"
              : "Configure per-section visibility for approved members, pending accounts, guests, and regular member exceptions."}
        </p>

        {loading && sections.length === 0 ? (
          <p className="muted-note">{lang === "zh" ? "載入中..." : "Loading..."}</p>
        ) : sections.length === 0 ? (
          <p className="muted-note">
            {lang === "zh" ? "目前沒有可管理的頁面可見度項目。" : "No visibility sections available."}
          </p>
        ) : (
          <div className="vis-admin-list">
            {sections.map((item) => {
              const meta = SECTION_META[item.section];
              if (item.readOnly) {
                return (
                  <article key={item.section} className="vis-admin-card vis-admin-card-locked">
                    <div className="vis-locked-row">
                      <div className="min-w-0">
                        <div className="row-gap wrap-row">
                          <LockIcon size={15} />
                          <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
                          <span className="badge badge-warn-subtle">
                            {lang === "zh" ? "唯讀已鎖定" : "Locked (Read-Only)"}
                          </span>
                        </div>
                        <p className="muted-sm" style={{ margin: "0.25rem 0 0" }}>
                          {lang === "zh" ? item.messageZh : item.messageEn}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              }

              const allowIds = item.allowUserIds || [];
              const denyIds = item.denyUserIds || [];
              const pickedUserId = memberPicker[item.section] || "";
              const isOpen = Boolean(expandedMap[item.section]);
              const isDirty = dirtyKeySet.has(item.section);
              const summaryLine = buildVisibilitySummary(item, lang, availableRoles);
              const overrideCount = countRoleOverrides(item.roleMessages, availableRoles);
              const defMsg = DEFAULT_VISIBILITY_MESSAGES[item.section];

              return (
                <details
                  key={item.section}
                  className={`vis-admin-card vis-accordion-card ${item.enabled ? "vis-admin-card-active" : ""} ${isDirty ? "vis-admin-card-dirty" : ""}`}
                  open={isOpen}
                  onToggle={(e) => {
                    const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                    setExpandedMap((prev) =>
                      prev[item.section] === nextOpen ? prev : { ...prev, [item.section]: nextOpen }
                    );
                  }}
                >
                  <summary className="vis-accordion-summary">
                    <ChevronDownIcon size={16} className="vis-accordion-chevron" />
                    <div className="vis-accordion-summary-main min-w-0">
                      <div className="row-gap wrap-row">
                        <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
                        <span className={`badge ${item.enabled ? "badge-danger" : "badge-neutral"}`}>
                          {item.enabled ? (lang === "zh" ? "已開啟" : "Enabled") : lang === "zh" ? "已關閉" : "Off"}
                        </span>
                        {isDirty && (
                          <span className="badge badge-warn-subtle">
                            {lang === "zh" ? "未儲存" : "Unsaved"}
                          </span>
                        )}
                      </div>
                      <p className="vis-summary-line muted-sm">{summaryLine}</p>
                    </div>
                  </summary>

                  <div className="vis-admin-body stack-sm">
                    <p className="muted-xs" style={{ margin: 0 }}>
                      {lang === "zh" ? meta.descZh : meta.descEn}
                    </p>

                    <details className="vis-sub-accordion" open>
                      <summary className="vis-sub-summary">
                        <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                        <span>{lang === "zh" ? "基本設定" : "Basic Settings"}</span>
                      </summary>

                      <div className="vis-sub-body stack-sm">
                        <div className="vis-enable-row">
                          <label className="vis-switch-label">
                            <span className="muted-sm">{lang === "zh" ? "開啟遮蓋" : "Enable Mask"}</span>
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={item.enabled}
                              onChange={(e) =>
                                patchLocal(item.section, (cur) => ({ ...cur, enabled: e.target.checked }))
                              }
                              {...({ switch: "" } as Record<string, string>)}
                            />
                          </label>
                        </div>

                        <div className="field-grid-2">
                          <div className="field">
                            <label htmlFor={`vis-mode-${item.section}`}>
                              {lang === "zh" ? "無權限時顯示模式" : "Masked Display Mode"}
                            </label>
                            <select
                              id={`vis-mode-${item.section}`}
                              className="input input-sm"
                              value={item.displayMode}
                              onChange={(e) =>
                                patchLocal(item.section, (cur) => ({
                                  ...cur,
                                  displayMode: e.target.value as VisibilityDisplayMode
                                }))
                              }
                            >
                              <option value="notice">
                                {lang === "zh"
                                  ? "提示鎖定（模糊骨架＋磨砂玻璃卡）"
                                  : "Notice Lock (Blurred Skeleton + Glass Card)"}
                              </option>
                              <option value="hidden">
                                {lang === "zh"
                                  ? "直接隱藏（完全移除入口）"
                                  : "Hidden (Remove Nav / Cards Completely)"}
                              </option>
                            </select>
                          </div>

                          <div className="field">
                            <span>{lang === "zh" ? "放行身份組" : "Allowed Roles"}</span>
                            <div className="vis-role-chips">
                              {availableRoles.map((role) => {
                                const checked = (item.allowedRoles || []).includes(role);
                                return (
                                  <label key={role} className="toggle-pill toggle-pill-xs">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleRole(item.section, role)}
                                    />
                                    <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        <div className="field vis-exception-field">
                          <label htmlFor={`vis-exc-${item.section}`}>
                            {lang === "zh" ? "成員例外" : "Member Exceptions"}
                          </label>
                          <div className="vis-exception-bar">
                            <select
                              id={`vis-exc-${item.section}`}
                              className="input input-sm vis-exception-select"
                              value={pickedUserId}
                              onChange={(e) =>
                                setMemberPicker((prev) => ({ ...prev, [item.section]: e.target.value }))
                              }
                            >
                              <option value="">{lang === "zh" ? "選擇成員…" : "Select member…"}</option>
                              {assignableUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.displayName} ({u.role === "admin" ? "Admin" : u.status})
                                </option>
                              ))}
                            </select>
                            <div className="vis-exception-actions">
                              <button
                                type="button"
                                className="btn btn-xs btn-vis-allow btn-nowrap"
                                disabled={!pickedUserId}
                                onClick={() => addUserException(item.section, "allowUserIds", pickedUserId)}
                              >
                                {lang === "zh" ? "放行" : "Allow"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-danger btn-nowrap"
                                disabled={!pickedUserId}
                                onClick={() => addUserException(item.section, "denyUserIds", pickedUserId)}
                              >
                                {lang === "zh" ? "封鎖" : "Deny"}
                              </button>
                            </div>
                          </div>
                          {(allowIds.length > 0 || denyIds.length > 0) && (
                            <div className="vis-user-tags">
                              {allowIds.map((uid) => {
                                const found = userNameById.get(uid);
                                const label = found ? found.displayName : uid.slice(0, 8);
                                return (
                                  <span key={`allow-${uid}`} className="vis-user-tag vis-user-tag-allow">
                                    <span>{label}</span>
                                    <button
                                      type="button"
                                      className="vis-user-tag-x"
                                      aria-label={
                                        lang === "zh" ? `移除 ${label}（放行）` : `Remove ${label} (Allow)`
                                      }
                                      onClick={() => removeUserException(item.section, "allowUserIds", uid)}
                                    >
                                      ×
                                    </button>
                                  </span>
                                );
                              })}
                              {denyIds.map((uid) => {
                                const found = userNameById.get(uid);
                                const label = found ? found.displayName : uid.slice(0, 8);
                                return (
                                  <span key={`deny-${uid}`} className="vis-user-tag vis-user-tag-deny">
                                    <span>{label}</span>
                                    <button
                                      type="button"
                                      className="vis-user-tag-x"
                                      aria-label={
                                        lang === "zh" ? `移除 ${label}（封鎖）` : `Remove ${label} (Deny)`
                                      }
                                      onClick={() => removeUserException(item.section, "denyUserIds", uid)}
                                    >
                                      ×
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {item.displayMode === "notice" && (
                          <>
                            <div className="field-grid-2">
                              <div className="field">
                                <label htmlFor={`vis-zh-${item.section}`}>
                                  {lang === "zh" ? "預設中文鎖定提示字" : "Default Chinese Notice"}
                                </label>
                                <input
                                  id={`vis-zh-${item.section}`}
                                  type="text"
                                  className="input input-sm"
                                  maxLength={240}
                                  value={item.messageZh}
                                  onChange={(e) => {
                                    setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                                    patchLocal(item.section, (cur) => ({ ...cur, messageZh: e.target.value }));
                                  }}
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`vis-en-${item.section}`}>
                                  {lang === "zh" ? "預設英文鎖定提示字" : "Default English Notice"}
                                </label>
                                <input
                                  id={`vis-en-${item.section}`}
                                  type="text"
                                  className="input input-sm"
                                  maxLength={240}
                                  value={item.messageEn}
                                  onChange={(e) => {
                                    setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                                    patchLocal(item.section, (cur) => ({ ...cur, messageEn: e.target.value }));
                                  }}
                                />
                              </div>
                            </div>

                            <details className="vis-sub-accordion vis-role-msg-accordion">
                              <summary className="vis-sub-summary">
                                <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                                <span>
                                  {lang === "zh"
                                    ? "進階：按身份組覆寫提示詞"
                                    : "Advanced: Per-Role Notice Overrides"}
                                </span>
                                {overrideCount > 0 && (
                                  <span className="badge badge-neutral">
                                    {lang === "zh" ? `${overrideCount} 組已自訂` : `${overrideCount} custom`}
                                  </span>
                                )}
                              </summary>

                              <div className="vis-sub-body stack-sm">
                                <div className="vis-override-head">
                                  <span className="muted-xs">
                                    {lang === "zh"
                                      ? "留空即自動繼承上方預設提示字；系統絕不向其他身份組洩漏設定。"
                                      : "Leave blank to inherit the default notice above. Other roles never receive these overrides."}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost btn-nowrap"
                                    onClick={() => handleResetMessages(item.section)}
                                  >
                                    <RefreshIcon size={12} />
                                    <span>
                                      {lang === "zh"
                                        ? "一鍵重設為預設提示詞（Reset）"
                                        : "Reset to Default Notices"}
                                    </span>
                                  </button>
                                </div>

                                <div className="vis-role-msg-list">
                                  {availableRoles.map((role) => {
                                    const ov = item.roleMessages?.[role];
                                    return (
                                      <div key={role} className="vis-role-msg-row">
                                        <strong className="vis-role-msg-label">
                                          {lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}
                                        </strong>
                                        <div className="field-grid-2">
                                          <div className="field">
                                            <label
                                              htmlFor={`vis-role-zh-${item.section}-${role}`}
                                              className="muted-xs"
                                            >
                                              {lang === "zh" ? "中文覆寫（選填）" : "Chinese override (optional)"}
                                            </label>
                                            <input
                                              id={`vis-role-zh-${item.section}-${role}`}
                                              type="text"
                                              className="input input-sm"
                                              maxLength={240}
                                              value={ov?.messageZh ?? ""}
                                              placeholder={
                                                lang === "zh"
                                                  ? `留空繼承預設：${item.messageZh || defMsg.zh}`
                                                  : `Inherits: ${item.messageZh || defMsg.zh}`
                                              }
                                              onChange={(e) =>
                                                updateRoleMessageField(
                                                  item.section,
                                                  role,
                                                  "messageZh",
                                                  e.target.value
                                                )
                                              }
                                            />
                                          </div>
                                          <div className="field">
                                            <label
                                              htmlFor={`vis-role-en-${item.section}-${role}`}
                                              className="muted-xs"
                                            >
                                              {lang === "zh" ? "英文覆寫（選填）" : "English override (optional)"}
                                            </label>
                                            <input
                                              id={`vis-role-en-${item.section}-${role}`}
                                              type="text"
                                              className="input input-sm"
                                              maxLength={240}
                                              value={ov?.messageEn ?? ""}
                                              placeholder={
                                                lang === "zh"
                                                  ? `留空繼承預設：${item.messageEn || defMsg.en}`
                                                  : `Inherits: ${item.messageEn || defMsg.en}`
                                              }
                                              onChange={(e) =>
                                                updateRoleMessageField(
                                                  item.section,
                                                  role,
                                                  "messageEn",
                                                  e.target.value
                                                )
                                              }
                                            />
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </details>
                          </>
                        )}
                      </div>
                    </details>

                    <div className="vis-admin-footer">
                      <span className="muted-xs">
                        {item.updatedAt
                          ? `${lang === "zh" ? "最後儲存：" : "Last saved: "}${new Date(item.updatedAt).toLocaleString()}${
                              item.updatedBy ? ` · ${item.updatedBy}` : ""
                            }`
                          : lang === "zh"
                            ? "預設設定"
                            : "Default settings"}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary btn-nowrap"
                        disabled={savingKey === item.section || writeDisabled}
                        onClick={() => void handleSaveSection(item)}
                      >
                        <CheckIcon size={13} />
                        <span>
                          {savingKey === item.section
                            ? lang === "zh"
                              ? "儲存中..."
                              : "Saving..."
                            : isOffline
                              ? lang === "zh"
                                ? "離線中（已暫停）"
                                : "Offline (Paused)"
                              : isPreviewing
                                ? lang === "zh"
                                  ? "預覽中（已停用）"
                                  : "Preview (Paused)"
                                : lang === "zh"
                                  ? "儲存此版塊設定"
                                  : "Save Section"}
                        </span>
                      </button>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        )}

        {editableSections.length > 0 && (
          <div className="vis-batch-footer">
            <span className="muted-sm">
              {dirtySections.length > 0
                ? lang === "zh"
                  ? `尚有 ${dirtySections.length} 個版塊未儲存`
                  : `${dirtySections.length} section(s) have unsaved changes`
                : lang === "zh"
                  ? "所有版塊設定均已同步"
                  : "All sections are saved"}
            </span>
            {batchButton}
          </div>
        )}
      </section>

      {/* 2. Per-Item Visibility, Sorting Mode & Adjacent Locked Merging */}
      <section className="card stack-md" aria-labelledby="vis-items-heading">
        <div className="section-toolbar">
          <h2 id="vis-items-heading" className="section-title icon-heading">
            <LockIcon size={16} />
            <span>
              {lang === "zh" ? "個別項目遮蓋、排序與相鄰鎖定合併" : "Item Visibility, Sorting & Locked Merging"}
            </span>
          </h2>
          <button
            type="button"
            className="btn btn-sm btn-primary btn-nowrap"
            disabled={savingDisplaySettings || writeDisabled}
            onClick={() => void handleSaveDisplaySettings()}
          >
            <CheckIcon size={13} />
            <span>
              {savingDisplaySettings
                ? lang === "zh"
                  ? "儲存中..."
                  : "Saving..."
                : lang === "zh"
                  ? "儲存排序與合併設定"
                  : "Save Display Settings"}
            </span>
          </button>
        </div>

        <div className="field-grid-2">
          <div className="field">
            <label htmlFor="pack-sort-mode">{lang === "zh" ? "前台清單排列模式" : "Public List Sort Mode"}</label>
            <select
              id="pack-sort-mode"
              className="input input-sm"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as PackSortMode)}
            >
              <option value="default">
                {lang === "zh" ? "預設（必定優先 → 可選 → 鎖定）" : "Default (Required → Optional → Locked)"}
              </option>
              <option value="name_asc">{lang === "zh" ? "名稱 A–Z（鎖定置尾防洩漏）" : "Name A–Z (Locked at end)"}</option>
              <option value="custom">
                {lang === "zh" ? "自訂排序（上移／下移／置頂）" : "Custom Order (Up / Down / Top)"}
              </option>
            </select>
          </div>

          <div className="field" style={{ justifyContent: "flex-end" }}>
            <label className="vis-switch-label" style={{ width: "fit-content" }}>
              <span className="muted-sm">
                {lang === "zh" ? "合併相鄰鎖定項目" : "Merge Adjacent Locked Cards"}
              </span>
              <input
                type="checkbox"
                className="switch-input"
                checked={mergeAdjacentLocked}
                onChange={(e) => setMergeAdjacentLocked(e.target.checked)}
                {...({ switch: "" } as Record<string, string>)}
              />
            </label>
          </div>
        </div>

        {mergeAdjacentLocked && (
          <div className="optional-box stack-sm">
            <div className="vis-override-head">
              <span className="muted-xs">
                {lang === "zh"
                  ? "合併鎖定卡自訂雙語模板（含 {count} 時自動代入數量；不含則純顯示自訂文字）"
                  : "Custom bilingual label for merged locked cards ({count} inserts the count; omit it for plain text)"}
              </span>
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                onClick={() => {
                  setMergedTemplateZh("{count} 個籌備中項目");
                  setMergedTemplateEn("{count} items in preparation");
                }}
              >
                <RefreshIcon size={12} />
                <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
              </button>
            </div>
            <div className="field-grid-2">
              <div className="field">
                <label htmlFor="merged-tpl-zh" className="muted-xs">
                  {lang === "zh" ? "中文模板" : "Chinese Template"}
                </label>
                <input
                  id="merged-tpl-zh"
                  type="text"
                  className="input input-sm"
                  maxLength={120}
                  value={mergedTemplateZh}
                  onChange={(e) => setMergedTemplateZh(e.target.value)}
                  placeholder="{count} 個籌備中項目"
                />
              </div>
              <div className="field">
                <label htmlFor="merged-tpl-en" className="muted-xs">
                  {lang === "zh" ? "英文模板" : "English Template"}
                </label>
                <input
                  id="merged-tpl-en"
                  type="text"
                  className="input input-sm"
                  maxLength={120}
                  value={mergedTemplateEn}
                  onChange={(e) => setMergedTemplateEn(e.target.value)}
                  placeholder="{count} items in preparation"
                />
              </div>
            </div>
          </div>
        )}

        <div className="seg-control seg-sm" role="tablist" aria-label={lang === "zh" ? "項目類型" : "Item kind"}>
          <button
            type="button"
            role="tab"
            aria-selected={itemFilterKind === "mod"}
            className={`seg-btn ${itemFilterKind === "mod" ? "active" : ""}`}
            onClick={() => setItemFilterKind("mod")}
          >
            {lang === "zh" ? "模組" : "Mods"} ({packItems.filter((i) => i.kind === "mod").length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={itemFilterKind === "resourcepack"}
            className={`seg-btn ${itemFilterKind === "resourcepack" ? "active" : ""}`}
            onClick={() => setItemFilterKind("resourcepack")}
          >
            {lang === "zh" ? "資源包" : "Resource Packs"} (
            {packItems.filter((i) => i.kind === "resourcepack").length})
          </button>
        </div>

        {filteredPackItems.length === 0 ? (
          <p className="muted-note">
            {lang === "zh" ? "目前沒有可設定的項目。" : "No items available to configure."}
          </p>
        ) : (
          <div className="vis-admin-list">
            <div className="sr-only" role="status" aria-live="polite">
              {sortAnnouncement}
            </div>
            {filteredPackItems.map((entry, idx) => {
              const picked = itemMemberPicker[entry.path] || "";
              const allowIds = entry.allowUserIds || [];
              const denyIds = entry.denyUserIds || [];
              if (entry.readOnly) {
                return (
                  <article key={entry.path} className="vis-admin-card vis-admin-card-locked">
                    <div className="row-gap wrap-row">
                      <LockIcon size={14} />
                      <strong>{entry.name}</strong>
                      <span className="badge badge-warn-subtle">
                        {lang === "zh" ? "唯讀已鎖定" : "Locked (Read-Only)"}
                      </span>
                    </div>
                  </article>
                );
              }
              const isDragging = dragPath === entry.path;
              const isDropBefore = dropTarget?.path === entry.path && dropTarget.position === "before";
              const isDropAfter = dropTarget?.path === entry.path && dropTarget.position === "after";
              const cardNode = (
                <details
                  key={entry.path}
                  className={`vis-admin-card vis-accordion-card ${entry.enabled ? "vis-admin-card-active" : ""}`}
                >
                  <summary className="vis-accordion-summary">
                    <ChevronDownIcon size={15} className="vis-accordion-chevron" />
                    <div className="vis-accordion-summary-main min-w-0">
                      <div className="row-gap wrap-row">
                        <strong>{entry.name}</strong>
                        <span className={`badge ${entry.enabled ? "badge-danger" : "badge-neutral"}`}>
                          {entry.enabled ? (lang === "zh" ? "已遮蓋" : "Masked") : lang === "zh" ? "正常顯示" : "Open"}
                        </span>
                        {entry.optional && (
                          <span className="badge badge-optional-mod">{lang === "zh" ? "可選" : "Optional"}</span>
                        )}
                      </div>
                      <p className="vis-summary-line muted-xs">
                        {entry.enabled
                          ? entry.displayMode === "hidden"
                            ? lang === "zh"
                              ? "直接隱藏（不佔位）"
                              : "Hidden (no gap)"
                            : lang === "zh"
                              ? "提示鎖定（可參與相鄰合併）"
                              : "Notice lock (mergeable)"
                          : lang === "zh"
                            ? "跟隨版塊可見度設定"
                            : "Follows section visibility"}
                      </p>
                    </div>
                  </summary>

                  <div className="vis-admin-body stack-sm">
                    {sortMode === "custom" && (
                      <div className="row-gap wrap-row">
                        <span className="muted-xs">{lang === "zh" ? "自訂位置：" : "Order:"}</span>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          disabled={idx === 0}
                          onClick={() => moveItemOrder(entry.path, "top")}
                        >
                          {lang === "zh" ? "置頂" : "Top"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          disabled={idx === 0}
                          onClick={() => moveItemOrder(entry.path, "up")}
                        >
                          {lang === "zh" ? "上移" : "Up"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          disabled={idx === filteredPackItems.length - 1}
                          onClick={() => moveItemOrder(entry.path, "down")}
                        >
                          {lang === "zh" ? "下移" : "Down"}
                        </button>
                      </div>
                    )}

                    <div className="vis-enable-row">
                      <label className="vis-switch-label">
                        <span className="muted-sm">{lang === "zh" ? "開啟個別遮蓋" : "Enable Item Mask"}</span>
                        <input
                          type="checkbox"
                          className="switch-input"
                          checked={entry.enabled}
                          onChange={(e) =>
                            patchPackItemLocal(entry.path, (cur) => ({ ...cur, enabled: e.target.checked }))
                          }
                          {...({ switch: "" } as Record<string, string>)}
                        />
                      </label>
                    </div>

                    <div className="field-grid-2">
                      <div className="field">
                        <label htmlFor={`item-mode-${entry.path}`}>
                          {lang === "zh" ? "顯示模式" : "Display Mode"}
                        </label>
                        <select
                          id={`item-mode-${entry.path}`}
                          className="input input-sm"
                          value={entry.displayMode}
                          onChange={(e) =>
                            patchPackItemLocal(entry.path, (cur) => ({
                              ...cur,
                              displayMode: e.target.value as VisibilityDisplayMode
                            }))
                          }
                        >
                          <option value="notice">
                            {lang === "zh" ? "提示鎖定（不洩漏名稱）" : "Notice Lock (No name leak)"}
                          </option>
                          <option value="hidden">
                            {lang === "zh" ? "直接隱藏（零空洞）" : "Hidden (No gap)"}
                          </option>
                        </select>
                      </div>

                      <div className="field">
                        <span>{lang === "zh" ? "放行身份組" : "Allowed Roles"}</span>
                        <div className="vis-role-chips">
                          {availableRoles.map((role) => {
                            const checked = (entry.allowedRoles || []).includes(role);
                            return (
                              <label key={role} className="toggle-pill toggle-pill-xs">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    patchPackItemLocal(entry.path, (cur) => {
                                      const next = new Set(cur.allowedRoles || []);
                                      if (next.has(role)) next.delete(role);
                                      else next.add(role);
                                      return { ...cur, allowedRoles: Array.from(next) };
                                    })
                                  }
                                />
                                <span>{lang === "zh" ? ROLE_LABELS[role].shortZh : ROLE_LABELS[role].shortEn}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="field vis-exception-field">
                      <label htmlFor={`item-exc-${entry.path}`}>
                        {lang === "zh" ? "成員例外" : "Member Exceptions"}
                      </label>
                      <div className="vis-exception-bar">
                        <select
                          id={`item-exc-${entry.path}`}
                          className="input input-sm vis-exception-select"
                          value={picked}
                          onChange={(e) =>
                            setItemMemberPicker((prev) => ({ ...prev, [entry.path]: e.target.value }))
                          }
                        >
                          <option value="">{lang === "zh" ? "選擇成員…" : "Select member…"}</option>
                          {assignableUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.displayName} ({u.role === "admin" ? "Admin" : u.status})
                            </option>
                          ))}
                        </select>
                        <div className="vis-exception-actions">
                          <button
                            type="button"
                            className="btn btn-xs btn-vis-allow btn-nowrap"
                            disabled={!picked}
                            onClick={() => {
                              patchPackItemLocal(entry.path, (cur) => ({
                                ...cur,
                                allowUserIds: Array.from(new Set([...(cur.allowUserIds || []), picked])),
                                denyUserIds: (cur.denyUserIds || []).filter((id) => id !== picked)
                              }));
                              setItemMemberPicker((prev) => ({ ...prev, [entry.path]: "" }));
                            }}
                          >
                            {lang === "zh" ? "放行" : "Allow"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger btn-nowrap"
                            disabled={!picked}
                            onClick={() => {
                              patchPackItemLocal(entry.path, (cur) => ({
                                ...cur,
                                denyUserIds: Array.from(new Set([...(cur.denyUserIds || []), picked])),
                                allowUserIds: (cur.allowUserIds || []).filter((id) => id !== picked)
                              }));
                              setItemMemberPicker((prev) => ({ ...prev, [entry.path]: "" }));
                            }}
                          >
                            {lang === "zh" ? "封鎖" : "Deny"}
                          </button>
                        </div>
                      </div>
                      {(allowIds.length > 0 || denyIds.length > 0) && (
                        <div className="vis-user-tags">
                          {allowIds.map((uid) => {
                            const label = userNameById.get(uid)?.displayName || uid.slice(0, 8);
                            return (
                              <span key={`ia-${uid}`} className="vis-user-tag vis-user-tag-allow">
                                <span>{label}</span>
                                <button
                                  type="button"
                                  className="vis-user-tag-x"
                                  aria-label={lang === "zh" ? `移除 ${label}（放行）` : `Remove ${label} (Allow)`}
                                  onClick={() =>
                                    patchPackItemLocal(entry.path, (cur) => ({
                                      ...cur,
                                      allowUserIds: (cur.allowUserIds || []).filter((id) => id !== uid)
                                    }))
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                          {denyIds.map((uid) => {
                            const label = userNameById.get(uid)?.displayName || uid.slice(0, 8);
                            return (
                              <span key={`id-${uid}`} className="vis-user-tag vis-user-tag-deny">
                                <span>{label}</span>
                                <button
                                  type="button"
                                  className="vis-user-tag-x"
                                  aria-label={lang === "zh" ? `移除 ${label}（封鎖）` : `Remove ${label} (Deny)`}
                                  onClick={() =>
                                    patchPackItemLocal(entry.path, (cur) => ({
                                      ...cur,
                                      denyUserIds: (cur.denyUserIds || []).filter((id) => id !== uid)
                                    }))
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {entry.displayMode === "notice" && (
                      <div className="stack-sm">
                        <div className="field-grid-2">
                          <div className="field">
                            <label htmlFor={`item-zh-${entry.path}`}>
                              {lang === "zh" ? "預設中文提示字" : "Default Chinese Notice"}
                            </label>
                            <input
                              id={`item-zh-${entry.path}`}
                              type="text"
                              className="input input-sm"
                              maxLength={240}
                              value={entry.messageZh}
                              onChange={(e) => {
                                setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                                patchPackItemLocal(entry.path, (cur) => ({ ...cur, messageZh: e.target.value }));
                              }}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`item-en-${entry.path}`}>
                              {lang === "zh" ? "預設英文提示字" : "Default English Notice"}
                            </label>
                            <input
                              id={`item-en-${entry.path}`}
                              type="text"
                              className="input input-sm"
                              maxLength={240}
                              value={entry.messageEn}
                              onChange={(e) => {
                                setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                                patchPackItemLocal(entry.path, (cur) => ({ ...cur, messageEn: e.target.value }));
                              }}
                            />
                          </div>
                        </div>

                        <div className="vis-override-head">
                          <span className="muted-xs">
                            {lang === "zh" ? "可恢復預設提示詞並清除分身份組覆寫" : "Reset notices & role overrides"}
                          </span>
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost btn-nowrap"
                            onClick={() => {
                              patchPackItemLocal(entry.path, (cur) => ({
                                ...cur,
                                messageZh: DEFAULT_ITEM_ZH,
                                messageEn: DEFAULT_ITEM_EN,
                                roleMessages: undefined
                              }));
                              setItemResetPending((prev) => ({ ...prev, [entry.path]: true }));
                            }}
                          >
                            <RefreshIcon size={12} />
                            <span>{lang === "zh" ? "重設預設 (Reset)" : "Reset"}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="vis-admin-footer">
                      <span className="muted-xs">
                        {entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : lang === "zh" ? "預設" : "Default"}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary btn-nowrap"
                        disabled={savingItemPath === entry.path || writeDisabled}
                        onClick={() => void handleSavePackItem(entry)}
                      >
                        <CheckIcon size={13} />
                        <span>
                          {savingItemPath === entry.path
                            ? lang === "zh"
                              ? "儲存中..."
                              : "Saving..."
                            : lang === "zh"
                              ? "儲存此項目"
                              : "Save Item"}
                        </span>
                      </button>
                    </div>
                  </div>
                </details>
              );

              if (sortMode !== "custom") {
                return cardNode;
              }

              return (
                <div
                  key={entry.path}
                  ref={(el) => {
                    if (el) itemRowRefs.current.set(entry.path, el);
                    else itemRowRefs.current.delete(entry.path);
                  }}
                  className={[
                    "vis-item-sortable-row",
                    isDragging ? "vis-drag-active" : "",
                    isDropBefore ? "vis-drop-before" : "",
                    isDropAfter ? "vis-drop-after" : ""
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={isDragging ? { transform: `translate3d(0, ${dragOffsetY}px, 0)` } : undefined}
                >
                  <button
                    type="button"
                    className="vis-drag-handle"
                    disabled={writeDisabled}
                    aria-label={
                      lang === "zh"
                        ? `拖曳排序：${entry.name}（目前第 ${idx + 1} 項，可用上下方向鍵或置頂／上移／下移按鈕調整）`
                        : `Drag to reorder: ${entry.name} (position ${idx + 1}; arrow keys and Top/Up/Down buttons also work)`
                    }
                    aria-grabbed={isDragging}
                    title={lang === "zh" ? "按住拖曳排序" : "Drag to reorder"}
                    onPointerDown={(e) => handleDragHandlePointerDown(e, entry.path)}
                    onPointerMove={handleDragHandlePointerMove}
                    onPointerUp={handleDragHandlePointerUp}
                    onPointerCancel={handleDragHandlePointerCancel}
                    onLostPointerCapture={handleDragHandlePointerCancel}
                    onKeyDown={(e) => handleDragHandleKeyDown(e, entry.path)}
                  >
                    <span aria-hidden="true">≡</span>
                  </button>
                  {cardNode}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
