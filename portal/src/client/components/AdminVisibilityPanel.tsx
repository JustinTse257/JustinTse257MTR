import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminPackItemVisibilityEntry,
  AdminVisibilityItem,
  HighlightTone,
  ItemHighlightBadge,
  Lang,
  PackCategory,
  PackInventory,
  PackModItem,
  PackResourcePackItem,
  PackSortMode,
  PinnedNoticeBanner,
  PublicUser,
  SuggestionBoardSettings,
  VisibilityDisplayMode,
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
  DEFAULT_SUGGESTION_BLOCKED_EN,
  DEFAULT_SUGGESTION_BLOCKED_ZH,
  DEFAULT_SUGGESTION_BOARD_SETTINGS,
  DEFAULT_VISIBILITY_MESSAGES,
  HIGHLIGHT_PRESETS
} from "../../shared/visibilityDefaults";
import { api } from "../api";
import { suggestModCategoryId } from "../zipInspect";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EditIcon,
  LockIcon,
  RefreshIcon,
  ShieldIcon,
  SlidersIcon,
  TrashIcon
} from "./Icons";

interface AdminVisibilityPanelProps {
  lang: Lang;
  isOwner: boolean;
  users: PublicUser[];
  isOffline?: boolean;
  isPreviewing?: boolean;
  onlineSyncVersion?: number;
  mode?: "all" | "sections_only" | "items_only";
  onGoManageItems?: () => void;
  onPreviewDraftVisibility?: (role: string, label: string, draftMap: VisibilityMap) => void;
  pack?: PackInventory | null;
  isDevMode?: boolean;
  selectedRemovePaths?: Record<string, boolean>;
  onToggleRemovePath?: (path: string, checked: boolean) => void;
  onBatchRemove?: () => void;
  onDirectRemoveItem?: (item: {
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
  }) => void;
  onEditDesc?: (target: {
    path: string;
    name: string;
    filename: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
    rpMode?: "auto" | "optional";
    modrinthProjectId?: string;
    modrinthVersionId?: string;
    descriptionZh?: string;
    descriptionEn?: string;
    optional?: boolean;
    optionalDefault?: boolean;
    optionalDescription?: string;
  }) => void;
  onEditOptional?: (target: {
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
    optional?: boolean;
    optionalDefault?: boolean;
    optionalDescription?: string;
  }) => void;
  onMoveRpMode?: (rp: PackResourcePackItem) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onVisibilityChanged: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const SECTION_META: Record<
  VisibilitySectionKey,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  site_maintenance: {
    zh: "全站維護模式",
    en: "Site-Wide Maintenance",
    descZh: "保留登入／註冊入口，其餘受控頁面與資料同步啟用遮蓋",
    descEn: "Keeps sign-in / registration available while masking all controlled pages & APIs"
  },
  server_connection: {
    zh: "首頁伺服器連線位址卡",
    en: "Server Connection Card",
    descZh: "控制首頁伺服器位址卡與即時連線資料顯示權限",
    descEn: "Controls the Server Connection card on Home and server connection info"
  },
  install_sync: {
    zh: "首頁一鍵同步指令卡（整體）",
    en: "One-Line Sync Card (Whole)",
    descZh: "控制整個一鍵同步區塊（含版本標籤與安裝指令）",
    descEn: "Controls the entire One-Line Sync section including version header and commands"
  },
  install_sync_windows: {
    zh: "Windows PowerShell 指令框",
    en: "Windows PowerShell Command Box",
    descZh: "獨立控制 Windows PowerShell 安裝指令框（保留 macOS／Linux 框）",
    descEn: "Independently masks the Windows box while keeping macOS and Linux boxes"
  },
  install_sync_macos: {
    zh: "macOS 終端機指令框",
    en: "macOS Terminal Command Box",
    descZh: "獨立控制 macOS 終端機安裝指令框（保留 Windows／Linux 框）",
    descEn: "Independently masks the macOS terminal box while keeping Windows and Linux boxes"
  },
  install_sync_linux: {
    zh: "Linux 終端機指令框",
    en: "Linux Terminal Command Box",
    descZh: "獨立控制 Linux 終端機安裝指令框（保留 Windows／macOS 框）",
    descEn: "Independently masks the Linux terminal box while keeping Windows and macOS boxes"
  },
  mods: {
    zh: "模組清單頁",
    en: "Mods Inventory",
    descZh: "控制模組清單分頁與模組資料回傳",
    descEn: "Controls the Mods inventory tab and mods payload"
  },
  resourcepacks: {
    zh: "資源包清單頁",
    en: "Resource Packs Inventory",
    descZh: "控制資源包清單分頁與資源包資料回傳",
    descEn: "Controls the Resource Packs tab and resource packs payload"
  },
  suggestions: {
    zh: "建議板頁",
    en: "Suggestions Board",
    descZh: "控制建議板導覽列入口、頁面與提交功能",
    descEn: "Controls the Suggestions navigation tab, page, and submissions"
  }
};

const ROLE_LABELS: Record<VisibilityRole, { zh: string; en: string; shortZh: string; shortEn: string }> = {
  admin: { zh: "管理員", en: "Admin", shortZh: "管理員", shortEn: "Admin" },
  approved: { zh: "已批核會員", en: "Approved Member", shortZh: "已批核", shortEn: "Approved" },
  pending: { zh: "待批核會員", en: "Pending Member", shortZh: "待批核", shortEn: "Pending" },
  guest: { zh: "未登入訪客", en: "Guest", shortZh: "訪客", shortEn: "Guest" }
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
    | "enabled"
    | "displayMode"
    | "hideMessage"
    | "showAuthButtons"
    | "messageZh"
    | "messageEn"
    | "allowedRoles"
    | "allowUserIds"
    | "denyUserIds"
    | "roleMessages"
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
    hideMessage: Boolean(item.hideMessage),
    showAuthButtons: Boolean(item.showAuthButtons),
    messageZh: item.messageZh.trim(),
    messageEn: item.messageEn.trim(),
    allowedRoles: [...(item.allowedRoles || [])].filter((r) => roles.includes(r)).sort(),
    allowUserIds: [...(item.allowUserIds || [])].sort(),
    denyUserIds: [...(item.denyUserIds || [])].sort(),
    roleMessages: rm
  });
}

export function normalizeHighlightForDirtyCheck(
  highlight?: ItemHighlightBadge | null
): {
  enabled: true;
  tone: HighlightTone;
  labelZh: string;
  labelEn: string;
  expireDays: number;
} | null {
  if (!highlight || !highlight.enabled) return null;
  return {
    enabled: true,
    tone: highlight.tone || "info",
    labelZh: highlight.labelZh?.trim() || "",
    labelEn: highlight.labelEn?.trim() || "",
    expireDays: highlight.expireDays || 0
  };
}

export function serializePackItemComparable(
  item: AdminPackItemVisibilityEntry,
  roles: readonly VisibilityRole[]
): string {
  const base = serializeRuleComparable(item, roles);
  const hl = normalizeHighlightForDirtyCheck(item.highlight);
  return JSON.stringify({
    base,
    categoryId: item.categoryId || "",
    highlight: hl
  });
}

