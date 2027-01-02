import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AdminPackItemVisibilityEntry,
  AdminVisibilityItem,
  PackCategory,
  PackModItem,
  PackResourcePackItem,
  PackSortMode,
  PinnedNoticeBanner,
  PublicUser,
  SuggestionBoardSettings,
  VisibilityMap,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
  DEFAULT_PACK_CATEGORIES,
  DEFAULT_SUGGESTION_BOARD_SETTINGS,
  DEFAULT_VISIBILITY_MESSAGES
} from "../../shared/visibilityDefaults";
import { api } from "../api";
import { CheckIcon } from "./Icons";
import { PackItemsManagementPanel } from "./visibility/PackItemsManagementPanel";
import { usePackItemDragSort } from "./visibility/usePackItemDragSort";
import {
  buildRoleMessagesPatch,
  buildVisibilitySummary,
  inferCategoryForPackItem,
  normalizeHighlightForDirtyCheck,
  ROLE_LABELS,
  SECTION_META,
  serializePackItemComparable,
  serializeRuleComparable
} from "./visibility/visibilityConstants";
import { VisibilitySectionsPanel } from "./visibility/VisibilitySectionsPanel";
import type { AdminVisibilityPanelProps, OsTerminalSectionKey } from "./visibility/visibilityTypes";

export {
  buildVisibilitySummary,
  inferCategoryForPackItem,
  normalizeHighlightForDirtyCheck,
  serializePackItemComparable
};

