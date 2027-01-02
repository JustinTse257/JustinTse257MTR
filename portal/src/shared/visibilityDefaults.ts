import type {
  PackCategory,
  SiteContentConfig,
  SiteFaqContext,
  SiteFaqItem,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "./types";

export const VISIBILITY_SECTIONS: readonly VisibilitySectionKey[] = [
  "site_maintenance",
  "server_connection",
  "install_sync",
  "install_sync_macos",
  "install_sync_windows",
  "install_sync_linux",
  "mods",
  "resourcepacks",
  "suggestions"
] as const;

export const ALL_VISIBILITY_ROLES: readonly VisibilityRole[] = [
  "admin",
  "approved",
  "pending",
  "guest"
] as const;

export const ADMIN_MANAGEABLE_ROLES: readonly VisibilityRole[] = [
  "approved",
  "pending",
  "guest"
] as const;

export const DEFAULT_VISIBILITY_MESSAGES: Record<VisibilitySectionKey, { zh: string; en: string }> = {
  site_maintenance: {
    zh: "網站維護中，請稍後再訪",
    en: "Site is under maintenance. Please check back soon."
  },
  server_connection: {
    zh: "登入並通過審批後即可查看伺服器連線位址",
    en: "Sign in and get approved to view the server address."
  },
  install_sync: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  install_sync_macos: {
    zh: "macOS 安裝指令維護中，暫未開放",
    en: "macOS sync command is temporarily unavailable."
  },
  install_sync_windows: {
    zh: "Windows 安裝指令維護中，暫未開放",
    en: "Windows sync command is temporarily unavailable."
  },
  install_sync_linux: {
    zh: "Linux 安裝指令維護中，暫未開放",
    en: "Linux sync command is temporarily unavailable."
  },
  mods: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  resourcepacks: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  },
  suggestions: {
    zh: "內容籌備中，稍後開放",
    en: "Content is being prepared. Check back soon."
  }
};

export const DEFAULT_MERGED_INSTALL_TERMINAL_ZH = "一鍵同步指令維護中，暫未開放";
export const DEFAULT_MERGED_INSTALL_TERMINAL_EN = "One-line sync commands are temporarily unavailable.";

export const DEFAULT_SERVER_CONN_ROLE_MESSAGES: VisibilityRoleMessages = {
  guest: {
    messageZh: "登入並通過審批後即可查看伺服器連線位址",
    messageEn: "Sign in and get approved to view the server address."
  },
  pending: {
    messageZh: "帳號審批通過後即可查看伺服器連線位址",
    messageEn: "Your account is pending approval. The server address will appear once approved."
  }
};

export const PACK_CATEGORY_SCHEMA_VERSION = 2;

export const DEFAULT_PACK_CATEGORIES: readonly PackCategory[] = [
  { id: "mtr-core", nameZh: "MTR 系列", nameEn: "MTR & Addons", order: 0 },
  { id: "library", nameZh: "前置 API", nameEn: "Libraries & APIs", order: 1 },
  { id: "performance", nameZh: "效能優化", nameEn: "Performance", order: 2 },
  { id: "visuals", nameZh: "畫面／光影", nameEn: "Visuals & Shaders", order: 3 },
  { id: "audio", nameZh: "音效", nameEn: "Audio", order: 4 },
  { id: "utility", nameZh: "實用輔助", nameEn: "Utilities", order: 5 },
  { id: "mtr-vehicles", nameZh: "列車／載具包", nameEn: "Trains & Vehicles", order: 6 },
  { id: "mtr-decor", nameZh: "站牌與裝飾包", nameEn: "Signs & Decor", order: 7 },
  { id: "general-pack", nameZh: "一般資源包", nameEn: "General Resource Packs", order: 8 }
];

export const DEFAULT_SUGGESTION_BLOCKED_ZH = "登入並通過管理員批核後即可提交建議與投票。";
export const DEFAULT_SUGGESTION_BLOCKED_EN =
  "Sign in with an approved member account to submit suggestions and vote.";

export const DEFAULT_SUGGESTION_BOARD_SETTINGS = {
  allowSubmitRoles: ["approved"] as Array<"approved" | "pending">,
  blockedMessageZh: DEFAULT_SUGGESTION_BLOCKED_ZH,
  blockedMessageEn: DEFAULT_SUGGESTION_BLOCKED_EN,
  blockedShowAuthButtons: true,
  anonymizeRoles: ["guest", "pending"] as Array<"guest" | "pending" | "approved">
};

export const HIGHLIGHT_PRESETS = [
  { key: "new_mod", tone: "featured" as const, zh: "✨ 新模組", en: "✨ New" },
  { key: "updated", tone: "info" as const, zh: "🔄 已更新", en: "🔄 Updated" },
  { key: "recommended", tone: "warning" as const, zh: "⭐ 推薦", en: "⭐ Recommended" }
] as const;

export const SITE_FAQ_CONTEXT_VALUES: readonly SiteFaqContext[] = [
  "general",
  "home:server",
  "home:install",
  "home:mods",
  "home:rps",
  "home:changelog",
  "suggestions"
] as const;

