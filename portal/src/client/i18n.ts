import type { Lang } from "../shared/types";

export const SITE_NAMES: Record<Lang, string> = {
  zh: "JustinTse257MTR 伺服器",
  en: "JustinTse257MTR Server"
};

export const DECLINE_PRESETS = [
  {
    id: "mtr4-only",
    zh: "僅支援 MTR 4（本服鎖定 MTR 3.2.2）",
    en: "MTR 4 only (Server locked to MTR 3.2.2)",
    bilingual: "僅支援 MTR 4（本服鎖定 MTR 3.2.2） / MTR 4 only (Server locked to MTR 3.2.2)"
  },
  {
    id: "no-1194",
    zh: "不支援 MC 1.19.4 Fabric",
    en: "No MC 1.19.4 Fabric version",
    bilingual: "不支援 MC 1.19.4 Fabric / No MC 1.19.4 Fabric version"
  },
  {
    id: "conflict",
    zh: "與現有模組衝突或影響伺服器穩定性",
    en: "Conflicts with existing mods or affects server stability",
    bilingual: "與現有模組衝突或影響伺服器穩定性 / Conflicts with existing mods or affects stability"
  },
  {
    id: "duplicate",
    zh: "已有相同功能或重複項目",
    en: "Duplicate or already covered by existing mods/packs",
    bilingual: "已有相同功能或重複項目 / Duplicate or already covered"
  }
];

export const MTR3_LOCKED_WARNING: Record<Lang, string> = {
  zh: "⚠️ 本服嚴格鎖定 MTR 3.2.2（MTR 4 與 1.19.4 Sodium 不相容且世界無法降級）。僅接受相容 MTR 3.2.2 的修復更新，請勿催促升級至 MTR 4！",
  en: "⚠️ This server is strictly locked to MTR 3.2.2 (MTR 4 is incompatible with 1.19.4 Sodium and worlds cannot be downgraded). Only MTR 3.2.2-compatible hotfixes are accepted."
};

export const SAFE_RESOURCE_SITES = [
  { name: "Modrinth", url: "https://modrinth.com/", tagZh: "首選安全", tagEn: "Recommended" },
  { name: "MTR Content DB", url: "https://addons.minecrafttransitrailway.com/", tagZh: "MTR 專用追加包", tagEn: "MTR Addons" },
  { name: "CurseForge", url: "https://www.curseforge.com/minecraft", tagZh: "老牌模組站", tagEn: "Classic Hub" },
  { name: "Planet Minecraft", url: "https://www.planetminecraft.com/texture-packs/", tagZh: "資源包", tagEn: "Resource Packs" }
];

