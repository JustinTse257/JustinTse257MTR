import type { SuggestionStatus, SuggestionType } from "../shared/types";
import type { Env } from "./types";

function formatHkTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("zh-HK", {
      timeZone: "Asia/Hong_Kong",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date(iso)) + " (HKT)";
  } catch {
    return iso;
  }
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
  params: { displayName: string; createdAt: string; adminPortalUrl: string }
): Promise<boolean> {
  const webhookUrl = env.ADMIN_DISCORD_WEBHOOK_URL?.trim() || env.DISCORD_WEBHOOK_URL?.trim();
  if (!webhookUrl) return false;

  const hkTime = formatHkTime(params.createdAt);
  return postWebhook(webhookUrl, {
    username: "JustinTse257MTR 伺服器 Portal",
    embeds: [
      {
        title: "👤 新會員註冊待批核 / New Member Registration Pending",
        color: 0xd97706,
        fields: [
          { name: "申請名稱 / Display Name", value: `**${params.displayName}**`, inline: true },
          { name: "申請時間 / Time", value: hkTime, inline: true },
          {
            name: "管理後台審批 / Admin Approval",
            value: `[前往會員管理分頁 / Open Admin Members](${params.adminPortalUrl})`
          }
        ],
        footer: { text: "JustinTse257MTR 伺服器 · JustinTse257MTR Server" }
      }
    ]
  });
}

const TYPE_LABELS: Record<SuggestionType, { zh: string; en: string }> = {
  mod: { zh: "建議新模組", en: "New Mod Suggestion" },
  resourcepack: { zh: "建議新資源包", en: "New Resource Pack" },
  "mod-update": { zh: "催促更新模組", en: "Mod Update Request" }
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
  if (!env.DISCORD_WEBHOOK_URL?.trim()) return false;
  const label = TYPE_LABELS[params.type];
  const title = params.deduplicated
    ? `🔔 模組催更 +1 / Mod Update +1 (#${params.issueNumber})`
    : `📬 新玩家建議 / New Suggestion (#${params.issueNumber})`;

  const fields = [
    { name: "類型 / Type", value: `${label.zh} / ${label.en}`, inline: true },
    { name: "提交者 / Submitted By", value: params.submitterName, inline: true },
    { name: "項目 / Target", value: params.targetUrl ? `[${params.targetName}](${params.targetUrl})` : params.targetName }
  ];
  if (params.notes) {
    fields.push({ name: "備註 / Notes", value: params.notes.slice(0, 400) });
  }
  fields.push({ name: "GitHub Issue", value: `[#${params.issueNumber}](${params.issueUrl})`, inline: true });

  return postWebhook(env.DISCORD_WEBHOOK_URL, {
    username: "JustinTse257MTR 伺服器 Portal",
    embeds: [
      {
        title,
        color: params.deduplicated ? 0x2563eb : 0x0b5394,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · JustinTse257MTR Server" }
      }
    ]
  });
}