export interface SiteFaqContextGroup {
  groupZh: string;
  groupEn: string;
  options: ReadonlyArray<{ value: SiteFaqContext; labelZh: string; labelEn: string }>;
}

export const SITE_FAQ_CONTEXT_GROUPS: readonly SiteFaqContextGroup[] = [
  {
    groupZh: "通用",
    groupEn: "General",
    options: [{ value: "general", labelZh: "通用（不自動置頂）", labelEn: "General (no auto-pin)" }]
  },
  {
    groupZh: "首頁區塊",
    groupEn: "Home Sections",
    options: [
      { value: "home:server", labelZh: "伺服器連線與狀態", labelEn: "Server Connection & Status" },
      { value: "home:install", labelZh: "一鍵安裝與啟動器指南", labelEn: "One-Line Install & Launchers" },
      { value: "home:mods", labelZh: "模組清單", labelEn: "Mods List" },
      { value: "home:rps", labelZh: "資源包清單", labelEn: "Resource Packs List" },
      { value: "home:changelog", labelZh: "近期更新紀錄", labelEn: "Recent Updates" }
    ]
  },
  {
    groupZh: "其他分頁",
    groupEn: "Other Pages",
    options: [{ value: "suggestions", labelZh: "建議與意見回饋板", labelEn: "Suggestions & Feedback Board" }]
  }
] as const;

export const PRESET_DEVICES_FAQ_ID = "preset-faq-devices";

export const DEFAULT_FAQ_TAG_EN_MAP: Readonly<Record<string, string>> = {
  安裝: "Install",
  裝置: "Devices",
  存檔: "Saves",
  更新: "Updates",
  建議板: "Feedback",
  帳號: "Account",
  效能: "Performance",
  RAM: "RAM",
  資源包: "Resource Packs",
  材質: "Textures",
  自動套用: "Auto-Apply",
  建築: "Building",
  禮儀: "Etiquette"
};

export const DEFAULT_BUILTIN_RP_FAQ: SiteFaqItem = {
  id: "builtin-rp-guide",
  builtin: true,
  context: "home:rps",
  tags: ["資源包", "安裝"],
  tagsEn: ["Resource Packs", "Install"],
  questionZh: "遊戲「資源包」內見到粉紫色字、紅色底或無法移走代表什麼？",
  questionEn: "What do pink/purple text, red backgrounds, or locked items in Resource Packs mean?",
  answerZh:
    "1. 粉紫色字且無法移走（自動套用）：標示「自動套用」的伺服器核心資源包會由系統自動載入並鎖定，確保鐵路列車與站牌顯示一致，屬正常現象。\n2. 紅色底版本號提示（適用於較舊／較新版本）：部分資源包因跨版本寫法會於 1.19.4 出現紅底提示，實際已測試相容本服，無須理會或移除。\n3. 其餘可移動項目（手動啟用）：標示「手動啟用」的選配資源包會下載至清單中，隨時可於遊戲內「選項 → 資源包」自由移入啟用或移出停用。",
  answerEn:
    "1. Pink/purple locked entries (Auto-Apply): Core server resource packs marked Auto-Apply load automatically and stay locked so trains, signs, and assets match for everyone — this is expected.\n2. Red version warning banner: Some packs display an older/newer version warning in MC 1.19.4 due to pack format metadata. They are tested for this server and safe to keep enabled.\n3. Movable entries (Manual Enable): Optional packs marked Manual Enable appear in your in-game list — open Options → Resource Packs anytime to toggle them on or off."
};

