import type {
  AdminRequestTarget,
  FeedbackSubType,
  SuggestionStatus,
  SuggestionType
} from "../shared/types";
import type { Env } from "./types";

export const PORTAL_PRIMARY_URL = "https://justintse257mtr-server-web.jt257.is-a.dev/";
export const PORTAL_BACKUP_URL = "https://justintse257mtr-server-web.pages.dev/";

export const ADMIN_LOG_USERNAME = "JustinTse257MTR 審計日誌";
export const ADMIN_INBOX_USERNAME = "JustinTse257MTR 待辦審批";
export const PUBLIC_UPDATE_USERNAME = "JustinTse257MTR 伺服器更新通知";

function formatHkTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("zh-HK", {
        timeZone: "Asia/Hong_Kong",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(iso)) + " (HKT)"
    );
  } catch {
    return iso;
  }
}

export function resolveAdminLogWebhook(env: Env): string | undefined {
  // Strictly send audit logs ONLY to private ADMIN_DISCORD_WEBHOOK_URL — never fallback to public channel
  return env.ADMIN_DISCORD_WEBHOOK_URL?.trim() || undefined;
}

export function resolveAdminInboxWebhook(env: Env): string | undefined {
  // Dedicated #mtr-admin-inbox webhook -> fallback to existing ADMIN_DISCORD_WEBHOOK_URL -> legacy DISCORD_WEBHOOK_URL
  return (
    env.DISCORD_ADMIN_INBOX_WEBHOOK_URL?.trim() ||
    env.ADMIN_DISCORD_WEBHOOK_URL?.trim() ||
    env.DISCORD_WEBHOOK_URL?.trim() ||
    undefined
  );
}

function buildPublicDualLinksFieldValue(suffix = ""): string {
  const cleanSuffix = suffix ? (suffix.startsWith("/") || suffix.startsWith("?") || suffix.startsWith("#") ? suffix : `/${suffix}`) : "";
  const primary = `${PORTAL_PRIMARY_URL.replace(/\/$/, "")}${cleanSuffix || "/"}`;
  const backup = `${PORTAL_BACKUP_URL.replace(/\/$/, "")}${cleanSuffix || "/"}`;
  return `主網址 / Primary: ${primary}\n備用網址 / Backup: ${backup}`;
}

async function postWebhook(url: string | undefined, payload: Record<string, unknown>): Promise<boolean> {
  if (!url || !url.trim()) return false;
  try {
    const res = await fetch(url.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyAdminNewRegistration(
  env: Env,
  params: {
    displayName: string;
    createdAt: string;
    adminPortalUrl: string;
    minecraftId?: string;
    email?: string;
    adminNote?: string;
  }
): Promise<boolean> {
  const webhookUrl = resolveAdminInboxWebhook(env);
  if (!webhookUrl) return false;

  const hkTime = formatHkTime(params.createdAt);
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "顯示名稱 / Display Name", value: `**${params.displayName}**`, inline: true },
    { name: "申請時間 / Time (HKT)", value: hkTime, inline: true }
  ];
  if (params.minecraftId) {
    fields.push({ name: "Minecraft ID", value: `\`${params.minecraftId}\``, inline: true });
  }
  if (params.email) {
    fields.push({ name: "Email", value: params.email.slice(0, 120), inline: true });
  }
  if (params.adminNote) {
    fields.push({ name: "備註／稱呼 / Admin Note", value: params.adminNote.slice(0, 200), inline: false });
  }
  fields.push({
    name: "管理後台審批 / Admin Approval",
    value: `[前往會員管理分頁 / Open Admin Members](${params.adminPortalUrl})`
  });

  return postWebhook(webhookUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title: "👤 [會員申請] 新會員註冊待批核 / [New Member] Registration Pending",
        color: 0xd97706,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Admin Inbox" }
      }
    ]
  });
}