const dict = {
  zh: {
    siteName: SITE_NAMES.zh,
    navHome: "首頁與清單",
    navSuggestions: "建議與進度板",
    navAdmin: "管理後台",
    lockBanner: "嚴格鎖定：MC 1.19.4 · Fabric Loader >= 0.18.4 · MTR 3.2.2（切勿升去 MTR 4）",
    loginBtn: "會員登入 / 註冊",
    adminLoginBtn: "管理員登入",
    logoutBtn: "登出",
    copied: "已複製！",
    copy: "一鍵複製",
    loading: "載入中...",
    refresh: "重新整理",
    heroTitle: "一鍵自動同步模組與資源包",
    heroSubtitle: "支援官方啟動器、TLauncher、Prism Launcher、HMCL 等。獨立資料夾安裝，絕不覆蓋你原本的世界存檔與 Mod。",
    macInstallLabel: "macOS 終端機（1 行安裝）",
    winInstallLabel: "Windows PowerShell（1 行安裝）",
    closeLauncherTip: "安裝前請先完全關閉 Minecraft 啟動器；安裝程式會自動繼承原有按鍵與伺服器列表。",
    recommendedLaunchers: "推薦第三方啟動器（可選）：",
    tabMods: "模組清單 (Mods)",
    tabRps: "資源包清單 (Resource Packs)",
    searchFilterPlaceholder: "搜尋名稱或檔名...",
    sideBoth: "雙端 (Both)",
    sideClient: "純客戶端 (Client)",
    rpAuto: "強制自動加載 (Paxi)",
    rpOptional: "可選預載 (Optional)",
    noRpsYet: "暫時未有已發佈嘅資源包。管理員可於後台從 Modrinth 加入或直接上傳 .zip！",
    sourceLink: "來源",
    // Auth
    memberLoginTitle: "會員登入",
    memberRegisterTitle: "自助註冊會員",
    adminLoginTitle: "管理員登入",
    displayNameLabel: "顯示名稱（2–20 字元，唯一不可重複）",
    passwordLabel: "密碼（至少 6 碼）",
    inviteCodeLabel: "群組暗號（必填）",
    submitLogin: "登入",
    submitRegister: "提交註冊申請",
    switchToRegister: "未有帳號？立即註冊",
    switchToLogin: "已有帳號？返回登入",
    pendingBannerTitle: "帳號待管理員批核中",
    pendingBannerDesc: "你已成功註冊並登入，待管理員批核後即可提交模組／資源包建議與催更。",
    copyNotifyAdmin: "一鍵複製通知管理員訊息（WhatsApp）",
    registerSuccessTitle: "註冊申請已提交！",
    registerSuccessNote: "你的帳號目前為「待管理員批核」狀態。如管理員有設定 Discord 通知，系統已自動推送；你亦可以複製下方訊息貼入 WhatsApp 提醒管理員：",
    // Suggestions
    suggestSectionTitle: "提交建議或催促更新",
    suggestNeedLogin: "瀏覽清單與進度板免登入；如需提交建議或催更，請先登入已獲批核嘅會員帳號。",
    typeNewMod: "建議新模組",
    typeNewRp: "建議新資源包",
    typeModUpdate: "催促更新模組",
    modrinthSearchPlaceholder: "搜尋 Modrinth 模組（已自動鎖定 1.19.4 Fabric）...",
    modrinthRpSearchPlaceholder: "搜尋 Modrinth 資源包...",
    only1194Toggle: "只限 1.19.4",
    allVersionsToggle: "全部版本",
    searchBtn: "搜尋",
    selectFromSearch: "套用此項目",
    targetNameLabel: "項目名稱",
    targetUrlLabel: "來源連結（Modrinth / GitHub / CurseForge / 其他，可選）",
    notesLabel: "補充說明／用途（可選）",
    selectExistingMod: "選擇現有模組",
    currentLockedVer: "目前鎖定版本",
    submitSuggestionBtn: "提交建議",
    submitting: "提交中...",
    safeSitesTitle: "安全搵資源網站",
    safeSitesTip: "相容性提醒：模組必選 MC 1.19.4 + Fabric 且相容 MTR 3.2.2；資源包切勿選 MTR 4 專用版本。",
    boardTitle: "公開建議與更新進度板",
    filterAll: "全部",
    filterMine: "只看我的提交",
    statusPending: "待審核",
    statusApproved: "已通過並加入",
    statusUpdated: "已更新",
    statusDeclined: "未通過",
    declineReasonLabel: "拒絕原因：",
    upvotesLabel: "催更",
    noSuggestions: "暫時未有相關建議紀錄。",
    // Admin
    adminTabMembers: "會員管理",
    adminTabModrinth: "Modrinth 搜尋",
    adminTabExternal: "外部連結 / 上傳 ZIP",
    adminTabManage: "現有項目與檢查更新",
    adminTabReview: "建議審批",
    queueTitle: "待發佈批量隊列",
    queueEmpty: "目前隊列為空。從左側搜尋、上傳、更新檢查或建議審批加入項目，再一次過發佈。",
    publishAllBtn: "發佈全部變更（單次 Workflow）",
    publishing: "正在觸發批量同步...",
    clearQueue: "清空隊列",
    pendingMembersTitle: "待批核註冊名單",
    activeMembersTitle: "已開通／停用會員名單",
    approveBtn: "批核開通",
    rejectDeleteBtn: "拒絕／刪除",
    disableBtn: "停用",
    enableBtn: "重新啟用",
    resetPwdBtn: "重設密碼",
    addToQueue: "加入隊列",
    checkUpdatesBtn: "檢查模組更新",
    checkingUpdates: "查詢 Modrinth 中...",
    mtr4RiskBadge: "MTR 4 風險",
    upToDate: "已是最新 (MTR 3)",
    safeUpdateAvailable: "有安全更新",
    onlyMtr4Newer: "僅有 MTR 4 新版（略過）",
    moveToAuto: "改為 Paxi 自動加載",
    moveToOptional: "改為可選預載",
    deleteSelected: "批量加入刪除隊列",
    uploadZipTitle: "拖拉上傳本地 .zip 資源包至 GitHub Releases",
    uploadZipHint: "支援最大 80MB .zip 檔案，自動上傳至 resourcepacks Release 並加入隊列。",
    externalUrlTitle: "貼上外部連結（GitHub Releases / CurseForge / 直鏈 .zip 或 .jar）",
    aternosModalTitle: "🚀 已觸發單次批量同步！Aternos 同步待辦卡",
    aternosNoChanges: "本次變更全部屬於純客戶端模組或資源包，無需改動 Aternos 伺服器！",
    aternosReminder: "以下為本次有變動的「雙端 (Both)」模組，請喺 Aternos 同步更新；純客戶端模組（如 Paxi）與資源包無需裝上 Aternos：",
    openAternos: "打開 Aternos Mods 頁面",
    openWorkflow: "查看 GitHub Actions 進度",
    whatsappModalTitle: "審批完成！一鍵複製 WhatsApp 雙語通知文案",
    declineModalTitle: "填寫拒絕原因",
    confirmDecline: "確認拒絕並關閉",
    cancel: "取消",
    close: "關閉"
  },
  en: {
    siteName: SITE_NAMES.en,
    navHome: "Home & Pack",
    navSuggestions: "Suggestions & Board",
    navAdmin: "Admin Panel",
    lockBanner: "Strictly Locked: MC 1.19.4 · Fabric Loader >= 0.18.4 · MTR 3.2.2 (Do NOT upgrade to MTR 4)",
    loginBtn: "Sign In / Register",
    adminLoginBtn: "Admin Login",
    logoutBtn: "Sign Out",
    copied: "Copied!",
    copy: "Copy",
    loading: "Loading...",
    refresh: "Refresh",
    heroTitle: "One-Line Auto-Sync Modpack & Resource Packs",
    heroSubtitle: "Supports Official Launcher, TLauncher, Prism Launcher, HMCL & more. Installs into an isolated folder without overwriting your worlds or mods.",
    macInstallLabel: "macOS Terminal (1-Line Install)",
    winInstallLabel: "Windows PowerShell (1-Line Install)",
    closeLauncherTip: "Close your Minecraft Launcher completely before installing. Keybinds & server list are inherited automatically.",
    recommendedLaunchers: "Recommended Launchers (Optional):",
    tabMods: "Mods List",
    tabRps: "Resource Packs",
    searchFilterPlaceholder: "Filter by name or filename...",
    sideBoth: "Both (Server + Client)",
    sideClient: "Client Only",
    rpAuto: "Auto-Loaded (Paxi)",
    rpOptional: "Optional Preload",
    noRpsYet: "No resource packs published yet. Admins can add them from Modrinth or upload .zip files in the Admin Panel.",
    sourceLink: "Source",
    // Auth
    memberLoginTitle: "Member Sign In",
    memberRegisterTitle: "Member Registration",
    adminLoginTitle: "Admin Login",
    displayNameLabel: "Display Name (2–20 chars, unique)",
    passwordLabel: "Password (min 6 chars)",
    inviteCodeLabel: "Group Invite Code (Required)",
    submitLogin: "Sign In",
    submitRegister: "Submit Registration",
    switchToRegister: "Need an account? Register now",
    switchToLogin: "Already registered? Sign in",
    pendingBannerTitle: "Account Pending Admin Approval",
    pendingBannerDesc: "Your account is created and signed in. Once an admin approves it, you can submit suggestions and update requests.",
    copyNotifyAdmin: "Copy Message to Notify Admin (WhatsApp)",
    registerSuccessTitle: "Registration Submitted!",
    registerSuccessNote: "Your account is pending admin approval. If Discord notifications are enabled, the admin has been alerted. You can also copy the message below for WhatsApp:",
    // Suggestions
    suggestSectionTitle: "Submit Suggestion or Update Request",
    suggestNeedLogin: "Browsing is public. Please sign in with an approved member account to submit suggestions or upvote updates.",
    typeNewMod: "New Mod",
    typeNewRp: "New Resource Pack",
    typeModUpdate: "Update Mod Version",
    modrinthSearchPlaceholder: "Search Modrinth mods (locked to 1.19.4 Fabric)...",
    modrinthRpSearchPlaceholder: "Search Modrinth resource packs...",
    only1194Toggle: "1.19.4 Only",
    allVersionsToggle: "All Versions",
    searchBtn: "Search",
    selectFromSearch: "Use This Item",
    targetNameLabel: "Item Name",
    targetUrlLabel: "Source URL (Modrinth / GitHub / CurseForge / Other, optional)",
    notesLabel: "Notes / Reason (optional)",
    selectExistingMod: "Select Existing Mod",
    currentLockedVer: "Current Locked Version",
    submitSuggestionBtn: "Submit Request",
    submitting: "Submitting...",
    safeSitesTitle: "Safe Resource Sites",
    safeSitesTip: "Compatibility note: Mods must support MC 1.19.4 + Fabric + MTR 3.2.2. Avoid MTR 4-only resource packs.",
    boardTitle: "Public Suggestions & Update Progress Board",
    filterAll: "All",
    filterMine: "My Submissions",
    statusPending: "Pending",
    statusApproved: "Approved & Added",
    statusUpdated: "Updated",
    statusDeclined: "Declined",
    declineReasonLabel: "Decline Reason:",
    upvotesLabel: "Upvotes",
    noSuggestions: "No suggestion records found.",
    // Admin
    adminTabMembers: "Members",
    adminTabModrinth: "Modrinth Search",
    adminTabExternal: "External URL / Upload ZIP",
    adminTabManage: "Inventory & Check Updates",
    adminTabReview: "Review Suggestions",
    queueTitle: "Pending Batch Publish Queue",
    queueEmpty: "Queue is empty. Add mods, resource packs, updates, moves, or removals to publish in one workflow run.",
    publishAllBtn: "Publish All Changes (Single Workflow)",
    publishing: "Dispatching batch sync...",
    clearQueue: "Clear Queue",
    pendingMembersTitle: "Pending Member Approvals",
    activeMembersTitle: "Approved / Disabled Members",
    approveBtn: "Approve",
    rejectDeleteBtn: "Reject / Delete",
    disableBtn: "Disable",
    enableBtn: "Re-enable",
    resetPwdBtn: "Reset Password",
    addToQueue: "Add to Queue",
    checkUpdatesBtn: "Check Mod Updates",
    checkingUpdates: "Checking Modrinth...",
    mtr4RiskBadge: "MTR 4 Risk",
    upToDate: "Up to date (MTR 3)",
    safeUpdateAvailable: "Safe Update Available",
    onlyMtr4Newer: "Newer is MTR 4 only (skip)",
    moveToAuto: "Move to Paxi Auto-Load",
    moveToOptional: "Move to Optional",
    deleteSelected: "Queue Selected for Removal",
    uploadZipTitle: "Drag & Drop Local .zip Resource Pack to GitHub Releases",
    uploadZipHint: "Supports .zip up to 80MB. Uploads to the fixed resourcepacks Release and queues it automatically.",
    externalUrlTitle: "Paste External URL (GitHub Releases / CurseForge / Direct .zip or .jar)",
    aternosModalTitle: "🚀 Batch Sync Triggered! Aternos Sync Checklist",
    aternosNoChanges: "All changes in this batch are client-only mods or resource packs. No Aternos server changes required!",
    aternosReminder: "The following dual-side (Both) mods changed — please sync them in Aternos. Client-only mods (e.g. Paxi) and resource packs do not need to be added to Aternos:",
    openAternos: "Open Aternos Mods",
    openWorkflow: "View GitHub Actions Run",
    whatsappModalTitle: "Resolved! Copy Bilingual WhatsApp Announcement",
    declineModalTitle: "Provide Decline Reason",
    confirmDecline: "Confirm Decline & Close",
    cancel: "Cancel",
    close: "Close"
  }
} as const;

export type Dict = (typeof dict)["zh"];

export function getDict(lang: Lang): Record<keyof Dict, string> {
  return dict[lang];
}

const STORAGE_KEY = "justintse257mtr_portal_lang";

export function loadSavedLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "zh") return saved;
  } catch {
    // ignore
  }
  return "zh";
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}