export const DEFAULT_PRESET_FAQS: readonly SiteFaqItem[] = [
  {
    id: "preset-faq-saves",
    context: "home:install",
    tags: ["安裝", "存檔"],
    tagsEn: ["Install", "Saves"],
    questionZh: "會唔會覆蓋我原本嘅世界存檔、按鍵或模組？",
    questionEn: "Will this overwrite my existing worlds, keybinds, or mods?",
    answerZh:
      "不會！安裝程式預設會為本服建立完全獨立的遊戲資料夾，亦可於安裝選單中手動選擇現有設定檔。使用獨立資料夾時，首次安裝會自動複製你原本的按鍵設定與伺服器清單，之後同步更新亦絕不會覆蓋你的存檔或其他版本的模組。",
    answerEn:
      "No! By default the installer sets up a completely separate game folder for this server, or you can manually pick an existing launcher profile during setup. On first run it safely copies your keybinds and server list without touching your saves or other profiles."
  },
  {
    id: "preset-faq-updates",
    context: "home:install",
    tags: ["更新", "安裝"],
    tagsEn: ["Updates", "Install"],
    questionZh: "之後伺服器更新模組或資源包我要點做？",
    questionEn: "What should I do when the server updates mods or resource packs?",
    answerZh:
      "使用官方啟動器的玩家直接開啟遊戲便會自動同步最新版本；使用 TLauncher 或其他啟動器的玩家，只需雙擊桌面上的「更新 JustinTse257MTR」捷徑（會自動記住上次的位置，按 Enter 即可完成同步）。",
    answerEn:
      "On the Official Launcher, simply start the game and updates sync automatically. On TLauncher or other launchers, double-click the desktop shortcut \"Update JustinTse257MTR\" — it remembers your last folder, so just press Enter."
  },
  {
    id: "preset-faq-suggestions",
    context: "suggestions",
    tags: ["建議板", "帳號"],
    tagsEn: ["Feedback", "Account"],
    questionZh: "點樣建議新模組、資源包或催促更新？",
    questionEn: "How do I suggest a new mod, resource pack, or request a mod update?",
    answerZh:
      "瀏覽主頁清單無需登入；登入後（含待批核帳號）可即時複製安裝指令。如需提交建議、催更或查看進度板成員名稱，請註冊帳號並等待管理員批核，開通後即可於「建議板」提交及追蹤進度。",
    answerEn:
      "Browsing the home page requires no login, and signing in (including pending accounts) unlocks the install commands. To submit requests or view member names on the Board, register an account and wait for admin approval."
  },
  {
    id: "preset-faq-ram",
    context: "home:install",
    tags: ["效能", "RAM"],
    tagsEn: ["Performance", "RAM"],
    questionZh: "應該分配幾多記憶體 (RAM) 俾 Minecraft？",
    questionEn: "How much RAM should I allocate to Minecraft?",
    answerZh:
      "安裝程式會自動偵測你的電腦處理器、顯示卡類型與總記憶體，並建議最合適的容量（3G 至 8G，亦可輸入自訂數值）。日後亦隨時可在啟動器的遊戲記憶體設定中手動調整。",
    answerEn:
      "The installer automatically checks your CPU, graphics type, and total memory to recommend 3G–8G (custom values are also supported). You can change the memory limit anytime in your launcher settings."
  },
  DEFAULT_BUILTIN_RP_FAQ,
  {
    id: PRESET_DEVICES_FAQ_ID,
    context: "home:install",
    tags: ["安裝", "裝置"],
    tagsEn: ["Install", "Devices"],
    questionZh: "支援哪些系統與裝置？手機、平板或 Switch 入唔入到？",
    questionEn: "Which operating systems and devices are supported? Can I join on mobile, tablet, or Switch?",
    answerZh:
      "本服為 Minecraft Java 版 1.19.4（Fabric + MTR 模組服），按安裝方式分為三類：\n\n1. 首頁一鍵安裝支援（推薦）：Windows 10／11（含 ARM Windows）、macOS 10.15+（Apple Silicon／Intel）及 Linux（含 SteamOS／Steam Deck）。\n\n2. 進階手動匯入（視裝置與渲染器相容度而定，不設官方技術支援）：舊版 Windows（7／8.1，改用 HMCL 或 MultiMC）、ChromeOS（Linux 環境）、FreeBSD／OpenBSD，以及 Android（含鴻蒙 4 及以下：FCL／Zalith／Amethyst）、iOS／iPadOS（Amethyst-iOS 側載＋JIT）、HarmonyOS NEXT（AMCL）等第三方 Java 版啟動器。無須執行電腦指令，請改以匯入 .mrpack 並按機型調整渲染器（MTR 與 Sodium／Iris 於手機轉換層有機會破圖或閃退，建議 6GB–8GB RAM 以上）。\n\n3. 確定不支援：各平台基岩版（手機／平板／Switch／PS／Xbox）及封閉式 PvP 客戶端（如 Lunar／Badlion）。",
    answerEn:
      "This server runs Minecraft Java Edition 1.19.4 (Fabric + MTR modpack). Supported platforms fall into three categories:\n\n1. One-line installer on Home (Recommended): Windows 10/11 (including Windows on ARM), macOS 10.15+ (Apple Silicon/Intel), and Linux (including SteamOS/Steam Deck).\n\n2. Advanced manual import (depends on device and renderer compatibility; no official support): Legacy Windows (7/8.1, via HMCL or MultiMC), ChromeOS (Linux environment), FreeBSD/OpenBSD, and third-party Java launchers on Android (including HarmonyOS 4 and earlier: FCL/Zalith/Amethyst), iOS/iPadOS (Amethyst-iOS sideload + JIT), and HarmonyOS NEXT (AMCL). Do not run the desktop command — import the .mrpack file instead and tune your renderer per device (MTR and Sodium/Iris may glitch or crash on mobile translation layers; 6GB–8GB+ RAM recommended).\n\n3. Not supported: Bedrock Edition on any platform (mobile/tablet/Switch/PlayStation/Xbox) and closed PvP clients (such as Lunar or Badlion)."
  }
];

export const DEFAULT_SITE_CONTENT: SiteContentConfig = {
  announcementsEnabled: false,
  announcements: [],
  mapLink: {
    enabled: false,
    url: "",
    labelZh: "",
    labelEn: ""
  },
  faqEnabled: true,
  faqItems: [DEFAULT_BUILTIN_RP_FAQ],
  rulesEnabled: false,
  ruleItems: []
};