export function AdminVisibilityPanel({
  lang,
  isOwner,
  users,
  isOffline = false,
  isPreviewing = false,
  onlineSyncVersion = 0,
  mode = "all",
  onGoManageItems,
  onPreviewDraftVisibility,
  pack,
  isDevMode = false,
  selectedRemovePaths,
  onToggleRemovePath,
  onBatchRemove,
  onDirectRemoveItem,
  onEditDesc,
  onEditOptional: _onEditOptional,
  onMoveRpMode,
  backfillingDesc = false,
  backfillProgress = null,
  onBackfillMissingDescriptions,
  onStopBackfill,
  onToast,
  onVisibilityChanged,
  onDirtyChange
}: AdminVisibilityPanelProps) {
  const writeDisabled = isOffline || isPreviewing;
  const showSections = mode === "all" || mode === "sections_only";
  const showItems = mode === "all" || mode === "items_only";

  const [sections, setSections] = useState<AdminVisibilityItem[]>([]);
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<VisibilitySectionKey | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const [silentSave, setSilentSave] = useState(false);
  const [bundleSaving, setBundleSaving] = useState(false);
  const [draftPreviewRole, setDraftPreviewRole] = useState<VisibilityRole>("guest");
  const [memberPicker, setMemberPicker] = useState<Record<string, string>>({});
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [resetPendingMap, setResetPendingMap] = useState<Record<string, boolean>>({});

  // v1.5.0 / v1.6.0: Per-item visibility, sorting mode, custom categories & mergeAdjacentLocked
  const [sortMode, setSortMode] = useState<PackSortMode>("default");
  const [mergeAdjacentLocked, setMergeAdjacentLocked] = useState(true);
  const [mergedTemplateZh, setMergedTemplateZh] = useState("{count} 個籌備中項目");
  const [mergedTemplateEn, setMergedTemplateEn] = useState("{count} items in preparation");
  const [mergeInstallTerminalLocks, setMergeInstallTerminalLocks] = useState(false);
  const [mergedInstallTerminalZh, setMergedInstallTerminalZh] = useState(DEFAULT_MERGED_INSTALL_TERMINAL_ZH);
  const [mergedInstallTerminalEn, setMergedInstallTerminalEn] = useState(DEFAULT_MERGED_INSTALL_TERMINAL_EN);
  const [mergeRoles, setMergeRoles] = useState<VisibilityRole[]>(["guest", "pending", "approved", "admin"]);
  const [mergeHideMessage, setMergeHideMessage] = useState(false);
  const [mergeShowAuth, setMergeShowAuth] = useState(false);
  const [mergeRoleMessages, setMergeRoleMessages] = useState<VisibilityRoleMessages>({});
  const [activeOsTab, setActiveOsTab] = useState<VisibilitySectionKey>("install_sync_windows");
  const [copyTarget, setCopyTarget] = useState<string>("all_others");
  const [savingTerminalMerge, setSavingTerminalMerge] = useState(false);
  const [customOrderMods, setCustomOrderMods] = useState<string[]>([]);
  const [customOrderRps, setCustomOrderRps] = useState<string[]>([]);
  const [categories, setCategories] = useState<PackCategory[]>(() =>
    DEFAULT_PACK_CATEGORIES.map((c, idx) => ({ ...c, order: idx }))
  );
  const [newCatZh, setNewCatZh] = useState("");
  const [newCatEn, setNewCatEn] = useState("");
  const [packItems, setPackItems] = useState<AdminPackItemVisibilityEntry[]>([]);
  const [savedItemSnapshots, setSavedItemSnapshots] = useState<Record<string, string>>({});
  const [pinnedNoticeMods, setPinnedNoticeMods] = useState<PinnedNoticeBanner>({
    enabled: false,
    tone: "info",
    messageZh: "",
    messageEn: ""
  });
  const [pinnedNoticeRps, setPinnedNoticeRps] = useState<PinnedNoticeBanner>({
    enabled: false,
    tone: "info",
    messageZh: "",
    messageEn: ""
  });
  const [syncingSummaryTarget, setSyncingSummaryTarget] = useState<"mods" | "rps" | null>(null);
  const [sugSettings, setSugSettings] = useState<SuggestionBoardSettings>(() => ({
    allowSubmitRoles: [...DEFAULT_SUGGESTION_BOARD_SETTINGS.allowSubmitRoles],
    blockedMessageZh: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedMessageZh,
    blockedMessageEn: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedMessageEn,
    blockedShowAuthButtons: DEFAULT_SUGGESTION_BOARD_SETTINGS.blockedShowAuthButtons,
    anonymizeRoles: [...DEFAULT_SUGGESTION_BOARD_SETTINGS.anonymizeRoles]
  }));
  const [savingSugSettings, setSavingSugSettings] = useState(false);
  const [savingDisplaySettings, setSavingDisplaySettings] = useState(false);
  const [savedTerminalMergeSnap, setSavedTerminalMergeSnap] = useState<string>("");
  const [savedSugSnap, setSavedSugSnap] = useState<string>("");
  const [savedDisplaySnap, setSavedDisplaySnap] = useState<string>("");
  const [savingItemPath, setSavingItemPath] = useState<string | null>(null);
  const [itemResetPending, setItemResetPending] = useState<Record<string, boolean>>({});
  const [itemMemberPicker, setItemMemberPicker] = useState<Record<string, string>>({});
  const [itemFilterKind, setItemFilterKind] = useState<"mod" | "resourcepack">("mod");

  const modByPath = useMemo(() => {
    const map = new Map<string, PackModItem>();
    for (const m of pack?.mods || []) map.set(m.path, m);
    return map;
  }, [pack]);

  const rpByPath = useMemo(() => {
    const map = new Map<string, PackResourcePackItem>();
    for (const r of pack?.resourcePacks || []) map.set(r.path, r);
    return map;
  }, [pack]);

  const selectedRemoveCount = useMemo(() => {
    if (!selectedRemovePaths) return 0;
    return Object.values(selectedRemovePaths).filter(Boolean).length;
  }, [selectedRemovePaths]);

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

  const snapshotPackItems = useCallback(
    (list: AdminPackItemVisibilityEntry[]) => {
      const snaps: Record<string, string> = {};
      for (const it of list) {
        if (!it.readOnly) {
          snaps[it.path] = serializePackItemComparable(it, availableRoles);
        }
      }
      return snaps;
    },
    [availableRoles]
  );

  const serializeTerminalMergeSnap = useCallback(
    (
      enabled: boolean,
      zh: string,
      en: string,
      extra?: {
        roles: VisibilityRole[];
        hide: boolean;
        auth: boolean;
        msgs: VisibilityRoleMessages;
      }
    ) =>
      JSON.stringify({
        enabled: Boolean(enabled),
        zh: (zh || "").trim(),
        en: (en || "").trim(),
        roles: [...(extra?.roles ?? [])].filter((r) => availableRoles.includes(r)).sort(),
        hide: Boolean(extra?.hide),
        auth: Boolean(extra?.auth),
        msgs: availableRoles.map((r) => {
          const m = extra?.msgs?.[r];
          return [r, (m?.messageZh || "").trim(), (m?.messageEn || "").trim()];
        })
      }),
    [availableRoles]
  );

  const serializeSugSnap = useCallback(
    (s: SuggestionBoardSettings) =>
      JSON.stringify({
        allowSubmitRoles: [...(s.allowSubmitRoles || [])].sort(),
        blockedMessageZh: (s.blockedMessageZh || "").trim(),
        blockedMessageEn: (s.blockedMessageEn || "").trim(),
        blockedShowAuthButtons: Boolean(s.blockedShowAuthButtons),
        anonymizeRoles: [...(s.anonymizeRoles || [])].sort()
      }),
    []
  );

  const serializeDisplaySnap = useCallback(
    (params: {
      sortMode: PackSortMode;
      mergeAdjacentLocked: boolean;
      mergedTemplateZh: string;
      mergedTemplateEn: string;
      pinnedNoticeMods: PinnedNoticeBanner;
      pinnedNoticeRps: PinnedNoticeBanner;
      customOrderMods: string[];
      customOrderRps: string[];
      categories: readonly PackCategory[];
    }) =>
      JSON.stringify({
        sortMode: params.sortMode,
        mergeAdjacentLocked: Boolean(params.mergeAdjacentLocked),
        mergedTemplateZh: params.mergedTemplateZh.trim(),
        mergedTemplateEn: params.mergedTemplateEn.trim(),
        pinnedNoticeMods: params.pinnedNoticeMods.enabled
          ? {
              enabled: true,
              tone: params.pinnedNoticeMods.tone,
              messageZh: params.pinnedNoticeMods.messageZh.trim(),
              messageEn: params.pinnedNoticeMods.messageEn.trim()
            }
          : null,
        pinnedNoticeRps: params.pinnedNoticeRps.enabled
          ? {
              enabled: true,
              tone: params.pinnedNoticeRps.tone,
              messageZh: params.pinnedNoticeRps.messageZh.trim(),
              messageEn: params.pinnedNoticeRps.messageEn.trim()
            }
          : null,
        customOrderMods: params.customOrderMods,
        customOrderRps: params.customOrderRps,
        categories: params.categories.map((c, i) => ({
          id: c.id,
          nameZh: c.nameZh.trim(),
          nameEn: c.nameEn.trim(),
          order: i
        }))
      }),
    []
  );

  const loadVisibility = useCallback(async () => {
    setLoading(true);
    try {
      const [visRes, pdRes, sugRes] = await Promise.all([
        api.adminListVisibility(),
        api.adminGetPackDisplay().catch(() => null),
        api.adminGetSuggestionSettings().catch(() => null)
      ]);
      const list = visRes.sections || [];
      setSections(list);
      setSavedSnapshots(snapshotAll(list));
      setResetPendingMap({});
      if (pdRes) {
        const nextMergedZh = pdRes.mergedLockedTemplateZh || "{count} 個籌備中項目";
        const nextMergedEn = pdRes.mergedLockedTemplateEn || "{count} items in preparation";
        const nextTermEnabled = Boolean(pdRes.mergeInstallTerminalLocks);
        const nextTermZh = pdRes.mergedInstallTerminalMessageZh || DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
        const nextTermEn = pdRes.mergedInstallTerminalMessageEn || DEFAULT_MERGED_INSTALL_TERMINAL_EN;
        const nextNoticeMods = pdRes.pinnedNoticeMods || { enabled: false, tone: "info", messageZh: "", messageEn: "" };
        const nextNoticeRps = pdRes.pinnedNoticeRps || { enabled: false, tone: "info", messageZh: "", messageEn: "" };
        const nextOrderMods = pdRes.customOrderMods || [];
        const nextOrderRps = pdRes.customOrderRps || [];
        const nextCategories = Array.isArray(pdRes.categories) ? pdRes.categories : DEFAULT_PACK_CATEGORIES;

        const nextSortMode: PackSortMode = pdRes.sortMode || "default";
        const nextMergeAdj = Boolean(pdRes.mergeAdjacentLocked);
        setSortMode(nextSortMode);
        setMergeAdjacentLocked(nextMergeAdj);
        setMergedTemplateZh(nextMergedZh);
        setMergedTemplateEn(nextMergedEn);
        setMergeInstallTerminalLocks(nextTermEnabled);
        setMergedInstallTerminalZh(nextTermZh);
        setMergedInstallTerminalEn(nextTermEn);
        const nextMergeRoles: VisibilityRole[] = Array.isArray(pdRes.mergeInstallTerminalRoles)
          ? pdRes.mergeInstallTerminalRoles
          : ["guest", "pending", "approved", "admin"];
        const nextMergeMsgs: VisibilityRoleMessages = pdRes.mergedInstallTerminalRoleMessages || {};
        setMergeRoles(nextMergeRoles);
        setMergeHideMessage(Boolean(pdRes.mergedInstallTerminalHideMessage));
        setMergeShowAuth(Boolean(pdRes.mergedInstallTerminalShowAuthButtons));
        setMergeRoleMessages(nextMergeMsgs);
        setPinnedNoticeMods(nextNoticeMods);
        setPinnedNoticeRps(nextNoticeRps);
        setCustomOrderMods(nextOrderMods);
        setCustomOrderRps(nextOrderRps);
        if (Array.isArray(pdRes.categories)) {
          setCategories(pdRes.categories);
        }
        const loadedItems = pdRes.items || [];
        setPackItems(loadedItems);
        setSavedItemSnapshots(snapshotPackItems(loadedItems));
        setItemResetPending({});
        setSavedTerminalMergeSnap(
          serializeTerminalMergeSnap(nextTermEnabled, nextTermZh, nextTermEn, {
            roles: nextMergeRoles,
            hide: Boolean(pdRes.mergedInstallTerminalHideMessage),
            auth: Boolean(pdRes.mergedInstallTerminalShowAuthButtons),
            msgs: nextMergeMsgs
          })
        );
        setSavedDisplaySnap(
          serializeDisplaySnap({
            sortMode: nextSortMode,
            mergeAdjacentLocked: nextMergeAdj,
            mergedTemplateZh: nextMergedZh,
            mergedTemplateEn: nextMergedEn,
            pinnedNoticeMods: nextNoticeMods,
            pinnedNoticeRps: nextNoticeRps,
            customOrderMods: nextOrderMods,
            customOrderRps: nextOrderRps,
            categories: nextCategories
          })
        );
      }
      if (sugRes?.settings) {
        setSugSettings(sugRes.settings);
        setSavedSugSnap(serializeSugSnap(sugRes.settings));
      }
    } catch (err) {
      if (typeof navigator === "undefined" || navigator.onLine) {
        onToast(err instanceof Error ? err.message : "Failed to load visibility settings", "err");
      }
    } finally {
      setLoading(false);
    }
  }, [onToast, serializeDisplaySnap, serializeSugSnap, serializeTerminalMergeSnap, snapshotAll, snapshotPackItems]);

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
    if (writeDisabled) return;
    setSections((prev) => prev.map((s) => (s.section === section ? updater(s) : s)));
  };

  const toggleRole = (section: VisibilitySectionKey, role: VisibilityRole) => {
    if (writeDisabled) return;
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
    if (writeDisabled || !userId) return;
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
    if (writeDisabled) return;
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
    if (writeDisabled) return;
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
    if (writeDisabled) return;
    const def = DEFAULT_VISIBILITY_MESSAGES[section];
    patchLocal(section, (cur) => ({
      ...cur,
      hideMessage: false,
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

  const updateMergeRoleMessage = (role: VisibilityRole, field: "messageZh" | "messageEn", value: string) => {
    setMergeRoleMessages((prev) => ({ ...prev, [role]: { ...(prev[role] || {}), [field]: value } }));
  };

  const buildMergeRoleMessagesPatch = () => {
    const out: Record<string, { messageZh: string; messageEn: string } | null> = {};
    for (const role of availableRoles) {
      const m = mergeRoleMessages[role];
      const zh = (m?.messageZh || "").trim();
      const en = (m?.messageEn || "").trim();
      out[role] = zh || en ? { messageZh: zh, messageEn: en } : null;
    }
    return out;
  };

  const handleCopyTerminalSettings = (
    sourceKey: OsTerminalSectionKey,
    targetKey: OsTerminalSectionKey
  ) => {
    if (writeDisabled) return;
    const src = sections.find((s) => s.section === sourceKey);
    const dst = sections.find((s) => s.section === targetKey);
    if (!src || !dst || src.readOnly || dst.readOnly) return;

    const clonedRoleMessages: VisibilityRoleMessages | undefined = src.roleMessages
      ? Object.fromEntries(
          Object.entries(src.roleMessages).map(([role, entry]) => [role, { ...entry }])
        )
      : undefined;

    patchLocal(targetKey, (cur) => ({
      ...cur,
      enabled: src.enabled,
      displayMode: src.displayMode,
      hideMessage: Boolean(src.hideMessage),
      showAuthButtons: Boolean(src.showAuthButtons),
      allowedRoles: [...(src.allowedRoles || [])],
      allowUserIds: [...(src.allowUserIds || [])],
      denyUserIds: [...(src.denyUserIds || [])],
      messageZh: src.messageZh,
      messageEn: src.messageEn,
      roleMessages: clonedRoleMessages
    }));
    setResetPendingMap((prev) => ({ ...prev, [targetKey]: Boolean(resetPendingMap[sourceKey]) }));
    setExpandedMap((prev) => ({ ...prev, [targetKey]: true }));
    const targetName =
      targetKey === "install_sync_windows" ? "Windows" : targetKey === "install_sync_linux" ? "Linux" : "macOS";
    onToast(
      lang === "zh"
        ? `已將設定複製至 ${targetName}（已標記未儲存，可按「一次儲存全部已修改版塊」）`
        : `Copied settings to ${targetName} (marked Unsaved — click Save All Modified to apply)`,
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
        hideMessage: Boolean(item.hideMessage),
        showAuthButtons: Boolean(item.showAuthButtons),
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

  const _handleBatchSaveAll = async () => {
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
        hideMessage: Boolean(item.hideMessage),
        showAuthButtons: Boolean(item.showAuthButtons),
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
  void batchSaving;
  void _handleBatchSaveAll;

  // ─── Per-item display helpers ───────────────────────────────────────────────

  const filteredPackItems = useMemo(() => {
    const base = packItems.filter((i) => i.kind === itemFilterKind);
    const cmpDisplayName = (a: AdminPackItemVisibilityEntry, b: AdminPackItemVisibilityEntry) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    if (sortMode !== "custom") return [...base].sort(cmpDisplayName);
    const orderList = itemFilterKind === "mod" ? customOrderMods : customOrderRps;
    const rank = new Map<string, number>();
    orderList.forEach((p, idx) => rank.set(p, idx));
    return [...base].sort((a, b) => {
      const ra = rank.has(a.path) ? rank.get(a.path)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.path) ? rank.get(b.path)! : Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return cmpDisplayName(a, b);
    });
  }, [packItems, itemFilterKind, sortMode, customOrderMods, customOrderRps]);

  const {
    dragPath,
    dragOffsetY,
    dropTarget,
    sortAnnouncement,
    itemRowRefs,
    moveItemOrder,
    handleDragHandlePointerDown,
    handleDragHandlePointerMove,
    handleDragHandlePointerUp,
    handleDragHandlePointerCancel,
    handleDragHandleKeyDown
  } = usePackItemDragSort({
    lang,
    writeDisabled,
    sortMode,
    itemFilterKind,
    filteredPackItems,
    setCustomOrderMods,
    setCustomOrderRps
  });

  const addCategory = () => {
    if (writeDisabled) return;
    const zh = newCatZh.trim();
    const en = newCatEn.trim();
    if (!zh && !en) return;
    const rawSlug = (en || zh)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
    const baseId = rawSlug || `cat-${Date.now().toString(36)}`;
    let id = baseId;
    let seq = 2;
    const existingIds = new Set(categories.map((c) => c.id));
    while (existingIds.has(id)) {
      id = `${baseId}-${seq}`;
      seq += 1;
    }
    setCategories((prev) => [
      ...prev,
      { id, nameZh: zh || en, nameEn: en || zh, order: prev.length }
    ]);
    setNewCatZh("");
    setNewCatEn("");
  };

  const renameCategory = (id: string, field: "nameZh" | "nameEn", value: string) => {
    if (writeDisabled) return;
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, [field]: value } : c)));
  };

  const moveCategoryOrder = (id: string, dir: -1 | 1) => {
    if (writeDisabled) return;
    setCategories((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((c, i) => ({ ...c, order: i }));
    });
  };

  const removeCategory = (id: string) => {
    if (writeDisabled) return;
    setCategories((prev) => prev.filter((c) => c.id !== id).map((c, i) => ({ ...c, order: i })));
    setPackItems((prev) =>
      prev.map((it) => (it.categoryId === id ? { ...it, categoryId: "" } : it))
    );
  };

  const editablePackItems = useMemo(() => packItems.filter((it) => !it.readOnly), [packItems]);
  const dirtyPackItems = useMemo(
    () =>
      editablePackItems.filter(
        (it) => serializePackItemComparable(it, availableRoles) !== (savedItemSnapshots[it.path] || "")
      ),
    [editablePackItems, savedItemSnapshots, availableRoles]
  );
  const dirtyItemKeySet = useMemo(() => new Set(dirtyPackItems.map((it) => it.path)), [dirtyPackItems]);

  const isTerminalMergeDirty = useMemo(() => {
    if (!savedTerminalMergeSnap) return false;
    return (
      serializeTerminalMergeSnap(mergeInstallTerminalLocks, mergedInstallTerminalZh, mergedInstallTerminalEn, {
        roles: mergeRoles,
        hide: mergeHideMessage,
        auth: mergeShowAuth,
        msgs: mergeRoleMessages
      }) !== savedTerminalMergeSnap
    );
  }, [
    mergeRoles,
    mergeHideMessage,
    mergeShowAuth,
    mergeRoleMessages,
    mergeInstallTerminalLocks,
    mergedInstallTerminalZh,
    mergedInstallTerminalEn,
    savedTerminalMergeSnap,
    serializeTerminalMergeSnap
  ]);

  const isSugSettingsDirty = useMemo(() => {
    if (!savedSugSnap) return false;
    return serializeSugSnap(sugSettings) !== savedSugSnap;
  }, [sugSettings, savedSugSnap, serializeSugSnap]);

  const isDisplaySettingsDirty = useMemo(() => {
    if (!savedDisplaySnap) return false;
    return (
      serializeDisplaySnap({
        sortMode,
        mergeAdjacentLocked,
        mergedTemplateZh,
        mergedTemplateEn,
        pinnedNoticeMods,
        pinnedNoticeRps,
        customOrderMods,
        customOrderRps,
        categories
      }) !== savedDisplaySnap
    );
  }, [
    sortMode,
    mergeAdjacentLocked,
    mergedTemplateZh,
    mergedTemplateEn,
    pinnedNoticeMods,
    pinnedNoticeRps,
    customOrderMods,
    customOrderRps,
    categories,
    savedDisplaySnap,
    serializeDisplaySnap
  ]);

  const handleAutoInferCategories = () => {
    if (writeDisabled) return;
    let filledCount = 0;
    setPackItems((prev) =>
      prev.map((entry) => {
        if (entry.readOnly || entry.categoryId) return entry;
        const meta =
          entry.kind === "mod" ? modByPath.get(entry.path) : rpByPath.get(entry.path);
        const inferred = inferCategoryForPackItem(
          entry,
          meta
            ? {
                filename: meta.filename,
                slug: "slug" in meta ? meta.slug : undefined,
                descriptionZh: meta.descriptionZh,
                descriptionEn: meta.descriptionEn
              }
            : null,
          categories
        );
        if (!inferred) return entry;
        filledCount += 1;
        return { ...entry, categoryId: inferred };
      })
    );
    if (filledCount > 0) {
      onToast(
        lang === "zh"
          ? `已為 ${filledCount} 個未分類項目填入建議類別（尚未寫入，請檢視微調後按「一次儲存全部設定」生效）`
          : `Auto-filled suggested categories for ${filledCount} uncategorized item(s). Review and click Save All to apply.`,
        "ok"
      );
    } else {
      onToast(
        lang === "zh"
          ? "目前所有可編輯項目均已有類別，無需自動推測"
          : "All editable items already have a category assigned.",
        "ok"
      );
    }
  };

  const handleSaveSuggestionSettings = async () => {
    if (writeDisabled) return;
    setSavingSugSettings(true);
    try {
      const res = await api.adminUpdateSuggestionSettings(sugSettings);
      const next = res.settings || sugSettings;
      if (res.settings) setSugSettings(res.settings);
      setSavedSugSnap(serializeSugSnap(next));
      onVisibilityChanged();
      onToast(
        lang === "zh" ? "已儲存建議板自訂規則" : "Saved custom suggestions board rules",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save suggestion settings", "err");
    } finally {
      setSavingSugSettings(false);
    }
  };

  const handleSyncLatestSummary = async (target: "mods" | "rps") => {
    if (writeDisabled) return;
    setSyncingSummaryTarget(target);
    try {
      const res = await api.getChangelog(1, 3, "summary");
      const latest = res.items?.[0];
      const setBanner = target === "mods" ? setPinnedNoticeMods : setPinnedNoticeRps;
      if (!latest || !("summaryZh" in latest)) {
        onToast(
          lang === "zh" ? "暫無近期發佈摘要可同步" : "No recent release summary found",
          "err"
        );
        return;
      }
      const nextZh = `${latest.summaryZh}，重開遊戲即自動同步`;
      const nextEn = `${latest.summaryEn} — restart game to auto-sync.`;
      setBanner((prev) => ({
        ...prev,
        enabled: true,
        messageZh: nextZh.slice(0, 240),
        messageEn: nextEn.slice(0, 240)
      }));
      onToast(
        lang === "zh" ? "已預填最新發佈摘要，可微調後儲存" : "Prefilled latest release summary — review and save",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load latest summary", "err");
    } finally {
      setSyncingSummaryTarget(null);
    }
  };

  const handleSaveDisplaySettings = async () => {
    if (writeDisabled) return;
    setSavingDisplaySettings(true);
    try {
      const itemPayloads = dirtyPackItems.map((entry) => ({
        path: entry.path,
        categoryId: entry.categoryId || null,
        enabled: entry.enabled,
        displayMode: entry.displayMode,
        hideMessage: Boolean(entry.hideMessage),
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
        denyUserIds: entry.denyUserIds || [],
        highlight: entry.highlight || null
      }));
      const res = await api.adminBatchUpdatePackDisplay({
        settings: {
          sortMode,
          mergeAdjacentLocked,
          mergedLockedTemplateZh: mergedTemplateZh.trim() || "{count} 個籌備中項目",
          mergedLockedTemplateEn: mergedTemplateEn.trim() || "{count} items in preparation",
          pinnedNoticeMods,
          pinnedNoticeRps,
          customOrderMods,
          customOrderRps,
          categories: categories.map((c, idx) => ({ ...c, order: idx }))
        },
        items: itemPayloads
      });
      const nextSortMode: PackSortMode = res.settings?.sortMode || sortMode;
      const nextMergeAdj =
        res.settings?.mergeAdjacentLocked !== undefined
          ? Boolean(res.settings.mergeAdjacentLocked)
          : mergeAdjacentLocked;
      const nextTplZh =
        res.settings?.mergedLockedTemplateZh || mergedTemplateZh.trim() || "{count} 個籌備中項目";
      const nextTplEn =
        res.settings?.mergedLockedTemplateEn || mergedTemplateEn.trim() || "{count} items in preparation";
      const nextCats = Array.isArray(res.settings?.categories) ? res.settings.categories : categories;
      const nextNoticeMods = res.settings?.pinnedNoticeMods || pinnedNoticeMods;
      const nextNoticeRps = res.settings?.pinnedNoticeRps || pinnedNoticeRps;
      const nextOrderMods = Array.isArray(res.settings?.customOrderMods)
        ? res.settings.customOrderMods
        : customOrderMods;
      const nextOrderRps = Array.isArray(res.settings?.customOrderRps)
        ? res.settings.customOrderRps
        : customOrderRps;
      setSortMode(nextSortMode);
      setMergeAdjacentLocked(nextMergeAdj);
      setMergedTemplateZh(nextTplZh);
      setMergedTemplateEn(nextTplEn);
      setCustomOrderMods(nextOrderMods);
      setCustomOrderRps(nextOrderRps);
      if (Array.isArray(res.settings?.categories)) {
        setCategories(res.settings.categories);
      }
      if (res.settings?.pinnedNoticeMods) setPinnedNoticeMods(res.settings.pinnedNoticeMods);
      if (res.settings?.pinnedNoticeRps) setPinnedNoticeRps(res.settings.pinnedNoticeRps);
      setSavedDisplaySnap(
        serializeDisplaySnap({
          sortMode: nextSortMode,
          mergeAdjacentLocked: nextMergeAdj,
          mergedTemplateZh: nextTplZh,
          mergedTemplateEn: nextTplEn,
          pinnedNoticeMods: nextNoticeMods,
          pinnedNoticeRps: nextNoticeRps,
          customOrderMods: nextOrderMods,
          customOrderRps: nextOrderRps,
          categories: nextCats
        })
      );
      if (Array.isArray(res.items)) {
        setPackItems(res.items);
        setSavedItemSnapshots(snapshotPackItems(res.items));
        setItemResetPending({});
      }
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? res.updatedItemCount > 0
            ? `已一次儲存全部設定與 ${res.updatedItemCount} 個已修改項目！`
            : "已儲存清單排列模式、置頂公告條、類別與合併設定"
          : res.updatedItemCount > 0
            ? `Saved all settings and ${res.updatedItemCount} modified item(s)!`
            : "Saved sorting, pinned notices, categories & merging settings",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save display settings", "err");
    } finally {
      setSavingDisplaySettings(false);
    }
  };

  const handleSaveTerminalMerge = async () => {
    if (writeDisabled || savingTerminalMerge) return;
    setSavingTerminalMerge(true);
    try {
      const res = await api.adminUpdatePackDisplaySettings({
        mergeInstallTerminalLocks,
        mergedInstallTerminalMessageZh:
          mergedInstallTerminalZh.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
        mergedInstallTerminalMessageEn:
          mergedInstallTerminalEn.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
        mergeInstallTerminalRoles: mergeRoles,
        mergedInstallTerminalHideMessage: mergeHideMessage,
        mergedInstallTerminalShowAuthButtons: mergeShowAuth,
        mergedInstallTerminalRoleMessages: buildMergeRoleMessagesPatch()
      });
      const nextEnabled = res.settings ? Boolean(res.settings.mergeInstallTerminalLocks) : mergeInstallTerminalLocks;
      const nextZh =
        res.settings?.mergedInstallTerminalMessageZh ||
        mergedInstallTerminalZh.trim() ||
        DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
      const nextEn =
        res.settings?.mergedInstallTerminalMessageEn ||
        mergedInstallTerminalEn.trim() ||
        DEFAULT_MERGED_INSTALL_TERMINAL_EN;
      const nextRoles: VisibilityRole[] = Array.isArray(res.settings?.mergeInstallTerminalRoles)
        ? res.settings.mergeInstallTerminalRoles
        : mergeRoles;
      const nextHide =
        res.settings?.mergedInstallTerminalHideMessage !== undefined
          ? Boolean(res.settings.mergedInstallTerminalHideMessage)
          : mergeHideMessage;
      const nextAuth =
        res.settings?.mergedInstallTerminalShowAuthButtons !== undefined
          ? Boolean(res.settings.mergedInstallTerminalShowAuthButtons)
          : mergeShowAuth;
      const nextMsgs: VisibilityRoleMessages =
        res.settings && res.settings.mergedInstallTerminalRoleMessages !== undefined
          ? res.settings.mergedInstallTerminalRoleMessages || {}
          : mergeRoleMessages;
      if (res.settings) {
        setMergeInstallTerminalLocks(nextEnabled);
        setMergedInstallTerminalZh(nextZh);
        setMergedInstallTerminalEn(nextEn);
        setMergeRoles(nextRoles);
        setMergeHideMessage(nextHide);
        setMergeShowAuth(nextAuth);
        setMergeRoleMessages(nextMsgs);
      }
      setSavedTerminalMergeSnap(
        serializeTerminalMergeSnap(nextEnabled, nextZh, nextEn, {
          roles: nextRoles,
          hide: nextHide,
          auth: nextAuth,
          msgs: nextMsgs
        })
      );
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? "已儲存三系統終端機指令框合併鎖定設定"
          : "Saved triple-OS install terminal merge settings",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save terminal merge settings", "err");
    } finally {
      setSavingTerminalMerge(false);
    }
  };

  const patchPackItemLocal = (
    itemPath: string,
    updater: (cur: AdminPackItemVisibilityEntry) => AdminPackItemVisibilityEntry
  ) => {
    if (writeDisabled) return;
    setPackItems((prev) => prev.map((it) => (it.path === itemPath ? updater(it) : it)));
  };

  const handleSavePackItem = async (entry: AdminPackItemVisibilityEntry) => {
    if (entry.readOnly || writeDisabled) return;
    setSavingItemPath(entry.path);
    try {
      const res = await api.adminUpdatePackItemVisibility({
        path: entry.path,
        categoryId: entry.categoryId || null,
        enabled: entry.enabled,
        displayMode: entry.displayMode,
        hideMessage: Boolean(entry.hideMessage),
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
        denyUserIds: entry.denyUserIds || [],
        highlight: entry.highlight || null
      });
      const nextItems = res.items || [];
      setPackItems(nextItems);
      setSavedItemSnapshots(snapshotPackItems(nextItems));
      setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? `已儲存項目「${entry.name}」的可見度與提示設定`
          : `Saved visibility & highlight for "${entry.name}"`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save item visibility", "err");
    } finally {
      setSavingItemPath(null);
    }
  };

  const totalSectionsBundleDirty =
    dirtySections.length + (isTerminalMergeDirty ? 1 : 0) + (isSugSettingsDirty ? 1 : 0);

  const handleSaveVisibilityBundle = async () => {
    if (writeDisabled || totalSectionsBundleDirty === 0) return;
    setBundleSaving(true);
    try {
      const sectionItems = dirtySections.map((item) => ({
        section: item.section,
        enabled: item.enabled,
        displayMode: item.displayMode,
        hideMessage: Boolean(item.hideMessage),
        showAuthButtons: Boolean(item.showAuthButtons),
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

      const payload: Parameters<typeof api.adminSaveVisibilityBundle>[0] = {
        silent: silentSave,
        ...(sectionItems.length > 0 ? { sections: sectionItems } : {}),
        ...(isSugSettingsDirty ? { suggestionBoard: sugSettings } : {}),
        ...(isTerminalMergeDirty
          ? {
              packDisplay: {
                settings: {
                  mergeInstallTerminalLocks,
                  mergedInstallTerminalMessageZh:
                    mergedInstallTerminalZh.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
                  mergedInstallTerminalMessageEn:
                    mergedInstallTerminalEn.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
                  mergeInstallTerminalRoles: mergeRoles,
                  mergedInstallTerminalHideMessage: mergeHideMessage,
                  mergedInstallTerminalShowAuthButtons: mergeShowAuth,
                  mergedInstallTerminalRoleMessages: buildMergeRoleMessagesPatch()
                }
              }
            }
          : {})
      };

      const res = await api.adminSaveVisibilityBundle(payload);
      if (Array.isArray(res.sections)) {
        setSections(res.sections);
        setSavedSnapshots(snapshotAll(res.sections));
        setResetPendingMap({});
      }
      if (res.suggestionBoard) {
        setSugSettings(res.suggestionBoard);
        setSavedSugSnap(serializeSugSnap(res.suggestionBoard));
      }
      if (isTerminalMergeDirty) {
        const pd = res.packDisplaySettings;
        const nextEnabled = pd ? Boolean(pd.mergeInstallTerminalLocks) : mergeInstallTerminalLocks;
        const nextZh =
          pd?.mergedInstallTerminalMessageZh ||
          mergedInstallTerminalZh.trim() ||
          DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
        const nextEn =
          pd?.mergedInstallTerminalMessageEn ||
          mergedInstallTerminalEn.trim() ||
          DEFAULT_MERGED_INSTALL_TERMINAL_EN;
        const nextRoles: VisibilityRole[] = Array.isArray(pd?.mergeInstallTerminalRoles)
          ? pd.mergeInstallTerminalRoles
          : mergeRoles;
        const nextHide =
          pd?.mergedInstallTerminalHideMessage !== undefined
            ? Boolean(pd.mergedInstallTerminalHideMessage)
            : mergeHideMessage;
        const nextAuth =
          pd?.mergedInstallTerminalShowAuthButtons !== undefined
            ? Boolean(pd.mergedInstallTerminalShowAuthButtons)
            : mergeShowAuth;
        const nextMsgs: VisibilityRoleMessages =
          pd && pd.mergedInstallTerminalRoleMessages !== undefined
            ? pd.mergedInstallTerminalRoleMessages || {}
            : mergeRoleMessages;
        if (pd) {
          setMergeInstallTerminalLocks(nextEnabled);
          setMergedInstallTerminalZh(nextZh);
          setMergedInstallTerminalEn(nextEn);
          setMergeRoles(nextRoles);
          setMergeHideMessage(nextHide);
          setMergeShowAuth(nextAuth);
          setMergeRoleMessages(nextMsgs);
        }
        setSavedTerminalMergeSnap(
          serializeTerminalMergeSnap(nextEnabled, nextZh, nextEn, {
            roles: nextRoles,
            hide: nextHide,
            auth: nextAuth,
            msgs: nextMsgs
          })
        );
      }
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? silentSave
            ? "已靜默儲存全部可見度設定！"
            : "已儲存全部可見度設定！"
          : silentSave
            ? "Silently saved all visibility settings!"
            : "Saved all visibility settings!",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save visibility bundle", "err");
    } finally {
      setBundleSaving(false);
    }
  };

  const handleRevertVisibilityDraft = () => {
    void loadVisibility();
    onToast(lang === "zh" ? "已還原未儲存的可見度更改" : "Reverted unsaved visibility changes", "ok");
  };

  const handlePreviewDraftRole = () => {
    if (!onPreviewDraftVisibility) return;
    const role = draftPreviewRole;
    const draftMap = {} as VisibilityMap;
    for (const s of sections) {
      const visible = !s.enabled || (s.allowedRoles || []).includes(role);
      if (visible) {
        draftMap[s.section] = { visible: true };
      } else if (s.displayMode === "hidden") {
        draftMap[s.section] = { visible: false, displayMode: "hidden" };
      } else {
        const ov = s.roleMessages?.[role];
        const msgZh = ov?.messageZh?.trim() || s.messageZh;
        const msgEn = ov?.messageEn?.trim() || s.messageEn;
        draftMap[s.section] = {
          visible: false,
          displayMode: "notice",
          hideMessage: Boolean(s.hideMessage),
          showAuthButtons: Boolean(s.showAuthButtons),
          messageZh: msgZh,
          messageEn: msgEn
        };
      }
    }
    const roleLabel = lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en;
    onPreviewDraftVisibility(role, roleLabel, draftMap);
  };

  const totalDisplayDirtyCount = dirtyPackItems.length + (isDisplaySettingsDirty ? 1 : 0);

  useEffect(() => {
    const hasAnyDirty = totalSectionsBundleDirty > 0 || totalDisplayDirtyCount > 0;
    onDirtyChange?.(hasAnyDirty);
  }, [onDirtyChange, totalDisplayDirtyCount, totalSectionsBundleDirty]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const saveAllItemsButton = (
    <button
      type="button"
      className="btn btn-sm btn-primary btn-nowrap"
      disabled={savingDisplaySettings || writeDisabled || totalDisplayDirtyCount === 0}
      onClick={() => void handleSaveDisplaySettings()}
    >
      <CheckIcon size={13} />
      <span>
        {savingDisplaySettings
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
                : "Preview (Read-Only)"
              : lang === "zh"
                ? totalDisplayDirtyCount > 0
                  ? `一次儲存全部設定與已修改項目 (${totalDisplayDirtyCount})`
                  : "一次儲存全部設定與已修改項目"
                : totalDisplayDirtyCount > 0
                  ? `Save All Settings & Modified Items (${totalDisplayDirtyCount})`
                  : "Save All Settings & Modified Items"}
      </span>
    </button>
  );

  const batchButton = (
    <button
      type="button"
      className="btn btn-sm btn-primary btn-nowrap"
      disabled={writeDisabled || totalSectionsBundleDirty === 0 || bundleSaving}
      onClick={() => void handleSaveVisibilityBundle()}
    >
      <CheckIcon size={13} />
      <span>
        {bundleSaving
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
                : "Preview (Read-Only)"
              : lang === "zh"
                ? `儲存全部變更 (${totalSectionsBundleDirty})`
                : `Save All Changes (${totalSectionsBundleDirty})`}
      </span>
    </button>
  );

  return (
    <div className="stack-lg">
      {/* 1. Section-level Visibility Panel */}
      {showSections && (
        <VisibilitySectionsPanel
          lang={lang}
          isOwner={isOwner}
          isOffline={isOffline}
          writeDisabled={writeDisabled}
          mode={mode}
          loading={loading}
          sections={sections}
          editableSections={editableSections}
          availableRoles={availableRoles}
          assignableUsers={assignableUsers}
          userNameById={userNameById}
          memberPicker={memberPicker}
          expandedMap={expandedMap}
          dirtyKeySet={dirtyKeySet}
          allExpanded={allExpanded}
          savingKey={savingKey}
          bundleSaving={bundleSaving}
          silentSave={silentSave}
          setSilentSave={setSilentSave}
          draftPreviewRole={draftPreviewRole}
          setDraftPreviewRole={setDraftPreviewRole}
          totalSectionsBundleDirty={totalSectionsBundleDirty}
          activeOsTab={activeOsTab}
          setActiveOsTab={setActiveOsTab}
          copyTarget={copyTarget}
          setCopyTarget={setCopyTarget}
          isTerminalMergeDirty={isTerminalMergeDirty}
          savingTerminalMerge={savingTerminalMerge}
          mergeInstallTerminalLocks={mergeInstallTerminalLocks}
          setMergeInstallTerminalLocks={setMergeInstallTerminalLocks}
          mergeRoles={mergeRoles}
          setMergeRoles={setMergeRoles}
          mergeHideMessage={mergeHideMessage}
          setMergeHideMessage={setMergeHideMessage}
          mergeShowAuth={mergeShowAuth}
          setMergeShowAuth={setMergeShowAuth}
          mergedInstallTerminalZh={mergedInstallTerminalZh}
          setMergedInstallTerminalZh={setMergedInstallTerminalZh}
          mergedInstallTerminalEn={mergedInstallTerminalEn}
          setMergedInstallTerminalEn={setMergedInstallTerminalEn}
          mergeRoleMessages={mergeRoleMessages}
          setMergeRoleMessages={setMergeRoleMessages}
          updateMergeRoleMessage={updateMergeRoleMessage}
          handleSaveTerminalMerge={handleSaveTerminalMerge}
          sugSettings={sugSettings}
          setSugSettings={setSugSettings}
          isSugSettingsDirty={isSugSettingsDirty}
          savingSugSettings={savingSugSettings}
          handleSaveSuggestionSettings={handleSaveSuggestionSettings}
          batchButton={batchButton}
          toggleAllExpanded={toggleAllExpanded}
          loadVisibility={loadVisibility}
          setExpandedMap={setExpandedMap}
          setMemberPicker={setMemberPicker}
          setResetPendingMap={setResetPendingMap}
          patchLocal={patchLocal}
          toggleRole={toggleRole}
          addUserException={addUserException}
          removeUserException={removeUserException}
          updateRoleMessageField={updateRoleMessageField}
          handleResetMessages={handleResetMessages}
          handleCopyTerminalSettings={handleCopyTerminalSettings}
          handleSaveSection={handleSaveSection}
          handleRevertVisibilityDraft={handleRevertVisibilityDraft}
          handlePreviewDraftRole={handlePreviewDraftRole}
          onPreviewDraftVisibility={onPreviewDraftVisibility}
          onGoManageItems={onGoManageItems}
        />
      )}

      {/* 2. Unified Pack Items Management (Sorting, Categories, Inventory Actions & Per-Item Visibility) */}
      {showItems && (
        <PackItemsManagementPanel
          lang={lang}
          writeDisabled={writeDisabled}
          isDevMode={isDevMode}
          isDisplaySettingsDirty={isDisplaySettingsDirty}
          totalDisplayDirtyCount={totalDisplayDirtyCount}
          dirtyPackItems={dirtyPackItems}
          dirtyItemKeySet={dirtyItemKeySet}
          packItems={packItems}
          filteredPackItems={filteredPackItems}
          itemFilterKind={itemFilterKind}
          setItemFilterKind={setItemFilterKind}
          sortMode={sortMode}
          setSortMode={setSortMode}
          mergeAdjacentLocked={mergeAdjacentLocked}
          setMergeAdjacentLocked={setMergeAdjacentLocked}
          mergedTemplateZh={mergedTemplateZh}
          setMergedTemplateZh={setMergedTemplateZh}
          mergedTemplateEn={mergedTemplateEn}
          setMergedTemplateEn={setMergedTemplateEn}
          pinnedNoticeMods={pinnedNoticeMods}
          setPinnedNoticeMods={setPinnedNoticeMods}
          pinnedNoticeRps={pinnedNoticeRps}
          setPinnedNoticeRps={setPinnedNoticeRps}
          syncingSummaryTarget={syncingSummaryTarget}
          handleSyncLatestSummary={handleSyncLatestSummary}
          categories={categories}
          newCatZh={newCatZh}
          setNewCatZh={setNewCatZh}
          newCatEn={newCatEn}
          setNewCatEn={setNewCatEn}
          addCategory={addCategory}
          renameCategory={renameCategory}
          moveCategoryOrder={moveCategoryOrder}
          removeCategory={removeCategory}
          handleAutoInferCategories={handleAutoInferCategories}
          backfillingDesc={backfillingDesc}
          backfillProgress={backfillProgress}
          onBackfillMissingDescriptions={onBackfillMissingDescriptions}
          onStopBackfill={onStopBackfill}
          selectedRemoveCount={selectedRemoveCount}
          selectedRemovePaths={selectedRemovePaths}
          onToggleRemovePath={onToggleRemovePath}
          onBatchRemove={onBatchRemove}
          onEditDesc={onEditDesc}
          onMoveRpMode={onMoveRpMode}
          onDirectRemoveItem={onDirectRemoveItem}
          saveAllItemsButton={saveAllItemsButton}
          availableRoles={availableRoles}
          assignableUsers={assignableUsers}
          userNameById={userNameById}
          modByPath={modByPath}
          rpByPath={rpByPath}
          itemMemberPicker={itemMemberPicker}
          setItemMemberPicker={setItemMemberPicker}
          setItemResetPending={setItemResetPending}
          savingItemPath={savingItemPath}
          patchPackItemLocal={patchPackItemLocal}
          handleSavePackItem={handleSavePackItem}
          dragPath={dragPath}
          dragOffsetY={dragOffsetY}
          dropTarget={dropTarget}
          sortAnnouncement={sortAnnouncement}
          itemRowRefs={itemRowRefs}
          moveItemOrder={moveItemOrder}
          handleDragHandlePointerDown={handleDragHandlePointerDown}
          handleDragHandlePointerMove={handleDragHandlePointerMove}
          handleDragHandlePointerUp={handleDragHandlePointerUp}
          handleDragHandlePointerCancel={handleDragHandlePointerCancel}
          handleDragHandleKeyDown={handleDragHandleKeyDown}
        />
      )}
    </div>
  );
}