export async function notifyAdminWhitelistUpdate(
  env: Env,
  params: {
    displayName: string;
    previousMinecraftId?: string;
    newMinecraftId: string;
    updatedAt: string;
    adminPortalUrl?: string;
  }
): Promise<boolean> {
  const webhookUrl = resolveAdminInboxWebhook(env);
  if (!webhookUrl) return false;

  const hkTime = formatHkTime(params.updatedAt);
  const isFirstTime = !params.previousMinecraftId;
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "會員 / Member", value: `**${params.displayName}**`, inline: true },
    {
      name: "原 Minecraft ID / Previous",
      value: params.previousMinecraftId ? `\`${params.previousMinecraftId}\`` : "（首次補填 / First time）",
      inline: true
    },
    { name: "新 Minecraft ID / New ID", value: `\`${params.newMinecraftId}\``, inline: true },
    { name: "時間 / Time (HKT)", value: hkTime, inline: true }
  ];
  if (params.adminPortalUrl) {
    fields.push({
      name: "管理後台 / Admin Panel",
      value: `[前往會員管理 / Open Admin Members](${params.adminPortalUrl})`,
      inline: false
    });
  }

  return postWebhook(webhookUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title: isFirstTime
          ? "📋 [白名單] 會員首次補填 Minecraft ID / [Whitelist] Minecraft ID Added"
          : "📋 [白名單] 會員修改 Minecraft ID / [Whitelist] Minecraft ID Updated",
        color: 0x0284c7,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Admin Inbox" }
      }
    ]
  });
}

const TYPE_LABELS: Record<SuggestionType, { zh: string; en: string }> = {
  mod: { zh: "建議新模組", en: "New Mod Suggestion" },
  resourcepack: { zh: "建議新資源包", en: "New Resource Pack" },
  "mod-update": { zh: "催促更新模組", en: "Mod Update Request" },
  feedback: { zh: "其他建議／問題回報", en: "Feedback & Bug Report" }
};

export const FEEDBACK_SUBTYPE_LABELS: Record<FeedbackSubType, { zh: string; en: string }> = {
  server_bug: { zh: "伺服器 Bug", en: "Server Bug" },
  web_bug: { zh: "網站 Bug", en: "Website Bug" },
  installer_bug: { zh: "安裝腳本/更新器 Bug", en: "Installer / Updater Bug" },
  feature: { zh: "功能建議", en: "Feature Request" },
  admin_request: { zh: "申請成為管理員（伺服器／網站）", en: "Admin Application (Server / Web)" },
  other: { zh: "其他", en: "Other" }
};

export const ADMIN_TARGET_LABELS: Record<AdminRequestTarget, { zh: string; en: string }> = {
  server_op: { zh: "伺服器 OP", en: "Server OP" },
  web_admin: { zh: "網站管理員", en: "Website Admin" },
  both: { zh: "兩者（伺服器 OP 及網站管理員）", en: "Both (Server OP & Website Admin)" }
};

export async function notifyDiscordSuggestion(
  env: Env,
  params: {
    type: SuggestionType;
    submitterName: string;
    targetName: string;
    targetUrl?: string;
    notes?: string;
    issueNumber: number;
    issueUrl: string;
    deduplicated?: boolean;
  }
): Promise<boolean> {
  const webhookUrl = resolveAdminInboxWebhook(env);
  if (!webhookUrl) return false;
  const label = TYPE_LABELS[params.type];
  const title = params.deduplicated
    ? `🔔 [建議/回報] 模組催更 +1 / [Feedback] Mod Update +1 (#${params.issueNumber})`
    : `📬 [建議/回報] 新玩家建議 / [Feedback] New Suggestion (#${params.issueNumber})`;

  const fields = [
    { name: "類型 / Type", value: `${label.zh} / ${label.en}`, inline: true },
    { name: "提交者 / Submitted By", value: params.submitterName, inline: true },
    { name: "項目 / Target", value: params.targetUrl ? `[${params.targetName}](${params.targetUrl})` : params.targetName }
  ];
  if (params.notes) {
    fields.push({ name: "備註 / Notes", value: params.notes.slice(0, 400) });
  }
  if (params.issueUrl && params.issueNumber > 0) {
    fields.push({ name: "GitHub Issue", value: `[#${params.issueNumber}](${params.issueUrl})`, inline: true });
  }

  return postWebhook(webhookUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title,
        color: params.deduplicated ? 0x2563eb : 0x0b5394,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Admin Inbox" }
      }
    ]
  });
}

