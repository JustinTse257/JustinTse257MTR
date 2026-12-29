export type PreviewPresetMode = "" | "admin" | "approved" | "pending" | "guest";
export type PreviewBadgeTone = "admin" | "approved" | "pending" | "disabled";

export interface PreviewMemberBadgeInfo {
  label: string;
  tone: PreviewBadgeTone;
}

export interface PreviewMemberSummary {
  id: string;
  displayName: string;
  role: string;
  status: string;
}

/**
 * Pure bilingual label for View As presets (zero redundant English parentheses in zh-HK,
 * zero CJK leakage in en).
 */
export function getPreviewPresetLabel(mode: PreviewPresetMode, lang: "zh" | "en" = "zh"): string {
  const zh = lang === "zh";
  switch (mode) {
    case "":
      return zh ? "關閉預覽視角" : "Preview Off";
    case "admin":
      return zh ? "管理員" : "Admin";
    case "approved":
      return zh ? "已批核會員" : "Approved Member";
    case "pending":
      return zh ? "待批核會員" : "Pending Member";
    case "guest":
      return zh ? "訪客" : "Guest";
  }
}

/**
 * Compact pill badge shown on the right of each member row in the View As picker.
 */
export function getPreviewMemberBadge(
  user: { role: string; status: string },
  lang: "zh" | "en" = "zh"
): PreviewMemberBadgeInfo {
  const zh = lang === "zh";
  if (user.status === "disabled") {
    return { label: zh ? "已停用" : "Disabled", tone: "disabled" };
  }
  if (user.role === "admin" || user.role === "owner") {
    return { label: zh ? "管理員" : "Admin", tone: "admin" };
  }
  if (user.status === "pending") {
    return { label: zh ? "待批核" : "Pending", tone: "pending" };
  }
  return { label: zh ? "已批核" : "Approved", tone: "approved" };
}

/**
 * View As 指定成員標籤：正常已啟用（approved）的一般會員只顯示名稱，
 * 避免手機窄屏斷行；僅管理員或非正常狀態附上簡短標籤。
 */
export function previewMemberSuffix(
  user: { role: string; status: string },
  lang: "zh" | "en" = "zh"
): string {
  const zh = lang === "zh";
  if (user.role === "owner") return zh ? "（擁有者）" : " (Owner)";
  if (user.role === "admin") return zh ? "（管理員）" : " (Admin)";
  if (user.status === "pending") return zh ? "（待批核）" : " (Pending)";
  if (user.status === "disabled") return zh ? "（已停用）" : " (Disabled)";
  return "";
}

export function formatPreviewMemberLabel(
  user: { displayName: string; role: string; status: string },
  lang: "zh" | "en" = "zh"
): string {
  return `${user.displayName}${previewMemberSuffix(user, lang)}`;
}

/**
 * Resolves the active View As display label purely in the requested UI language so switching
 * zh <-> en never leaves stale server-side strings or mixed-language parentheses.
 */
export function resolvePreviewDisplayLabel(
  mode: string | null,
  lang: "zh" | "en",
  options?: {
    effectiveUser?: { id?: string; displayName: string; role: string; status: string } | null;
    members?: PreviewMemberSummary[];
    fallbackLabel?: string;
  }
): string {
  if (!mode) {
    return getPreviewPresetLabel("", lang);
  }
  if (mode === "admin" || mode === "approved" || mode === "pending" || mode === "guest") {
    return getPreviewPresetLabel(mode, lang);
  }
  if (mode.startsWith("user:")) {
    const targetId = mode.slice(5).trim();
    const matched =
      options?.members?.find((m) => m.id === targetId) ||
      (options?.effectiveUser && (!options.effectiveUser.id || options.effectiveUser.id === targetId)
        ? options.effectiveUser
        : null);
    if (matched) {
      return formatPreviewMemberLabel(matched, lang);
    }
  }
  return options?.fallbackLabel || mode;
}