export async function notifyDiscordResolution(
  env: Env,
  params: {
    issueNumber: number;
    issueUrl: string;
    targetName: string;
    submitterName: string;
    decision: Exclude<SuggestionStatus, "pending">;
    reason?: string;
  }
): Promise<boolean> {
  if (!env.DISCORD_WEBHOOK_URL?.trim()) return false;

  const statusMeta = {
    approved: { zh: "🟢 已通過並加入", en: "Approved & Added", color: 0x0f9d58 },
    updated: { zh: "🔵 已更新版本", en: "Updated", color: 0x2563eb },
    declined: { zh: "🔴 未通過", en: "Declined", color: 0xc8102e }
  }[params.decision];

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "項目 / Item", value: params.targetName, inline: true },
    { name: "提交者 / Submitter", value: params.submitterName, inline: true },
    { name: "狀態 / Status", value: `${statusMeta.zh} / ${statusMeta.en}`, inline: false }
  ];
  if (params.reason) {
    fields.push({ name: "管理員備註／原因 / Admin Note", value: params.reason.slice(0, 500) });
  }
  fields.push({ name: "詳情 / Issue", value: `[#${params.issueNumber}](${params.issueUrl})` });

  return postWebhook(env.DISCORD_WEBHOOK_URL, {
    username: "JustinTse257MTR 伺服器 Portal",
    embeds: [
      {
        title: `📢 建議審批結果 / Suggestion Decision (#${params.issueNumber})`,
        color: statusMeta.color,
        fields,
        footer: { text: "JustinTse257MTR 伺服器 · JustinTse257MTR Server" }
      }
    ]
  });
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

  if (params.decision === "approved") {
    return [
      `【JustinTse257MTR 伺服器 通知】`,
      `🟢 ${params.submitterName} 建議的《${params.targetName}》（#${params.issueNumber}）已獲批核並加入更新隊列！待同步完成後，開 Game 或執行桌面更新器即可自動同步。${reasonLineZh}`,
      ``,
      `[JustinTse257MTR Server Notice]`,
      `🟢 "${params.targetName}" (#${params.issueNumber}) suggested by ${params.submitterName} has been approved and queued! Once published, restart Minecraft or run the desktop updater to sync automatically.${reasonLineEn}`
    ].join("\n");
  }
  if (params.decision === "updated") {
    return [
      `【JustinTse257MTR 伺服器 通知】`,
      `🔵 ${params.submitterName} 催更的《${params.targetName}》（#${params.issueNumber}）已安排更新！待同步完成後，開 Game 或執行桌面更新器即可自動更新。${reasonLineZh}`,
      ``,
      `[JustinTse257MTR Server Notice]`,
      `🔵 Update request for "${params.targetName}" (#${params.issueNumber}) by ${params.submitterName} has been scheduled! Restart Minecraft or run the desktop updater once published.${reasonLineEn}`
    ].join("\n");
  }
  return [
    `【JustinTse257MTR 伺服器 通知】`,
    `🔴 ${params.submitterName} 提交的《${params.targetName}》（#${params.issueNumber}）暫未獲通過。${reasonLineZh}`,
    ``,
    `[JustinTse257MTR Server Notice]`,
    `🔴 "${params.targetName}" (#${params.issueNumber}) submitted by ${params.submitterName} was declined.${reasonLineEn}`
  ].join("\n");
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
    ownerOnly?: boolean;
  }
): Promise<boolean> {
  // Strictly send ONLY to private ADMIN_DISCORD_WEBHOOK_URL — never spam the public group
  const privateUrl = env.ADMIN_DISCORD_WEBHOOK_URL?.trim();
  if (!privateUrl) return false;

  // Anti-leakage guardrail: visibility updates (and owner-only private draft actions) MUST only send generalized summaries
  // — never expose targeted member display names, userIds, or allow/deny lists in Discord notifications.
  let safeZh = entry.summaryZh;
  let safeEn = entry.summaryEn;
  if (entry.action === "visibility_update") {
    safeZh = "更新了頁面可見度設定";
    safeEn = "Updated page & section visibility settings";
  } else if (entry.ownerOnly && entry.action.startsWith("draft_")) {
    safeZh = "更新了草稿清單設定";
    safeEn = "Updated draft list settings";
  }

  const roleLabel = entry.actorRole === "owner" ? "主管理員 (Owner)" : "管理員 (Admin)";
  return postWebhook(privateUrl, {
    username: "JustinTse257MTR 審計通知 / Audit",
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
 * Sends a password-reset help request strictly to ADMIN_DISCORD_WEBHOOK_URL.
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
  const privateUrl = env.ADMIN_DISCORD_WEBHOOK_URL?.trim();
  if (!privateUrl) return false;

  const hkTime = formatHkTime(params.requestedAt);
  return postWebhook(privateUrl, {
    username: "JustinTse257MTR 密碼重設申請 / Password Reset",
    embeds: [
      {
        title: "🔑 會員申請重設密碼 / Password Reset Request",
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
  const privateUrl = env.ADMIN_DISCORD_WEBHOOK_URL?.trim();
  if (!privateUrl) return false;

  const hkTime = formatHkTime(params.createdAt);
  return postWebhook(privateUrl, {
    username: "JustinTse257MTR 帳號管理 / Account Admin",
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
  if (params.portalUrl) {
    fields.push({
      name: "伺服器網站 / Portal",
      value: `[開啟整合包與更新說明 / Open Server Portal](${params.portalUrl})`,
      inline: false
    });
  }

  return postWebhook(publicUrl, {
    username: "JustinTse257MTR 伺服器更新通知",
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
    { name: "項目 / Item", value: `**${params.targetName.slice(0, 140)}**`, inline: true },
    { name: "編號 / Issue", value: `#${params.issueNumber}`, inline: true }
  ];
  if (params.portalUrl) {
    fields.push({
      name: "查看進度 / Board",
      value: `[前往建議板 / Open Suggestions Board](${params.portalUrl})`,
      inline: false
    });
  }

  return postWebhook(publicUrl, {
    username: "JustinTse257MTR 伺服器更新通知",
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