export async function notifyAdminFeedbackOrRequest(
  env: Env,
  params: {
    id: string;
    subType: FeedbackSubType;
    adminTarget?: AdminRequestTarget;
    privateToAdmins: boolean;
    submitterName: string;
    targetName: string;
    targetUrl?: string;
    notes?: string;
    attachmentCount: number;
    createdAt: string;
  }
): Promise<boolean> {
  const webhookUrl = resolveAdminInboxWebhook(env);
  if (!webhookUrl) return false;

  const isAdminReq = params.subType === "admin_request";
  const subLabel = FEEDBACK_SUBTYPE_LABELS[params.subType];
  const title = isAdminReq
    ? "🛡️ [管理員申請] 新管理員申請 / [Admin Request] New Application"
    : `📬 [建議/回報] ${subLabel.zh} / [Feedback] ${subLabel.en}`;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: isAdminReq ? "申請人 / Applicant" : "提交者 / Submitter", value: `**${params.submitterName}**`, inline: true },
    { name: "類型 / Category", value: `${subLabel.zh} / ${subLabel.en}`, inline: true }
  ];
  if (isAdminReq && params.adminTarget) {
    const tLabel = ADMIN_TARGET_LABELS[params.adminTarget];
    fields.push({ name: "申請對象 / Target Role", value: `${tLabel.zh} / ${tLabel.en}`, inline: true });
  }
  fields.push({
    name: "可見度 / Visibility",
    value: params.privateToAdmins ? "🔒 僅管理員可見 / Admins Only" : "🌐 公開建議板 / Public Board",
    inline: true
  });
  fields.push({
    name: "標題 / Subject",
    value: params.targetUrl ? `[${params.targetName}](${params.targetUrl})` : params.targetName,
    inline: false
  });
  if (params.notes) {
    fields.push({ name: "詳情 / Details", value: params.notes.slice(0, 600), inline: false });
  }
  if (params.attachmentCount > 0) {
    fields.push({ name: "附件數量 / Attachments", value: `${params.attachmentCount} 個檔案 / file(s)`, inline: true });
  }
  fields.push({ name: "時間 / Time (HKT)", value: formatHkTime(params.createdAt), inline: true });

  return postWebhook(webhookUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title,
        color: isAdminReq ? 0x7c3aed : 0x0b5394,
        fields,
        footer: { text: `JustinTse257MTR 伺服器 · Admin Inbox (${params.id})` }
      }
    ]
  });
}

export async function notifyAdminInstallerError(
  env: Env,
  params: {
    os: string;
    step: string;
    errorCode?: string;
    message: string;
    scriptVersion?: string;
    launcher?: string;
    logSnippet?: string;
    reportedAt: string;
  }
): Promise<boolean> {
  const webhookUrl = resolveAdminInboxWebhook(env);
  if (!webhookUrl) return false;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "作業系統 / OS", value: params.os, inline: true },
    { name: "失敗步驟 / Step", value: params.step, inline: true }
  ];
  if (params.errorCode) {
    fields.push({ name: "錯誤碼 / Code", value: `\`${params.errorCode}\``, inline: true });
  }
  if (params.scriptVersion) {
    fields.push({ name: "腳本版本 / Script Version", value: `\`${params.scriptVersion}\``, inline: true });
  }
  if (params.launcher) {
    fields.push({ name: "啟動器 / Launcher", value: params.launcher, inline: true });
  }
  fields.push({ name: "錯誤摘要 / Error Summary", value: params.message.slice(0, 500), inline: false });
  if (params.logSnippet) {
    fields.push({ name: "日誌片段 / Log Snippet", value: `\`\`\`\n${params.logSnippet.slice(0, 600)}\n\`\`\``, inline: false });
  }
  fields.push({ name: "時間 / Time (HKT)", value: formatHkTime(params.reportedAt), inline: true });

  return postWebhook(webhookUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title: "🚨 [安裝錯誤] 玩家安裝失敗回報 / [Install Error] Installer Failure Report",
        color: 0xc8102e,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Admin Inbox" }
      }
    ]
  });
}

/**
 * Legacy helper kept for API compatibility; resolution notifications are now routed
 * via Admin Audit Log (#mtr-admin-log) and Public Announcements (PUBLIC_DISCORD_WEBHOOK_URL).
 */
export async function notifyDiscordResolution(
  _env: Env,
  _params: {
    issueNumber: number;
    issueUrl: string;
    targetName: string;
    submitterName: string;
    decision: Exclude<SuggestionStatus, "pending">;
    reason?: string;
  }
): Promise<boolean> {
  return false;
}