export function inferCategoryForPackItem(
  entry: Pick<AdminPackItemVisibilityEntry, "path" | "name" | "kind" | "side">,
  meta: {
    filename?: string;
    slug?: string;
    descriptionZh?: string;
    descriptionEn?: string;
  } | null | undefined,
  categories: readonly PackCategory[]
): string | undefined {
  const validIds = new Set(categories.map((c) => c.id));
  const pickValid = (id: string | undefined) => (id && validIds.has(id) ? id : undefined);

  const combinedText = [
    entry.name,
    entry.path,
    meta?.filename || "",
    meta?.slug || "",
    meta?.descriptionZh || "",
    meta?.descriptionEn || ""
  ]
    .join(" ")
    .toLowerCase();

  if (entry.kind === "mod") {
    const inferred = suggestModCategoryId({
      modId: meta?.slug || entry.path,
      name: `${entry.name} ${meta?.descriptionZh || ""} ${meta?.descriptionEn || ""}`.trim(),
      environment: entry.side === "client" ? "client" : entry.side === "server" ? "server" : "*"
    });
    const valid = pickValid(inferred);
    if (valid) return valid;
    if (entry.side === "client") {
      return pickValid("performance") || pickValid("utility");
    }
    return pickValid("utility");
  }

  // Resource pack heuristics matching DEFAULT_PACK_CATEGORIES
  if (/(train|vehicle|sp1900|k-train|c-train|q-train|m-train|r-train|lrv|light\s*rail|bus|ferry|列車|載具|輕鐵|巴士)/i.test(combinedText)) {
    return pickValid("mtr-vehicles") || pickValid("mtr-core");
  }
  if (/(sign|station|decor|billboard|pisp|announcement|mtr|rail|metro|港鐵|車站|站牌|裝飾|報站|路線)/i.test(combinedText)) {
    return pickValid("mtr-decor") || pickValid("mtr-core");
  }
  if (/(shader|iris|sodium|fps|optim|performance|優化|光影)/i.test(combinedText)) {
    return pickValid("performance") || pickValid("general-pack");
  }
  return pickValid("general-pack") || pickValid("utility");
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
        : item.hideMessage
          ? lang === "zh"
            ? "空白鎖定"
            : "Blank lock"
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
  onEditOptional,
  onMoveRpMode,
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
    sourceKey: "install_sync_macos" | "install_sync_windows" | "install_sync_linux",
    targetKey: "install_sync_macos" | "install_sync_windows" | "install_sync_linux"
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
      if (writeDisabled) return;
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
    [writeDisabled, filteredPackItems, itemFilterKind, announceOrderPosition]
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
            {(() => {
            const renderCard = (item: (typeof sections)[number]) => {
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
                          {item.enabled ? (lang === "zh" ? "已啟用遮蓋" : "Masking On") : lang === "zh" ? "正常公開" : "Public"}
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
                        <fieldset className="vis-fieldset" disabled={writeDisabled}>
                        <div className="vis-enable-row vis-enable-row-stack">
                          <label className="vis-switch-label">
                            <span className="muted-sm">{lang === "zh" ? "啟用權限遮蓋" : "Enable Access Mask"}</span>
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
                          {item.section === "server_connection" && (
                            <p className="vis-ip-hint">
                              {lang === "zh"
                                ? "關閉遮蓋將向訪客公開伺服器 IP"
                                : "Turning off masking exposes the server IP to guests."}
                            </p>
                          )}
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
                        {item.displayMode === "notice" && !item.hideMessage && (
                          <>
                            <div className="field-grid-2">
                              <div className="field">
                                <label htmlFor={`vis-zh-${item.section}`}>
                                  {lang === "zh" ? "預設中文提示文字" : "Default Chinese Notice"}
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
                                  {lang === "zh" ? "預設英文提示文字" : "Default English Notice"}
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
                          </>
                        )}
                        </fieldset>
                      </div>
                    </details>
                    <details className="vis-sub-accordion vis-advanced-accordion">
                      <summary className="vis-sub-summary">
                        <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                        <span>{lang === "zh" ? "進階設定" : "Advanced Settings"}</span>
                        {(allowIds.length + denyIds.length > 0 || overrideCount > 0) && (
                          <span className="badge badge-neutral">
                            {lang === "zh" ? "已自訂" : "Customized"}
                          </span>
                        )}
                      </summary>
                      <div className="vis-sub-body stack-sm">
                        <fieldset className="vis-fieldset" disabled={writeDisabled}>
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
                            <div className="field">
                              <span>{lang === "zh" ? "鎖定卡樣式" : "Lock Card Style"}</span>
                            <label className="checkbox-row vis-hide-msg-toggle">
                              <input
                                type="checkbox"
                                checked={Boolean(item.hideMessage)}
                                onChange={(e) => {
                                  setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                                  patchLocal(item.section, (cur) => ({
                                    ...cur,
                                    hideMessage: e.target.checked
                                  }));
                                }}
                              />
                              <span>
                                {lang === "zh"
                                  ? "隱藏提示文字，僅顯示鎖頭與模糊遮罩"
                                  : "Hide notice text (show lock icon & blur mask only)"}
                              </span>
                            </label>
                            <label className="checkbox-row vis-hide-msg-toggle">
                              <input
                                type="checkbox"
                                checked={Boolean(item.showAuthButtons)}
                                onChange={(e) =>
                                  patchLocal(item.section, (cur) => ({
                                    ...cur,
                                    showAuthButtons: e.target.checked
                                  }))
                                }
                              />
                              <span>
                                {lang === "zh"
                                  ? "對未登入訪客顯示登入／註冊按鈕"
                                  : "Show Sign In / Register buttons to guests"}
                              </span>
                            </label>
                            </div>
                            {!item.hideMessage && (
                              <div className="field">
                                <span>{lang === "zh" ? "按身份組覆寫提示文字" : "Per-Role Notice Overrides"}</span>

                                <div className="vis-override-head">
                                  <span className="muted-xs">
                                    {lang === "zh"
                                      ? "留空即自動繼承預設提示文字；系統絕不向其他身份組洩漏設定。"
                                      : "Leave blank to inherit the default notice. Other roles never receive these overrides."}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ghost btn-nowrap"
                                    onClick={() => handleResetMessages(item.section)}
                                  >
                                    <RefreshIcon size={12} />
                                    <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
                                  </button>
                                </div>

                                <RoleMessageTabs
                                  lang={lang}
                                  roles={availableRoles}
                                  idPrefix={`vis-role-${item.section}`}
                                  getOverride={(role) => item.roleMessages?.[role]}
                                  onChange={(role, field, value) => updateRoleMessageField(item.section, role, field, value)}
                                  inheritZh={item.messageZh || defMsg.zh}
                                  inheritEn={item.messageEn || defMsg.en}
                                />
                              </div>
                            )}
                          </>
                        )}
                        </fieldset>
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
                        disabled={writeDisabled || savingKey === item.section || !isDirty}
                        onClick={() => void handleSaveSection(item)}
                      >
                        <CheckIcon size={13} />
                        <span>
                          {savingKey === item.section
                            ? lang === "zh"
                              ? "儲存中..."
                              : "Saving..."
                            : lang === "zh"
                              ? "儲存此版塊"
                              : "Save Section"}
                        </span>
                      </button>
                    </div>
                  </div>
                </details>
              );
            };

        const mergeCardNode = (
        <div
          className={`vis-terminal-merge-card stack-sm ${isTerminalMergeDirty ? "vis-admin-card-dirty" : ""}`}
          aria-labelledby="vis-terminal-merge-heading"
        >
          <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
            <div className="min-w-0">
              <div className="row-gap wrap-row">
                <strong id="vis-terminal-merge-heading">
                  {lang === "zh" ? "三系統終端機指令框合併鎖定卡" : "Merge Triple-OS Install Terminal Lock Cards"}
                </strong>
                {isTerminalMergeDirty && (
                  <span className="badge badge-warn-subtle vis-dirty-badge">
                    {lang === "zh" ? "未儲存" : "Unsaved"}
                  </span>
                )}
              </div>
              <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
                {lang === "zh"
                  ? "當 Windows、macOS 與 Linux 三個終端機指令框同時處於「提示鎖定」狀態時，按所勾選身份組合併為單張磨砂鎖定卡；未勾選的身份組維持各系統獨立鎖定卡。"
                  : "When Windows, macOS and Linux terminal boxes are all Notice-Locked, merge them into one frosted card for the checked roles. Unchecked roles keep one lock card per OS."}
              </p>
            </div>
            <label className="checkbox-row btn-nowrap">
              <input
                type="checkbox"
                checked={mergeInstallTerminalLocks}
                disabled={writeDisabled}
                onChange={(e) => setMergeInstallTerminalLocks(e.target.checked)}
              />
              <span>{lang === "zh" ? "三格同時鎖定時合併為單張鎖定卡" : "Merge when all three are locked"}</span>
            </label>
          </div>

          {mergeInstallTerminalLocks && (
            <fieldset className="vis-fieldset" disabled={writeDisabled}>
              <div className="field">
                <span>{lang === "zh" ? "套用合併的身份組" : "Roles that get the merged card"}</span>
                <div className="vis-role-chips">
                  {availableRoles.map((role) => (
                    <label key={role} className="toggle-pill toggle-pill-xs">
                      <input
                        type="checkbox"
                        checked={mergeRoles.includes(role)}
                        onChange={() =>
                          setMergeRoles((prev) =>
                            prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
                          )
                        }
                      />
                      <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="checkbox-row vis-hide-msg-toggle">
                <input
                  type="checkbox"
                  checked={mergeHideMessage}
                  onChange={(e) => setMergeHideMessage(e.target.checked)}
                />
                <span>
                  {lang === "zh"
                    ? "隱藏提示文字，僅顯示鎖頭與模糊遮罩"
                    : "Hide notice text (show lock icon & blur mask only)"}
                </span>
              </label>
              <label className="checkbox-row vis-hide-msg-toggle">
                <input
                  type="checkbox"
                  checked={mergeShowAuth}
                  onChange={(e) => setMergeShowAuth(e.target.checked)}
                />
                <span>
                  {lang === "zh" ? "對未登入訪客顯示登入／註冊按鈕" : "Show Sign In / Register buttons to guests"}
                </span>
              </label>

              {!mergeHideMessage && (
                <>
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor="vis-merged-term-zh">
                        {lang === "zh" ? "合併鎖定中文提示文字" : "Merged Lock Notice (ZH)"}
                      </label>
                      <input
                        id="vis-merged-term-zh"
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={mergedInstallTerminalZh}
                        onChange={(e) => setMergedInstallTerminalZh(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="vis-merged-term-en">
                        {lang === "zh" ? "合併鎖定英文提示文字" : "Merged Lock Notice (EN)"}
                      </label>
                      <input
                        id="vis-merged-term-en"
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={mergedInstallTerminalEn}
                        onChange={(e) => setMergedInstallTerminalEn(e.target.value)}
                      />
                    </div>
                  </div>

                  <details className="vis-sub-accordion vis-advanced-accordion">
                    <summary className="vis-sub-summary">
                      <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                      <span>{lang === "zh" ? "進階：按身份組覆寫提示文字" : "Advanced: Per-Role Notice Overrides"}</span>
                    </summary>
                    <div className="vis-sub-body stack-sm">
                      <RoleMessageTabs
                        lang={lang}
                        roles={availableRoles}
                        idPrefix="vis-merged-role"
                        getOverride={(role) => mergeRoleMessages[role]}
                        onChange={updateMergeRoleMessage}
                        inheritZh={mergedInstallTerminalZh}
                        inheritEn={mergedInstallTerminalEn}
                      />
                    </div>
                  </details>
                </>
              )}
            </fieldset>
          )}

          <div className="vis-admin-footer">
            <button
              type="button"
              className="btn btn-xs btn-ghost btn-nowrap"
              disabled={writeDisabled}
              onClick={() => {
                setMergedInstallTerminalZh(DEFAULT_MERGED_INSTALL_TERMINAL_ZH);
                setMergedInstallTerminalEn(DEFAULT_MERGED_INSTALL_TERMINAL_EN);
                setMergeRoleMessages({});
              }}
            >
              <RefreshIcon size={12} />
              <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary btn-nowrap"
              disabled={writeDisabled || savingTerminalMerge || !isTerminalMergeDirty}
              onClick={() => void handleSaveTerminalMerge()}
            >
              <CheckIcon size={13} />
              <span>
                {savingTerminalMerge
                  ? lang === "zh"
                    ? "儲存中..."
                    : "Saving..."
                  : lang === "zh"
                    ? "儲存合併設定"
                    : "Save Merge Settings"}
              </span>
            </button>
          </div>
        </div>
        );

        const sugCardNode = (
        <div
          className={`vis-suggestion-settings-card stack-sm ${isSugSettingsDirty ? "vis-admin-card-dirty" : ""}`}
          aria-labelledby="vis-sug-settings-heading"
        >
          <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
            <div className="min-w-0">
              <div className="row-gap wrap-row">
                <strong id="vis-sug-settings-heading">
                  {lang === "zh" ? "建議板互動規則" : "Suggestions Board Interaction Rules"}
                </strong>
                {isSugSettingsDirty && (
                  <span className="badge badge-warn-subtle vis-dirty-badge">
                    {lang === "zh" ? "未儲存" : "Unsaved"}
                  </span>
                )}
              </div>
              <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
                {lang === "zh"
                  ? "控制哪些角色可提交建議，以及向哪些角色隱藏提交人名稱（未登入訪客不可提交）。"
                  : "Control who can submit suggestions and which roles see anonymized submitter names (guests cannot submit)."}
              </p>
            </div>
          </div>

          <fieldset className="vis-fieldset" disabled={writeDisabled}>
            <div className="field-grid-2">
              <div className="field">
                <span>{lang === "zh" ? "允許提交建議" : "Allowed to Submit"}</span>
                <div className="vis-role-chips">
                  {(["approved", "pending"] as const).map((role) => {
                    const checked = sugSettings.allowSubmitRoles.includes(role);
                    return (
                      <label key={role} className="toggle-pill toggle-pill-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSugSettings((prev) => {
                              const next = new Set(prev.allowSubmitRoles);
                              if (next.has(role)) next.delete(role);
                              else next.add(role);
                              return { ...prev, allowSubmitRoles: Array.from(next) };
                            })
                          }
                        />
                        <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="field">
                <span>{lang === "zh" ? "隱藏提交人名稱（匿名顯示）" : "Hide Submitter Names For"}</span>
                <div className="vis-role-chips">
                  {(["guest", "pending", "approved"] as const).map((role) => {
                    const checked = sugSettings.anonymizeRoles.includes(role);
                    return (
                      <label key={role} className="toggle-pill toggle-pill-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSugSettings((prev) => {
                              const next = new Set(prev.anonymizeRoles);
                              if (next.has(role)) next.delete(role);
                              else next.add(role);
                              return { ...prev, anonymizeRoles: Array.from(next) };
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

            <div className="field-grid-2">
              <div className="field">
                <label htmlFor="sug-blocked-zh" className="muted-xs">
                  {lang === "zh" ? "不可提交時提示文字（中文）" : "Blocked Prompt (ZH)"}
                </label>
                <input
                  id="sug-blocked-zh"
                  type="text"
                  className="input input-sm"
                  maxLength={240}
                  value={sugSettings.blockedMessageZh}
                  onChange={(e) => setSugSettings((prev) => ({ ...prev, blockedMessageZh: e.target.value }))}
                />
              </div>
              <div className="field">
                <label htmlFor="sug-blocked-en" className="muted-xs">
                  {lang === "zh" ? "不可提交時提示文字（英文）" : "Blocked Prompt (EN)"}
                </label>
                <input
                  id="sug-blocked-en"
                  type="text"
                  className="input input-sm"
                  maxLength={240}
                  value={sugSettings.blockedMessageEn}
                  onChange={(e) => setSugSettings((prev) => ({ ...prev, blockedMessageEn: e.target.value }))}
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sugSettings.blockedShowAuthButtons}
                onChange={(e) =>
                  setSugSettings((prev) => ({ ...prev, blockedShowAuthButtons: e.target.checked }))
                }
              />
              <span>
                {lang === "zh"
                  ? "未登入時於提示卡片顯示「登入／註冊」按鈕"
                  : "Show Sign In / Register buttons to guests"}
              </span>
            </label>
          </fieldset>

          <div className="vis-admin-footer">
            <button
              type="button"
              className="btn btn-xs btn-ghost btn-nowrap"
              disabled={writeDisabled}
              onClick={() =>
                setSugSettings((prev) => ({
                  ...prev,
                  blockedMessageZh: DEFAULT_SUGGESTION_BLOCKED_ZH,
                  blockedMessageEn: DEFAULT_SUGGESTION_BLOCKED_EN
                }))
              }
            >
              <RefreshIcon size={12} />
              <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary btn-nowrap"
              disabled={writeDisabled || savingSugSettings || !isSugSettingsDirty}
              onClick={() => void handleSaveSuggestionSettings()}
            >
              <CheckIcon size={13} />
              <span>
                {savingSugSettings
                  ? lang === "zh"
                    ? "儲存中..."
                    : "Saving..."
                  : lang === "zh"
                    ? "儲存建議板規則"
                    : "Save Board Rules"}
              </span>
            </button>
          </div>
        </div>
        );

        const byKey = (k: VisibilitySectionKey) => sections.find((s) => s.section === k);
        const osKeys = ["install_sync_windows", "install_sync_macos", "install_sync_linux"] as const;
        const osNames: Record<(typeof osKeys)[number], string> = {
          install_sync_windows: "Windows",
          install_sync_macos: "macOS",
          install_sync_linux: "Linux"
        };
        const osItems = osKeys.map((k) => byKey(k)).filter((x): x is NonNullable<typeof x> => Boolean(x));
        const activeOsKey = osItems.some((s) => s.section === activeOsTab) ? activeOsTab : osItems[0]?.section;
        const activeOsItem = osItems.find((s) => s.section === activeOsKey);
        const copyOthers = osKeys.filter((k) => k !== activeOsKey && byKey(k) && !byKey(k)!.readOnly);
        const validCopyTarget = copyOthers.includes(copyTarget as (typeof osKeys)[number]) ? copyTarget : "all_others";

        const osTabsNode =
          osItems.length > 0 ? (
            <div className="vis-os-tabs-wrap stack-sm">
              <div className="vis-pill-tabs" role="tablist" aria-label={lang === "zh" ? "分系統終端機設定" : "Per-OS terminal settings"}>
                {osItems.map((s) => {
                  const k = s.section as (typeof osKeys)[number];
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={k === activeOsKey}
                      className={`vis-pill-tab ${k === activeOsKey ? "vis-pill-tab-active" : ""}`}
                      onClick={() => setActiveOsTab(k)}
                    >
                      <span>{osNames[k]}</span>
                      {dirtyKeySet.has(k) && <span className="role-tab-dot" aria-label={lang === "zh" ? "未儲存" : "Unsaved"} />}
                    </button>
                  );
                })}
              </div>
              {activeOsItem && renderCard(activeOsItem)}
              {activeOsItem && !activeOsItem.readOnly && copyOthers.length > 0 && (
                <div className="vis-copy-os-row">
                  <select
                    className="input input-sm vis-copy-os-select"
                    value={validCopyTarget}
                    disabled={writeDisabled}
                    aria-label={lang === "zh" ? "複製目標系統" : "Copy target OS"}
                    onChange={(e) => setCopyTarget(e.target.value)}
                  >
                    {copyOthers.length > 1 && (
                      <option value="all_others">
                        {lang === "zh" ? "一鍵複製至其餘兩個系統" : "Copy to the other two OSes"}
                      </option>
                    )}
                    {copyOthers.map((k) => (
                      <option key={k} value={k}>
                        {lang === "zh" ? `複製設定至 ${osNames[k]}` : `Copy to ${osNames[k]}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary btn-nowrap"
                    disabled={writeDisabled}
                    onClick={() => {
                      const src = activeOsItem.section as (typeof osKeys)[number];
                      const targets = validCopyTarget === "all_others" ? copyOthers : [validCopyTarget as (typeof osKeys)[number]];
                      targets.forEach((tk) => handleCopyTerminalSettings(src, tk));
                    }}
                  >
                    <CopyIcon size={12} />
                    <span>{lang === "zh" ? "複製設定" : "Copy Settings"}</span>
                  </button>
                </div>
              )}
              {mergeCardNode}
            </div>
          ) : (
            mergeCardNode
          );

        const parentOrder: VisibilitySectionKey[] = [
          "site_maintenance",
          "server_connection",
          "install_sync",
          "mods",
          "resourcepacks",
          "suggestions"
        ];
        const shownKeys = new Set<string>(osKeys);
        const parentNodes = parentOrder.map((key) => {
          const parent = byKey(key);
          if (!parent) return null;
          shownKeys.add(key);
          const children = key === "install_sync" ? osTabsNode : key === "suggestions" ? sugCardNode : null;
          return (
            <div key={key} className="vis-parent-group">
              {renderCard(parent)}
              {children && <div className="vis-parent-children">{children}</div>}
            </div>
          );
        });
        const restNodes = sections.filter((s) => !shownKeys.has(s.section)).map((s) => renderCard(s));
        return (
          <>
            {parentNodes}
            {restNodes}
          </>
        );
      })()}
          </div>
        )}

        {/* Single Sticky Bottom Action Bar: Save Bundle + Revert + Silent Save + Unsaved Draft Preview */}
        {editableSections.length > 0 && (
          <div className="vis-sticky-action-bar" role="region" aria-label={lang === "zh" ? "可見度儲存列" : "Visibility save bar"}>
            <div className="vis-sticky-left">
              <span className="muted-sm">
                {totalSectionsBundleDirty > 0
                  ? lang === "zh"
                    ? `尚有 ${totalSectionsBundleDirty} 項未儲存變更`
                    : `${totalSectionsBundleDirty} unsaved change(s)`
                  : lang === "zh"
                    ? "所有可見度設定已同步"
                    : "All visibility settings saved"}
              </span>
              <label className="check-inline muted-xs">
                <input
                  type="checkbox"
                  checked={silentSave}
                  disabled={writeDisabled}
                  onChange={(e) => setSilentSave(e.target.checked)}
                />
                <span>{lang === "zh" ? "靜默儲存（不發送通知）" : "Silent save (no notification)"}</span>
              </label>
            </div>
            <div className="row-gap wrap-row">
              {isOwner && onPreviewDraftVisibility && (
                <div className="row-gap">
                  <select
                    className="input input-xs"
                    aria-label={lang === "zh" ? "草稿預覽角色" : "Draft preview role"}
                    value={draftPreviewRole}
                    onChange={(e) => setDraftPreviewRole(e.target.value as VisibilityRole)}
                  >
                    {availableRoles.map((r) => (
                      <option key={r} value={r}>
                        {lang === "zh" ? ROLE_LABELS[r].zh : ROLE_LABELS[r].en}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    onClick={handlePreviewDraftRole}
                  >
                    <span>{lang === "zh" ? "預覽草稿" : "Preview Draft"}</span>
                  </button>
                </div>
              )}
              {totalSectionsBundleDirty > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  disabled={bundleSaving}
                  onClick={handleRevertVisibilityDraft}
                >
                  <RefreshIcon size={13} />
                  <span>{lang === "zh" ? "還原變更" : "Revert"}</span>
                </button>
              )}
              {batchButton}
            </div>
          </div>
        )}

      </section>
      )}

      {mode === "sections_only" && onGoManageItems && (
        <section className="card row-between wrap-row" style={{ gap: "0.75rem" }}>
          <div className="min-w-0">
            <strong>
              {lang === "zh" ? "個別模組／資源包遮蓋、類別與排序已整合" : "Item Masking, Categories & Sorting Merged"}
            </strong>
            <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
              {lang === "zh"
                ? "請前往「整合包項目管理」分頁，於單一列表統一調整排序、批次刪除、用途描述、類別標籤與個別可見度。"
                : "Go to Pack Items Management to configure sorting, batch removal, descriptions, categories, and per-item visibility in one place."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary btn-nowrap"
            onClick={onGoManageItems}
          >
            <span>{lang === "zh" ? "前往整合包項目管理 →" : "Open Pack Items →"}</span>
          </button>
        </section>
      )}

      {/* 2. Unified Pack Items Management (Sorting, Categories, Inventory Actions & Per-Item Visibility) */}
      {showItems && (
      <section
        className={`card stack-md ${isDisplaySettingsDirty ? "vis-admin-card-dirty" : ""}`}
        aria-labelledby="vis-items-heading"
      >
        <div className="section-toolbar">
          <div className="row-gap wrap-row">
            <h2 id="vis-items-heading" className="section-title icon-heading">
              <LockIcon size={16} />
              <span>
                {lang === "zh"
                  ? "整合包項目管理（排序／類別／遮蓋）"
                  : "Pack Items Management (Sort / Categories / Mask)"}
              </span>
            </h2>
            {isDisplaySettingsDirty && (
              <span className="badge badge-warn-subtle vis-dirty-badge">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          <div className="row-gap wrap-row">
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-nowrap"
              disabled={writeDisabled || packItems.length === 0}
              onClick={handleAutoInferCategories}
              title={
                lang === "zh"
                  ? "依據現有項目的元資料與名稱自動填入建議類別（不立即強制寫入，微調後按儲存生效）"
                  : "Auto-fill suggested categories from item metadata/names (does not persist until you click Save)"
              }
            >
              <SlidersIcon size={13} />
              <span>{lang === "zh" ? "自動推測現有項目類別" : "Auto-Infer Categories"}</span>
            </button>
            {onBatchRemove && selectedRemoveCount > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger btn-nowrap"
                disabled={writeDisabled}
                onClick={onBatchRemove}
              >
                <TrashIcon size={13} />
                <span>
                  {lang === "zh"
                    ? `批次刪除 (${selectedRemoveCount})`
                    : `Remove Selected (${selectedRemoveCount})`}
                </span>
              </button>
            )}
            {saveAllItemsButton}
          </div>
        </div>

        <fieldset className="vis-fieldset" disabled={writeDisabled}>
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
                {lang === "zh" ? "預設（必裝 → 可選 → 伺服器端 → 鎖定）" : "Default (Required → Optional → Server → Locked)"}
              </option>
              <option value="category">
                {lang === "zh" ? "按類別分組排列（未分類歸尾）" : "Group by Category (Uncategorized last)"}
              </option>
              <option value="name_asc">{lang === "zh" ? "名稱 A–Z（鎖定置尾防洩漏）" : "Name A–Z (Locked at end)"}</option>
              <option value="custom">
                {lang === "zh" ? "自訂排序（拖曳 ≡／上移／下移／置頂）" : "Custom Order (Drag ≡ / Up / Down / Top)"}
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
                <div className="tpl-input-row">
                  <input
                    id="merged-tpl-zh"
                    type="text"
                    className="input input-sm"
                    maxLength={120}
                    value={mergedTemplateZh}
                    onChange={(e) => setMergedTemplateZh(e.target.value)}
                    placeholder={lang === "zh" ? "{count} 個籌備中項目" : "Chinese template"}
                  />
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary btn-nowrap"
                    onClick={() =>
                      setMergedTemplateZh((prev) => (prev.includes("{count}") ? prev : `${prev}{count}`))
                    }
                  >
                    + {lang === "zh" ? "插入數量" : "Insert Count"}
                  </button>
                </div>
                <p className="tpl-preview-line">
                  {lang === "zh" ? "預覽：" : "Preview: "}
                  {(mergedTemplateZh.trim() || "{count} 個籌備中項目").replaceAll("{count}", "3")}
                </p>
              </div>
              <div className="field">
                <label htmlFor="merged-tpl-en" className="muted-xs">
                  {lang === "zh" ? "英文模板" : "English Template"}
                </label>
                <div className="tpl-input-row">
                  <input
                    id="merged-tpl-en"
                    type="text"
                    className="input input-sm"
                    maxLength={120}
                    value={mergedTemplateEn}
                    onChange={(e) => setMergedTemplateEn(e.target.value)}
                    placeholder="{count} items in preparation"
                  />
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary btn-nowrap"
                    onClick={() =>
                      setMergedTemplateEn((prev) => (prev.includes("{count}") ? prev : `${prev}{count}`))
                    }
                  >
                    + {lang === "zh" ? "插入數量" : "Insert Count"}
                  </button>
                </div>
                <p className="tpl-preview-line">
                  Preview: {(mergedTemplateEn.trim() || "{count} items in preparation").replaceAll("{count}", "3")}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* v1.6.3: Pinned Notice Banners for Mods & Resource Packs */}
        <details className="vis-sub-accordion vis-pinned-notices-card">
          <summary className="vis-sub-summary">
            <ChevronDownIcon size={14} className="vis-accordion-chevron" />
            <span>
              {lang === "zh"
                ? "清單頂部置頂公告提示條（模組／資源包獨立設定）"
                : "Pinned Top Notice Banners (Independent for Mods & Packs)"}
            </span>
          </summary>
          <div className="vis-sub-body stack-md">
            {(["mods", "rps"] as const).map((target) => {
              const banner = target === "mods" ? pinnedNoticeMods : pinnedNoticeRps;
              const setBanner = target === "mods" ? setPinnedNoticeMods : setPinnedNoticeRps;
              const titleZh = target === "mods" ? "模組清單置頂公告條" : "資源包清單置頂公告條";
              const titleEn = target === "mods" ? "Mods List Pinned Notice" : "Resource Packs Pinned Notice";
              return (
                <div key={target} className="optional-box stack-sm">
                  <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={banner.enabled}
                        onChange={(e) => setBanner((prev) => ({ ...prev, enabled: e.target.checked }))}
                      />
                      <strong>{lang === "zh" ? titleZh : titleEn}</strong>
                    </label>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary btn-nowrap"
                      disabled={syncingSummaryTarget === target || writeDisabled}
                      onClick={() => void handleSyncLatestSummary(target)}
                    >
                      <RefreshIcon size={12} />
                      <span>
                        {syncingSummaryTarget === target
                          ? lang === "zh"
                            ? "讀取中..."
                            : "Loading..."
                          : lang === "zh"
                            ? "同步最新發佈摘要"
                            : "Sync Latest Release Summary"}
                      </span>
                    </button>
                  </div>
                  <div className="field">
                    <label htmlFor={`pin-tone-${target}`} className="muted-xs">
                      {lang === "zh" ? "樣式色系" : "Style Tone"}
                    </label>
                    <select
                      id={`pin-tone-${target}`}
                      className="input input-sm"
                      style={{ maxWidth: 240 }}
                      value={banner.tone}
                      onChange={(e) =>
                        setBanner((prev) => ({ ...prev, tone: e.target.value as HighlightTone }))
                      }
                    >
                      <option value="info">{lang === "zh" ? "資訊藍 (info)" : "Info Blue"}</option>
                      <option value="warning">{lang === "zh" ? "注意黃 (warning)" : "Warning Amber"}</option>
                      <option value="danger">{lang === "zh" ? "重點紅 (danger)" : "Danger Red"}</option>
                      <option value="featured">{lang === "zh" ? "新品紫金 (featured)" : "Featured Gold"}</option>
                    </select>
                  </div>
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor={`pin-zh-${target}`} className="muted-xs">
                        {lang === "zh" ? "中文公告文字" : "Chinese Message"}
                      </label>
                      <input
                        id={`pin-zh-${target}`}
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={banner.messageZh}
                        onChange={(e) => setBanner((prev) => ({ ...prev, messageZh: e.target.value }))}
                        placeholder={lang === "zh" ? "例如：已更新 MTR 擴展，重開遊戲即自動同步" : "Chinese notice"}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`pin-en-${target}`} className="muted-xs">
                        {lang === "zh" ? "英文公告文字" : "English Message"}
                      </label>
                      <input
                        id={`pin-en-${target}`}
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={banner.messageEn}
                        onChange={(e) => setBanner((prev) => ({ ...prev, messageEn: e.target.value }))}
                        placeholder="e.g. Updated addons — restart game to auto-sync."
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </details>

        {/* v1.6.0: Manage Custom Categories (Add / Rename / Delete / Reorder) */}
        <details className="vis-sub-accordion cat-manager-accordion">
          <summary className="vis-sub-summary">
            <ChevronDownIcon size={14} className="vis-accordion-chevron" />
            <span>
              {lang === "zh"
                ? `管理類別（${categories.length} 個 · 改動後請按右上「儲存排序、類別與合併設定」）`
                : `Manage Categories (${categories.length} · click Save Display Settings to persist)`}
            </span>
          </summary>
          <div className="vis-sub-body stack-sm">
            <div className="cat-manager-list">
              {categories.map((cat, cIdx) => (
                <div key={cat.id} className="cat-manager-row">
                  <input
                    type="text"
                    className="input input-sm"
                    value={cat.nameZh}
                    maxLength={40}
                    aria-label={lang === "zh" ? `類別中文名稱：${cat.nameZh}` : `Category Chinese name: ${cat.id}`}
                    onChange={(e) => renameCategory(cat.id, "nameZh", e.target.value)}
                    placeholder={lang === "zh" ? "中文名稱" : "Chinese name"}
                  />
                  <input
                    type="text"
                    className="input input-sm"
                    value={cat.nameEn}
                    maxLength={40}
                    aria-label={lang === "zh" ? `類別英文名稱：${cat.nameEn}` : `Category English name: ${cat.id}`}
                    onChange={(e) => renameCategory(cat.id, "nameEn", e.target.value)}
                    placeholder={lang === "zh" ? "英文名稱" : "English name"}
                  />
                  <div className="row-gap wrap-row">
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-nowrap"
                      disabled={cIdx === 0 || writeDisabled}
                      onClick={() => moveCategoryOrder(cat.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-nowrap"
                      disabled={cIdx === categories.length - 1 || writeDisabled}
                      onClick={() => moveCategoryOrder(cat.id, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-danger btn-nowrap"
                      disabled={writeDisabled}
                      onClick={() => removeCategory(cat.id)}
                    >
                      <TrashIcon size={12} />
                      <span>{lang === "zh" ? "刪除" : "Delete"}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="cat-manager-add">
              <input
                type="text"
                className="input input-sm"
                value={newCatZh}
                maxLength={40}
                placeholder={lang === "zh" ? "新類別中文名…" : "New category (ZH)…"}
                onChange={(e) => setNewCatZh(e.target.value)}
              />
              <input
                type="text"
                className="input input-sm"
                value={newCatEn}
                maxLength={40}
                placeholder={lang === "zh" ? "新類別英文名…" : "New category (EN)…"}
                onChange={(e) => setNewCatEn(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                disabled={writeDisabled || (!newCatZh.trim() && !newCatEn.trim())}
                onClick={addCategory}
              >
                {lang === "zh" ? "+ 新增類別" : "+ Add Category"}
              </button>
            </div>
          </div>
        </details>
        </fieldset>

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
              const modMeta = entry.kind === "mod" ? modByPath.get(entry.path) : undefined;
              const rpMeta = entry.kind === "resourcepack" ? rpByPath.get(entry.path) : undefined;
              const catObj = entry.categoryId ? categories.find((c) => c.id === entry.categoryId) : undefined;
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
              const isItemDirty = dirtyItemKeySet.has(entry.path);
              const cardNode = (
                <details
                  key={entry.path}
                  className={`vis-admin-card vis-accordion-card ${entry.enabled ? "vis-admin-card-active" : ""} ${isItemDirty ? "vis-admin-card-dirty" : ""}`}
                >
                  <summary className="vis-accordion-summary">
                    <ChevronDownIcon size={15} className="vis-accordion-chevron" />
                    <div className="vis-accordion-summary-main min-w-0">
                      <div className="row-gap wrap-row">
                        <strong>{entry.name}</strong>
                        {entry.kind === "mod" && entry.side && (
                          <span
                            className={`badge ${
                              entry.side === "client"
                                ? "badge-client"
                                : entry.side === "server"
                                  ? "badge-server"
                                  : "badge-both"
                            }`}
                          >
                            {entry.side === "client"
                              ? lang === "zh"
                                ? "客戶端"
                                : "Client"
                              : entry.side === "server"
                                ? lang === "zh"
                                  ? "伺服器端"
                                  : "Server"
                                : lang === "zh"
                                  ? "客戶端及伺服器端"
                                  : "Client & Server"}
                          </span>
                        )}
                        {rpMeta && (
                          <span className={`badge ${rpMeta.mode === "auto" ? "badge-paxi" : "badge-optional"}`}>
                            {rpMeta.mode === "auto"
                              ? lang === "zh"
                                ? "自動套用"
                                : "Auto-Apply"
                              : lang === "zh"
                                ? "手動啟用"
                                : "Manual"}
                          </span>
                        )}
                        {entry.optional && (
                          <span className="badge badge-optional-mod">{lang === "zh" ? "可選" : "Optional"}</span>
                        )}
                        {catObj && (
                          <span className="badge badge-category">
                            {lang === "zh" ? catObj.nameZh : catObj.nameEn}
                          </span>
                        )}
                        <span className={`badge ${entry.enabled ? "badge-danger" : "badge-neutral"}`}>
                          {entry.enabled ? (lang === "zh" ? "已啟用遮蓋" : "Masking On") : lang === "zh" ? "正常公開" : "Public"}
                        </span>
                        {isItemDirty && (
                          <span className="badge badge-warn-subtle">
                            {lang === "zh" ? "未儲存" : "Unsaved"}
                          </span>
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
                        {modMeta?.versionLabel ? ` · ${modMeta.versionLabel}` : ""}
                      </p>
                    </div>
                  </summary>

                  <div className="vis-admin-body stack-sm">
                    <fieldset className="vis-fieldset" disabled={writeDisabled}>
                    {/* Unified Inventory Controls: Category Assignment & Quick Actions */}
                    <div className="item-unified-controls">
                      <label className="field" style={{ maxWidth: 260 }}>
                        <span className="muted-xs">{lang === "zh" ? "所屬類別（儲存此項目生效）" : "Category (saved with item)"}</span>
                        <select
                          className="input input-sm"
                          value={entry.categoryId || ""}
                          onChange={(e) =>
                            patchPackItemLocal(entry.path, (cur) => ({ ...cur, categoryId: e.target.value }))
                          }
                        >
                          <option value="">{lang === "zh" ? "未分類" : "Uncategorized"}</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {lang === "zh" ? cat.nameZh : cat.nameEn}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="row-gap wrap-row" style={{ alignItems: "flex-end" }}>
                        {onToggleRemovePath && (
                          <label className="check-inline muted-xs">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedRemovePaths?.[entry.path])}
                              onChange={(e) => onToggleRemovePath(entry.path, e.target.checked)}
                            />
                            <span>{lang === "zh" ? "勾選批次刪除" : "Select to remove"}</span>
                          </label>
                        )}
                        {onEditDesc && (modMeta || rpMeta) && (
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary btn-nowrap"
                            disabled={writeDisabled}
                            onClick={() => {
                              const m = modMeta || rpMeta!;
                              onEditDesc({
                                path: m.path,
                                name: m.name,
                                filename: m.filename,
                                kind: entry.kind,
                                side: modMeta?.side,
                                rpMode: rpMeta?.mode,
                                modrinthProjectId: m.modrinthProjectId,
                                modrinthVersionId: m.modrinthVersionId,
                                descriptionZh: m.descriptionZh,
                                descriptionEn: m.descriptionEn,
                                optional: m.optional,
                                optionalDefault: m.optionalDefault,
                                optionalDescription: m.optionalDescription
                              });
                            }}
                          >
                            <EditIcon size={12} />
                            <span>{lang === "zh" ? "編輯設定與簡介" : "Edit Item"}</span>
                          </button>
                        )}
                        {onMoveRpMode && rpMeta && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost btn-nowrap"
                            disabled={writeDisabled}
                            onClick={() => onMoveRpMode(rpMeta)}
                          >
                            ⇄ {rpMeta.mode === "auto"
                              ? lang === "zh"
                                ? "改為手動啟用"
                                : "Switch to Manual"
                              : lang === "zh"
                                ? "改為自動套用"
                                : "Switch to Auto-Apply"}
                          </button>
                        )}
                        {onDirectRemoveItem && (
                          <button
                            type="button"
                            className="btn btn-xs btn-danger btn-nowrap"
                            disabled={writeDisabled}
                            onClick={() =>
                              onDirectRemoveItem({
                                path: entry.path,
                                name: entry.name,
                                kind: entry.kind,
                                side: modMeta?.side
                              })
                            }
                          >
                            <TrashIcon size={12} />
                            <span>{lang === "zh" ? "移除" : "Remove"}</span>
                          </button>
                        )}
                      </div>
                      {isDevMode && (modMeta || rpMeta) && (
                        <div className="dev-meta-line mono break-word">
                          {entry.path} · {(modMeta || rpMeta)!.filename}
                        </div>
                      )}
                    </div>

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
                        <span className="muted-sm">{lang === "zh" ? "啟用權限遮蓋" : "Enable Access Mask"}</span>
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
                        <label className="checkbox-row vis-hide-msg-toggle">
                          <input
                            type="checkbox"
                            checked={Boolean(entry.hideMessage)}
                            onChange={(e) => {
                              setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                              patchPackItemLocal(entry.path, (cur) => ({
                                ...cur,
                                hideMessage: e.target.checked
                              }));
                            }}
                          />
                          <span>
                            {lang === "zh"
                              ? "隱藏提示文字，僅顯示鎖頭與模糊遮罩"
                              : "Hide notice text (show lock icon & blur mask only)"}
                          </span>
                        </label>
                        {!entry.hideMessage && (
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
                        )}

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
                                hideMessage: false,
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

                    <div className="optional-box stack-sm">
                      <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={Boolean(entry.highlight?.enabled)}
                            onChange={(e) =>
                              patchPackItemLocal(entry.path, (cur) => ({
                                ...cur,
                                highlight: {
                                  tone: cur.highlight?.tone || "info",
                                  labelZh: cur.highlight?.labelZh || "",
                                  labelEn: cur.highlight?.labelEn || "",
                                  expireDays: cur.highlight?.expireDays || 0,
                                  enabled: e.target.checked
                                }
                              }))
                            }
                          />
                          <span>
                            {lang === "zh" ? "醒目提示條（遮蓋鎖定時絕不外洩）" : "Item Highlight Strip (hidden when locked)"}
                          </span>
                        </label>
                        {entry.highlight?.enabled && (
                          <div className="row-gap wrap-row">
                            {HIGHLIGHT_PRESETS.map((preset) => (
                              <button
                                key={preset.key}
                                type="button"
                                className="btn btn-xs btn-ghost btn-nowrap"
                                onClick={() =>
                                  patchPackItemLocal(entry.path, (cur) => ({
                                    ...cur,
                                    highlight: {
                                      enabled: true,
                                      tone: preset.tone,
                                      labelZh: preset.zh,
                                      labelEn: preset.en,
                                      expireDays: cur.highlight?.expireDays || 0
                                    }
                                  }))
                                }
                              >
                                {lang === "zh" ? preset.zh : preset.en}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {entry.highlight?.enabled && (
                        <div className="stack-sm">
                          <div className="field-grid-2">
                            <div className="field">
                              <label htmlFor={`item-hl-tone-${entry.path}`} className="muted-xs">
                                {lang === "zh" ? "色系" : "Tone"}
                              </label>
                              <select
                                id={`item-hl-tone-${entry.path}`}
                                className="input input-sm"
                                value={entry.highlight.tone || "info"}
                                onChange={(e) =>
                                  patchPackItemLocal(entry.path, (cur) => ({
                                    ...cur,
                                    highlight: {
                                      ...(cur.highlight || { enabled: true, labelZh: "", labelEn: "", expireDays: 0 }),
                                      tone: e.target.value as HighlightTone
                                    }
                                  }))
                                }
                              >
                                <option value="info">{lang === "zh" ? "資訊藍 (info)" : "Info Blue"}</option>
                                <option value="warning">{lang === "zh" ? "注意黃 (warning)" : "Warning Amber"}</option>
                                <option value="danger">{lang === "zh" ? "重點紅 (danger)" : "Danger Red"}</option>
                                <option value="featured">{lang === "zh" ? "新品紫金 (featured)" : "Featured Gold"}</option>
                              </select>
                            </div>
                            <div className="field">
                              <label htmlFor={`item-hl-exp-${entry.path}`} className="muted-xs">
                                {lang === "zh" ? "自動過期" : "Auto Expiry"}
                              </label>
                              <select
                                id={`item-hl-exp-${entry.path}`}
                                className="input input-sm"
                                value={String(entry.highlight.expireDays || 0)}
                                onChange={(e) =>
                                  patchPackItemLocal(entry.path, (cur) => ({
                                    ...cur,
                                    highlight: {
                                      ...(cur.highlight || { enabled: true, tone: "info", labelZh: "", labelEn: "" }),
                                      expireDays: (Number(e.target.value) as 0 | 3 | 7 | 14) || 0,
                                      expiresAt: ""
                                    }
                                  }))
                                }
                              >
                                <option value="0">{lang === "zh" ? "不限期" : "Never"}</option>
                                <option value="3">{lang === "zh" ? "3 日後自動隱藏" : "Auto-hide in 3 days"}</option>
                                <option value="7">{lang === "zh" ? "7 日後自動隱藏" : "Auto-hide in 7 days"}</option>
                                <option value="14">{lang === "zh" ? "14 日後自動隱藏" : "Auto-hide in 14 days"}</option>
                              </select>
                            </div>
                          </div>
                          <div className="field-grid-2">
                            <div className="field">
                              <label htmlFor={`item-hl-zh-${entry.path}`} className="muted-xs">
                                {lang === "zh" ? "中文提示文字" : "Chinese Label"}
                              </label>
                              <input
                                id={`item-hl-zh-${entry.path}`}
                                type="text"
                                className="input input-sm"
                                maxLength={80}
                                value={entry.highlight.labelZh}
                                onChange={(e) =>
                                  patchPackItemLocal(entry.path, (cur) => ({
                                    ...cur,
                                    highlight: {
                                      ...(cur.highlight || { enabled: true, tone: "info", labelEn: "", expireDays: 0 }),
                                      labelZh: e.target.value
                                    }
                                  }))
                                }
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`item-hl-en-${entry.path}`} className="muted-xs">
                                {lang === "zh" ? "英文提示文字" : "English Label"}
                              </label>
                              <input
                                id={`item-hl-en-${entry.path}`}
                                type="text"
                                className="input input-sm"
                                maxLength={80}
                                value={entry.highlight.labelEn}
                                onChange={(e) =>
                                  patchPackItemLocal(entry.path, (cur) => ({
                                    ...cur,
                                    highlight: {
                                      ...(cur.highlight || { enabled: true, tone: "info", labelZh: "", expireDays: 0 }),
                                      labelEn: e.target.value
                                    }
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    </fieldset>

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

        <div className="vis-batch-footer">
          <span className="muted-sm">
            {totalDisplayDirtyCount > 0
              ? lang === "zh"
                ? dirtyPackItems.length > 0 && isDisplaySettingsDirty
                  ? `尚有設定變更與 ${dirtyPackItems.length} 個項目未儲存`
                  : isDisplaySettingsDirty
                    ? "尚有排列／類別／置頂公告設定未儲存"
                    : `尚有 ${dirtyPackItems.length} 個項目未儲存`
                : dirtyPackItems.length > 0 && isDisplaySettingsDirty
                  ? `Unsaved display settings & ${dirtyPackItems.length} item(s)`
                  : isDisplaySettingsDirty
                    ? "Unsaved sorting / categories / pinned notice changes"
                    : `${dirtyPackItems.length} item(s) have unsaved changes`
              : lang === "zh"
                ? "所有項目與設定已同步"
                : "All items and display settings saved"}
          </span>
          {saveAllItemsButton}
        </div>
      </section>
      )}
    </div>
  );
}


function RoleMessageTabs({
  lang,
  roles,
  idPrefix,
  getOverride,
  onChange,
  inheritZh,
  inheritEn
}: {
  lang: Lang;
  roles: readonly VisibilityRole[];
  idPrefix: string;
  getOverride: (role: VisibilityRole) => { messageZh?: string; messageEn?: string } | undefined;
  onChange: (role: VisibilityRole, field: "messageZh" | "messageEn", value: string) => void;
  inheritZh: string;
  inheritEn: string;
}) {
  const order: VisibilityRole[] = ["guest", "pending", "approved", "admin"];
  const tabs = order.filter((r) => roles.includes(r));
  const [active, setActive] = useState<VisibilityRole>(tabs[0] ?? "guest");
  const current: VisibilityRole = tabs.includes(active) ? active : (tabs[0] ?? "guest");
  if (tabs.length === 0) return null;
  const ov = getOverride(current);
  const hasOverride = (r: VisibilityRole) => {
    const m = getOverride(r);
    return Boolean((m?.messageZh || "").trim() || (m?.messageEn || "").trim());
  };
  return (
    <div className="vis-role-tabs">
      <div className="vis-pill-tabs vis-role-pills-grid" role="tablist" aria-label={lang === "zh" ? "身份組" : "Roles"}>
        {tabs.map((role) => (
          <button
            key={role}
            type="button"
            role="tab"
            aria-selected={role === current}
            className={`vis-pill-tab ${role === current ? "vis-pill-tab-active" : ""}`}
            onClick={() => setActive(role)}
          >
            <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
            {hasOverride(role) && (
              <span className="role-tab-dot" aria-label={lang === "zh" ? "已自訂覆寫" : "Has override"} />
            )}
          </button>
        ))}
      </div>
      <div className="field-grid-2">
        <div className="field">
          <label htmlFor={`${idPrefix}-zh-${current}`} className="muted-xs">
            {lang === "zh" ? "中文覆寫（選填）" : "Chinese override (optional)"}
          </label>
          <input
            id={`${idPrefix}-zh-${current}`}
            type="text"
            className="input input-sm"
            maxLength={240}
            value={ov?.messageZh ?? ""}
            placeholder={lang === "zh" ? `留空繼承預設：${inheritZh}` : `Inherits: ${inheritZh}`}
            onChange={(e) => onChange(current, "messageZh", e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-en-${current}`} className="muted-xs">
            {lang === "zh" ? "英文覆寫（選填）" : "English override (optional)"}
          </label>
          <input
            id={`${idPrefix}-en-${current}`}
            type="text"
            className="input input-sm"
            maxLength={240}
            value={ov?.messageEn ?? ""}
            placeholder={lang === "zh" ? `留空繼承預設：${inheritEn}` : `Inherits: ${inheritEn}`}
            onChange={(e) => onChange(current, "messageEn", e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
