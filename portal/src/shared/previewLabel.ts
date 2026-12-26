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