export function buildWhatsappResolutionText(params: {
  issueNumber: number;
  targetName: string;
  submitterName: string;
  decision: Exclude<SuggestionStatus, "pending">;
  reason?: string;
}): string {
  const reasonLineZh = params.reason ? `\n備註／原因：${params.reason}` : "";
  const reasonLineEn = params.reason ? `\nNote / Reason: ${params.reason}` : "";
  const refTag = params.issueNumber > 0 ? `（#${params.issueNumber}）` : "";
  const refTagEn = params.issueNumber > 0 ? ` (#${params.issueNumber})` : "";

  if (params.decision === "approved") {
    return [
      `【JustinTse257MTR 伺服器 通知】`,
      `🟢 ${params.submitterName} 建議的《${params.targetName}》${refTag}已獲批核並加入更新隊列！待同步完成後，開 Game 或執行桌面更新器即可自動同步。${reasonLineZh}`,
      ``,
      `[JustinTse257MTR Server Notice]`,
      `🟢 "${params.targetName}"${refTagEn} suggested by ${params.submitterName} has been approved and queued! Once published, restart Minecraft or run the desktop updater to sync automatically.${reasonLineEn}`
    ].join("\n");
  }
  if (params.decision === "updated") {
    return [
      `【JustinTse257MTR 伺服器 通知】`,
      `🔵 ${params.submitterName} 催更的《${params.targetName}》${refTag}已安排更新！待同步完成後，開 Game 或執行桌面更新器即可自動更新。${reasonLineZh}`,
      ``,
      `[JustinTse257MTR Server Notice]`,
      `🔵 Update request for "${params.targetName}"${refTagEn} by ${params.submitterName} has been scheduled! Restart Minecraft or run the desktop updater once published.${reasonLineEn}`
    ].join("\n");
  }
  return [
    `【JustinTse257MTR 伺服器 通知】`,
    `🔴 ${params.submitterName} 提交的《${params.targetName}》${refTag}暫未獲通過。${reasonLineZh}`,
    ``,
    `[JustinTse257MTR Server Notice]`,
    `🔴 "${params.targetName}"${refTagEn} submitted by ${params.submitterName} was declined.${reasonLineEn}`
  ].join("\n");
}

export function buildSafeVisibilityDiscordSummary(
  details?: Record<string, unknown>
): { zh: string; en: string } {
  const hasPageVisibilityChange = Boolean(
    (Array.isArray(details?.changedSections) && details.changedSections.length > 0) ||
      details?.suggestionBoardChanged ||
      (Array.isArray(details?.sections) && details.sections.length > 0) ||
      (typeof details?.section === "string" && details.section.trim().length > 0)
  );

  const rawChangedItemCount =
    typeof details?.changedItemCount === "number" && Number.isFinite(details.changedItemCount)
      ? Math.max(0, Math.floor(details.changedItemCount))
      : typeof details?.itemPath === "string" && details.itemPath.trim().length > 0
        ? 1
        : 0;

  const hasPackChange = Boolean(
    details?.packChanged ||
      rawChangedItemCount > 0 ||
      typeof details?.sortMode === "string" ||
      typeof details?.categoryCount === "number"
  );

  if (hasPageVisibilityChange && hasPackChange) {
    if (rawChangedItemCount > 0) {
      return {
        zh: `更新了頁面可見度與模組與資源包設定（${rawChangedItemCount} 項）`,
        en: `Updated page visibility and mod/resource pack settings (${rawChangedItemCount} item(s))`
      };
    }
    return {
      zh: "更新了頁面可見度與模組與資源包設定",
      en: "Updated page visibility and mod/resource pack settings"
    };
  }

  if (hasPackChange) {
    if (rawChangedItemCount > 0) {
      return {
        zh: `更新了模組與資源包設定（${rawChangedItemCount} 項）`,
        en: `Updated mod & resource pack settings (${rawChangedItemCount} item(s))`
      };
    }
    return {
      zh: "更新了模組與資源包設定",
      en: "Updated mod & resource pack settings"
    };
  }

  return {
    zh: "更新了頁面可見度設定",
    en: "Updated page & section visibility settings"
  };
}

