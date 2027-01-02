import type {
  AdminPackItemVisibilityEntry,
  AdminVisibilityItem,
  HighlightTone,
  ItemHighlightBadge,
  Lang,
  PackCategory,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "../../../shared/types";
import { suggestModCategoryId } from "../../zipInspect";
import type { OsTerminalSectionKey } from "./visibilityTypes";

export const SECTION_META: Record<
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

export const ROLE_LABELS: Record<
  VisibilityRole,
  { zh: string; en: string; shortZh: string; shortEn: string }
> = {
  admin: { zh: "管理員", en: "Admin", shortZh: "管理員", shortEn: "Admin" },
  approved: { zh: "已批核會員", en: "Approved Member", shortZh: "已批核", shortEn: "Approved" },
  pending: { zh: "待批核會員", en: "Pending Member", shortZh: "待批核", shortEn: "Pending" },
  guest: { zh: "未登入訪客", en: "Guest", shortZh: "訪客", shortEn: "Guest" }
};

export const DEFAULT_ITEM_ZH = "籌備中，敬請期待";
export const DEFAULT_ITEM_EN = "In preparation — check back soon.";

export const OS_TERMINAL_KEYS: readonly OsTerminalSectionKey[] = [
  "install_sync_windows",
  "install_sync_macos",
  "install_sync_linux"
] as const;

export const OS_TERMINAL_NAMES: Record<OsTerminalSectionKey, string> = {
  install_sync_windows: "Windows",
  install_sync_macos: "macOS",
  install_sync_linux: "Linux"
};

export const PARENT_SECTION_ORDER: readonly VisibilitySectionKey[] = [
  "site_maintenance",
  "server_connection",
  "install_sync",
  "mods",
  "resourcepacks",
  "suggestions"
];

export function countRoleOverrides(
  roleMessages: VisibilityRoleMessages | undefined,
  roles: readonly VisibilityRole[]
): number {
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

export function serializeRuleComparable(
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
      return pickValid("utility") || pickValid("performance");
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
  if (/(sound|audio|music|sfx|音效|聲音)/i.test(combinedText)) {
    return pickValid("audio") || pickValid("general-pack");
  }
  if (/(shader|iris|光影)/i.test(combinedText)) {
    return pickValid("visuals") || pickValid("performance") || pickValid("general-pack");
  }
  if (/(sodium|fps|optim|performance|優化)/i.test(combinedText)) {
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

export function buildRoleMessagesPatch(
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