export async function notifyAdminAuditLog(
  env: Env,
  entry: {
    actorName: string;
    actorRole: string;
    action: string;
    hkTime: string;
    summaryZh: string;
    summaryEn: string;
    details?: Record<string, unknown>;
    ownerOnly?: boolean;
  }
): Promise<boolean> {
  // Strictly send ONLY to private ADMIN_DISCORD_WEBHOOK_URL — never spam the public group
  const privateUrl = resolveAdminLogWebhook(env);
  if (!privateUrl) return false;

  // Anti-leakage guardrail: visibility updates (and owner-only private draft actions) MUST only send generalized summaries
  // — never expose targeted member display names, userIds, or allow/deny lists in Discord notifications.
  let safeZh = entry.summaryZh;
  let safeEn = entry.summaryEn;
  if (entry.action === "visibility_update") {
    const safeSummary = buildSafeVisibilityDiscordSummary(entry.details);
    safeZh = safeSummary.zh;
    safeEn = safeSummary.en;
  } else if (entry.ownerOnly && entry.action.startsWith("draft_")) {
    safeZh = "更新了草稿清單設定";
    safeEn = "Updated draft list settings";
  }

  const roleLabel = entry.actorRole === "owner" ? "主管理員 (Owner)" : "管理員 (Admin)";
  return postWebhook(privateUrl, {
    username: ADMIN_LOG_USERNAME,
    embeds: [
      {
        title: `🛡️ 管理員操作紀錄 / Admin Audit: ${entry.action}`,
        color: entry.actorRole === "owner" ? 0x0b3c5d : 0x7c3aed,
        fields: [
          { name: "操作人 / Actor", value: `**${entry.actorName}** (${roleLabel})`, inline: true },
          { name: "香港時間 / Time (HKT)", value: entry.hkTime, inline: true },
          { name: "變更摘要 (繁)", value: safeZh.slice(0, 900) },
          { name: "Summary (EN)", value: safeEn.slice(0, 900) }
        ],
        footer: { text: "JustinTse257MTR 伺服器 · Immutable Audit Log" }
      }
    ]
  });
}

/**
 * Sends a password-reset help request strictly to Admin Inbox (falls back to ADMIN_DISCORD_WEBHOOK_URL).
 * Never posts to PUBLIC_DISCORD_WEBHOOK_URL and never mutates any password.
 */
export async function notifyAdminPasswordResetRequest(
  env: Env,
  params: {
    displayName: string;
    accountFound: boolean;
    requestedAt: string;
    adminPortalUrl: string;
  }
): Promise<boolean> {
  const privateUrl =
    env.DISCORD_ADMIN_INBOX_WEBHOOK_URL?.trim() || env.ADMIN_DISCORD_WEBHOOK_URL?.trim();
  if (!privateUrl) return false;

  const hkTime = formatHkTime(params.requestedAt);
  return postWebhook(privateUrl, {
    username: ADMIN_INBOX_USERNAME,
    embeds: [
      {
        title: "🔑 [會員申請] 重設密碼協助 / [New Member] Password Reset Request",
        color: 0xd97706,
        description:
          "系統不會自動更改密碼。請核實該玩家身份後，前往後台「會員管理」手動重設密碼並透過 WhatsApp 告知新密碼。\nThe system does NOT reset passwords automatically. Please verify the player and reset their password in Admin → Members.",
        fields: [
          { name: "申請顯示名稱 / Display Name", value: `**${params.displayName.slice(0, 60)}**`, inline: true },
          {
            name: "帳號匹配 / Account Match",
            value: params.accountFound ? "已找到相符會員帳號 / Matched" : "未找到相符帳號 / Not found",
            inline: true
          },
          { name: "申請時間 / Time (HKT)", value: hkTime, inline: false },
          {
            name: "管理後台 / Admin Panel",
            value: `[前往會員管理 / Open Admin Members](${params.adminPortalUrl})`
          }
        ],
        footer: { text: "JustinTse257MTR 伺服器 · Admin-Only Security Alert" }
      }
    ]
  });
}

/**
 * Sends an admin-only notification when Owner directly creates a member account.
 * Never includes plaintext passwords and never posts to PUBLIC_DISCORD_WEBHOOK_URL.
 */
export async function notifyAdminUserCreated(
  env: Env,
  params: {
    actorName: string;
    displayName: string;
    role: string;
    status: string;
    mustChangePassword: boolean;
    createdAt: string;
  }
): Promise<boolean> {
  const privateUrl = resolveAdminLogWebhook(env);
  if (!privateUrl) return false;

  const hkTime = formatHkTime(params.createdAt);
  return postWebhook(privateUrl, {
    username: ADMIN_LOG_USERNAME,
    embeds: [
      {
        title: "🆕 後台直接建立會員帳號 / Account Created by Owner",
        color: 0x0f766e,
        fields: [
          { name: "建立者 / Created By", value: `**${params.actorName}**`, inline: true },
          { name: "新帳號名稱 / Display Name", value: `**${params.displayName}**`, inline: true },
          { name: "角色／狀態 / Role & Status", value: `${params.role} / ${params.status}`, inline: true },
          {
            name: "首次登入強制改密碼 / Must Change Password",
            value: params.mustChangePassword ? "是 / Yes" : "否 / No",
            inline: true
          },
          { name: "香港時間 / Time (HKT)", value: hkTime, inline: false }
        ],
        footer: { text: "JustinTse257MTR 伺服器 · Admin-Only Notification" }
      }
    ]
  });
}

/**
 * Player-facing public Discord notification when the modpack is published.
 * Strictly uses PUBLIC_DISCORD_WEBHOOK_URL (gracefully skips when unset).
 * Always includes both Primary and Backup portal URLs without Mainland/Overseas labels.
 */
export async function notifyPublicPackUpdate(
  env: Env,
  params: {
    summaryZh: string;
    summaryEn: string;
    changesZh: string[];
    changesEn: string[];
    portalUrl?: string;
  }
): Promise<boolean> {
  const publicUrl = env.PUBLIC_DISCORD_WEBHOOK_URL?.trim();
  if (!publicUrl) return false;

  const zhLines = params.changesZh.slice(0, 8).map((c) => `• ${c}`).join("\n");
  const enLines = params.changesEn.slice(0, 8).map((c) => `• ${c}`).join("\n");
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  if (zhLines) {
    fields.push({ name: "更新內容 (繁中)", value: zhLines.slice(0, 950), inline: false });
  }
  if (enLines) {
    fields.push({ name: "Changes (EN)", value: enLines.slice(0, 950), inline: false });
  }
  fields.push({
    name: "伺服器網站 / Portal",
    value: buildPublicDualLinksFieldValue(),
    inline: false
  });

  return postWebhook(publicUrl, {
    username: PUBLIC_UPDATE_USERNAME,
    embeds: [
      {
        title: "🚆 整合包已發佈新更新 / Modpack Update Published",
        color: 0x0b5394,
        description: `${params.summaryZh}\n${params.summaryEn}\n\n重開遊戲或執行桌面更新器即可自動同步！ / Restart Minecraft or run the desktop updater to sync automatically.`,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Public Update Channel" }
      }
    ]
  });
}

/**
 * Player-facing public Discord notification when a public player suggestion is approved/updated.
 * Strictly uses PUBLIC_DISCORD_WEBHOOK_URL (gracefully skips when unset).
 * Always includes both Primary and Backup portal URLs without Mainland/Overseas labels.
 */
export async function notifyPublicSuggestionApproved(
  env: Env,
  params: {
    issueNumber: number;
    targetName: string;
    decision: "approved" | "updated";
    portalUrl?: string;
  }
): Promise<boolean> {
  const publicUrl = env.PUBLIC_DISCORD_WEBHOOK_URL?.trim();
  if (!publicUrl) return false;

  const isApproved = params.decision === "approved";
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "項目 / Item", value: `**${params.targetName.slice(0, 140)}**`, inline: true }
  ];
  if (params.issueNumber > 0) {
    fields.push({ name: "編號 / Issue", value: `#${params.issueNumber}`, inline: true });
  }
  fields.push({
    name: "查看進度 / Suggestions Board",
    value: buildPublicDualLinksFieldValue("/?tab=suggestions"),
    inline: false
  });

  return postWebhook(publicUrl, {
    username: PUBLIC_UPDATE_USERNAME,
    embeds: [
      {
        title: isApproved
          ? "🟢 玩家建議已獲批核 / Player Suggestion Approved"
          : "🔵 模組更新建議已安排 / Mod Update Scheduled",
        color: isApproved ? 0x0f9d58 : 0x2563eb,
        description: isApproved
          ? `玩家建議的《${params.targetName}》已獲批核並加入更新隊列！\n"${params.targetName}" has been approved and queued for the next pack sync.`
          : `模組《${params.targetName}》的更新要求已獲安排！\nUpdate request for "${params.targetName}" has been scheduled.`,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · Public Update Channel" }
      }
    ]
  });
}
