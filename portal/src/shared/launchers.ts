export type LauncherCategory = "auto" | "multi-instance";
export type LauncherAccountType = "microsoft" | "offline-or-microsoft";
export type LauncherAccountFilter = "all" | "microsoft" | "offline";

export interface LauncherGuideEntry {
  id: string;
  name: string;
  nameZh: string;
  category: LauncherCategory;
  accountType: LauncherAccountType;
  /** Group B popular launchers shown by default (top 7); false = shown under "+12 more" */
  popular?: boolean;
  /** Highlighted in the collapsible "Need a Launcher?" recommendation card */
  recommended?: boolean;
  officialUrl?: string;
  officialUrlLabel?: string;
  keywords: string[];
  warningZh?: string;
  warningEn?: string;
  stepsZh: string[];
  stepsEn: string[];
}

export const LAUNCHER_GUIDES: LauncherGuideEntry[] = [
  // ─── Group A: 全自動偵測與設定（9 款）────────────────────────────────────────
  {
    id: "official",
    name: "Official Minecraft Launcher",
    nameZh: "官方 Minecraft Launcher",
    category: "auto",
    accountType: "microsoft",
    recommended: true,
    officialUrl: "https://www.minecraft.net/",
    officialUrlLabel: "minecraft.net",
    keywords: ["official", "vanilla", "mojang", "microsoft", "官方", "正版", "原版"],
    stepsZh: [
      "先安裝 Minecraft 1.19.4 的 Fabric Loader（≥ 0.18.4），確認能在啟動器內見到 Fabric 版本後，完全關閉官方啟動器。",
      "執行網站上方的一行安裝指令，選擇預設 [0] 即可自動建立獨立的 JustinTse257MTR 設定檔與專屬資料夾。",
      "無需手動開啟版本隔離；日後開啟官方啟動器選擇 JustinTse257MTR 遊玩即會自動同步更新。"
    ],
    stepsEn: [
      "Install Fabric Loader (≥ 0.18.4) for Minecraft 1.19.4, verify it appears in the launcher, then close the Official Launcher completely.",
      "Run the one-line installer above and press Enter for default [0] to automatically create an isolated JustinTse257MTR profile and folder.",
      "No manual version isolation is needed; launch the JustinTse257MTR profile to auto-sync updates."
    ]
  },
  {
    id: "prism",
    name: "Prism Launcher",
    nameZh: "Prism Launcher",
    category: "auto",
    accountType: "microsoft",
    recommended: true,
    officialUrl: "https://prismlauncher.org/",
    officialUrlLabel: "prismlauncher.org",
    keywords: ["prism", "prismlauncher", "開源", "推薦", "多實例"],
    stepsZh: [
      "在 Prism Launcher 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例（天生獨立實例隔離，互不干擾），然後完全關閉 Prism。",
      "執行網站上方的一行安裝指令，安裝器會自動偵測所有 Prism 實例與分類，直接選擇目標實例。",
      "安裝器會自動寫入 unsup.jar 與 JVM 參數；開啟該實例即自動同步模組與資源包。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in Prism Launcher (natively isolated per instance), then close Prism completely.",
      "Run the one-line installer above — it auto-detects all Prism instances and groups; pick your target instance.",
      "The installer configures unsup.jar and JVM arguments automatically; launch the instance to auto-sync."
    ]
  },
  {
    id: "freesm",
    name: "Freesm Launcher",
    nameZh: "Freesm Launcher",
    category: "auto",
    accountType: "offline-or-microsoft",
    recommended: true,
    officialUrl: "https://freesmlauncher.org/",
    officialUrlLabel: "freesmlauncher.org",
    keywords: ["freesm", "prism", "離線", "offline", "開源", "推薦", "多實例"],
    stepsZh: [
      "在 Freesm Launcher 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例（與 Prism 同架構，支援離線與 Microsoft 帳號），隨後完全關閉啟動器。",
      "執行網站上方的一行安裝指令，安裝器會自動偵測 Freesm 實例，直接選取目標實例即可自動寫入 unsup.jar 與 JVM 參數。",
      "重新開啟 Freesm 啟動該實例，即會自動同步本服模組與資源包。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in Freesm Launcher (Prism-based, supports offline & Microsoft accounts), then close it completely.",
      "Run the one-line installer above — it auto-detects Freesm instances and writes unsup.jar and JVM arguments automatically.",
      "Reopen Freesm and launch the instance to auto-sync mods and resource packs."
    ]
  },
  {
    id: "sklauncher",
    name: "SKlauncher",
    nameZh: "SKlauncher",
    category: "auto",
    accountType: "offline-or-microsoft",
    recommended: true,
    officialUrl: "https://skmedix.pl/",
    officialUrlLabel: "skmedix.pl",
    keywords: ["sklauncher", "sk", "skmedix", "離線", "offline", "4.0", "推薦"],
    warningZh:
      "安全提醒：執行外部安裝器前必先完全關閉 SKlauncher，且僅從唯一官網 https://skmedix.pl/ 下載（切勿從山寨網下載以防木馬）。若已勾選「使用獨立實例資料夾」或使用 SKlauncher 4.0，請於安裝器選擇該實例資料夾並確認 JVM 參數含 -javaagent:unsup.jar。",
    warningEn:
      "Important: Fully close SKlauncher before running the installer, and ONLY download from the official site https://skmedix.pl/ (avoid fake mirror sites). If you enabled an isolated instance folder or use SKlauncher 4.0, select that instance directory in the installer and verify JVM arguments include -javaagent:unsup.jar.",
    stepsZh: [
      "在 SKlauncher 建立 MC 1.19.4 + Fabric ≥ 0.18.4 安裝檔（可使用標準 .minecraft 或自訂實例目錄），完成後完全關閉 SKlauncher。",
      "執行網站上方的一行安裝指令；若使用獨立實例目錄（含 SKlauncher 4.0），請在安裝器選擇該 1.19.4 Fabric 實例資料夾。",
      "重新開啟 SKlauncher，確認該設定檔的 JVM 參數包含 -javaagent:unsup.jar 後啟動遊戲。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 installation in SKlauncher (standard .minecraft or custom instance folder), then close SKlauncher completely.",
      "Run the one-line installer above; if using an isolated instance directory (including SKlauncher 4.0), pick that exact instance folder.",
      "Reopen SKlauncher, confirm JVM arguments include -javaagent:unsup.jar, and launch."
    ]
  },
  {
    id: "multimc",
    name: "MultiMC",
    nameZh: "MultiMC",
    category: "auto",
    accountType: "microsoft",
    officialUrl: "https://multimc.org/",
    officialUrlLabel: "multimc.org",
    keywords: ["multimc", "mmc", "多實例", "開源"],
    warningZh: "註：MultiMC 不支援 component JSON，安裝器會直接於實例的 instance.cfg 寫入 JVM arguments（-javaagent:unsup.jar）。",
    warningEn: "Note: MultiMC does not support component JSON; the installer writes -javaagent:unsup.jar directly into the instance's instance.cfg JVM arguments.",
    stepsZh: [
      "在 MultiMC 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例，然後完全關閉 MultiMC。",
      "執行網站上方的一行安裝指令，安裝器會自動偵測 MultiMC 實例並寫入 unsup.jar 與 JVM 參數。",
      "重新開啟 MultiMC 啟動該實例即可自動同步最新模組與資源包。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in MultiMC, then close MultiMC completely.",
      "Run the one-line installer above — it auto-detects MultiMC instances and configures unsup.jar and JVM arguments.",
      "Reopen MultiMC and launch the instance to auto-sync."
    ]
  },
  {
    id: "polymc",
    name: "PolyMC",
    nameZh: "PolyMC",
    category: "auto",
    accountType: "microsoft",
    officialUrl: "https://polymc.org/",
    officialUrlLabel: "polymc.org",
    keywords: ["polymc", "poly", "多實例", "multimc"],
    stepsZh: [
      "在 PolyMC 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例，完成後完全關閉 PolyMC。",
      "執行網站上方的一行安裝指令，選擇安裝器自動偵測到的 PolyMC 實例。",
      "重新開啟 PolyMC 啟動該實例即會自動同步。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in PolyMC, then close PolyMC completely.",
      "Run the one-line installer above and pick the auto-detected PolyMC instance.",
      "Reopen PolyMC and launch the instance to auto-sync."
    ]
  },
  {
    id: "elyprism",
    name: "ElyPrismLauncher",
    nameZh: "ElyPrismLauncher",
    category: "auto",
    accountType: "offline-or-microsoft",
    officialUrl: "https://github.com/ElyPrismLauncher/ElyPrismLauncher",
    officialUrlLabel: "github.com/ElyPrismLauncher",
    keywords: ["elyprism", "ely.by", "prism", "離線", "offline", "多實例"],
    stepsZh: [
      "在 ElyPrismLauncher 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例，完成後完全關閉啟動器。",
      "執行網站上方的一行安裝指令，安裝器會自動偵測 ElyPrismLauncher 實例並寫入 unsup.jar 與 JVM 參數。",
      "重新開啟 ElyPrismLauncher 並啟動該實例，即可自動同步最新整合包。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in ElyPrismLauncher, then close the launcher completely.",
      "Run the one-line installer above — it auto-detects ElyPrismLauncher instances and sets up unsup.jar and JVM arguments.",
      "Reopen ElyPrismLauncher and launch the instance to auto-sync."
    ]
  },
  {
    id: "ultimmc",
    name: "UltimMC",
    nameZh: "UltimMC",
    category: "auto",
    accountType: "offline-or-microsoft",
    officialUrl: "https://github.com/UltimMC/Launcher",
    officialUrlLabel: "github.com/UltimMC",
    keywords: ["ultimmc", "multimc", "離線", "offline", "多實例"],
    stepsZh: [
      "在 UltimMC 建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例，然後完全關閉 UltimMC。",
      "執行網站上方的一行安裝指令，安裝器會自動偵測 UltimMC 實例並寫入 unsup.jar 與 JVM 參數。",
      "重新開啟 UltimMC 啟動該實例即可自動同步更新。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance in UltimMC, then close UltimMC completely.",
      "Run the one-line installer above — it auto-detects UltimMC instances and configures unsup.jar and JVM arguments.",
      "Reopen UltimMC and launch the instance to auto-sync."
    ]
  },
  {
    id: "tlauncher",
    name: "TLauncher",
    nameZh: "TLauncher",
    category: "auto",
    accountType: "offline-or-microsoft",
    officialUrl: "https://tlauncher.org/",
    officialUrlLabel: "tlauncher.org",
    keywords: ["tlauncher", "tl", "離線", "offline", "版本隔離"],
    warningZh:
      "版本隔離提醒：無需特登開啟版本隔離；但若你本身已開啟「為每個版本建立獨立資料夾」，安裝器必須選擇 .minecraft/versions/<版本名> 對應資料夾，以免入遊戲讀不到模組。",
    warningEn:
      "Isolation Note: You do not need to enable version isolation. However, if you already enabled 'Separate folder for each version', you MUST pick .minecraft/versions/<version-name> in the installer so Minecraft loads the synced mods.",
    stepsZh: [
      "於 TLauncher 準備好 Fabric 1.19.4（Loader ≥ 0.18.4）後，先完全關閉 TLauncher。",
      "執行網站上方的一行安裝指令，選擇對應的設定檔或遊戲資料夾（已開版本隔離者請選 .minecraft/versions/<版本名>）。",
      "完成後可直接啟動遊戲，或日後雙擊桌面「JustinTse257MTR 管理器」一鍵同步更新。"
    ],
    stepsEn: [
      "Prepare Fabric 1.19.4 (Loader ≥ 0.18.4) in TLauncher, then close TLauncher completely.",
      "Run the one-line installer above and select the matching profile or folder (pick .minecraft/versions/<version-name> if per-version isolation is enabled).",
      "Launch the game, or double-click the desktop 'JustinTse257MTR Manager' shortcut anytime to sync updates."
    ]
  },

  // ─── Group B (熱門 7 款): 多實例隔離／手動加 -javaagent:unsup.jar ───────────
  {
    id: "modrinth",
    name: "Modrinth App",
    nameZh: "Modrinth App",
    category: "multi-instance",
    accountType: "microsoft",
    popular: true,
    officialUrl: "https://modrinth.com/app",
    officialUrlLabel: "modrinth.com/app",
    keywords: ["modrinth", "theseus", "mr", "多實例"],
    stepsZh: [
      "在 Modrinth App 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例，並記下該實例資料夾路徑（點擊「開啟資料夾」查看），隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該實例資料夾。",
      "在 Modrinth App 該實例的 Settings → Java and memory → Extra Java arguments 加入 -javaagent:unsup.jar。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in Modrinth App, note its folder path via 'Open folder', then close the app.",
      "Run the one-line installer above and choose [m] to select that instance folder.",
      "In the instance Settings → Java and memory → Extra Java arguments, add -javaagent:unsup.jar."
    ]
  },
  {
    id: "hmcl",
    name: "HMCL",
    nameZh: "HMCL (Hello Minecraft! Launcher)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: true,
    recommended: true,
    officialUrl: "https://hmcl.huangyuhui.net/",
    officialUrlLabel: "hmcl.huangyuhui.net",
    keywords: ["hmcl", "hello minecraft", "離線", "offline", "推薦"],
    stepsZh: [
      "在 HMCL 下載 MC 1.19.4 並同時安裝 Fabric ≥ 0.18.4（建議開啟版本隔離），完成後關閉 HMCL。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該版本的遊戲資料夾（例如 .minecraft/versions/1.19.4-Fabric）。",
      "回到 HMCL：版本設定 → 進階設定 → 在「JVM 參數」中加入 -javaagent:unsup.jar 即可啟動。"
    ],
    stepsEn: [
      "Install MC 1.19.4 with Fabric ≥ 0.18.4 in HMCL (per-version isolation recommended), then close HMCL.",
      "Run the one-line installer above and select [m] to choose that version's game folder (e.g., .minecraft/versions/1.19.4-Fabric).",
      "In HMCL: Version Settings → Advanced Settings → add -javaagent:unsup.jar to JVM Arguments."
    ]
  },
  {
    id: "pcl2",
    name: "PCL2",
    nameZh: "PCL2 (Plain Craft Launcher 2)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: true,
    recommended: true,
    officialUrl: "https://github.com/Hex-Dragon/PCL2",
    officialUrlLabel: "github.com/Hex-Dragon/PCL2",
    keywords: ["pcl", "pcl2", "plain craft launcher", "龍騰貓躍", "離線", "offline", "推薦"],
    stepsZh: [
      "在 PCL2 下載 MC 1.19.4 + Fabric ≥ 0.18.4（建議開啟版本隔離），完成後關閉 PCL2。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該 1.19.4 Fabric 版本的遊戲資料夾。",
      "回到 PCL2：版本設定 → 進階啟動選項 → 在「JVM 參數」加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Download MC 1.19.4 + Fabric ≥ 0.18.4 in PCL2 (version isolation recommended), then close PCL2.",
      "Run the one-line installer above and choose [m] to select that version's game folder.",
      "In PCL2: Version Settings → Advanced Launch Options → add -javaagent:unsup.jar to JVM Arguments."
    ]
  },
  {
    id: "bakaxl",
    name: "BakaXL",
    nameZh: "BakaXL",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: true,
    officialUrl: "https://www.bakaxl.com/",
    officialUrlLabel: "bakaxl.com",
    keywords: ["bakaxl", "baka", "離線", "offline"],
    stepsZh: [
      "在 BakaXL 建立 MC 1.19.4 + Fabric ≥ 0.18.4 核心並記下其遊戲目錄，隨後關閉 BakaXL。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該核心資料夾。",
      "在 BakaXL 該核心的進階啟動／JVM 參數中加入 -javaagent:unsup.jar 並啟動遊戲。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 core in BakaXL, note its directory, and close BakaXL.",
      "Run the one-line installer above and select [m] to choose that core directory.",
      "Add -javaagent:unsup.jar to the core's advanced JVM arguments and launch."
    ]
  },
  {
    id: "atlauncher",
    name: "ATLauncher",
    nameZh: "ATLauncher",
    category: "multi-instance",
    accountType: "microsoft",
    popular: true,
    officialUrl: "https://atlauncher.com/",
    officialUrlLabel: "atlauncher.com",
    keywords: ["atlauncher", "atl", "多實例"],
    stepsZh: [
      "建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例並記下實例資料夾位置，然後關閉 ATLauncher。",
      "執行網站上方的一行安裝指令，選擇 [m] 手動指向該實例資料夾。",
      "於實例 Edit Instance → Settings → Java/Minecraft 的 Java Parameters 加入 -javaagent:unsup.jar。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance, note its folder path, and close ATLauncher.",
      "Run the one-line installer above and select [m] to point to that instance directory.",
      "Go to Edit Instance → Settings → Java/Minecraft and add -javaagent:unsup.jar to Java Parameters."
    ]
  },
  {
    id: "curseforge",
    name: "CurseForge App",
    nameZh: "CurseForge App",
    category: "multi-instance",
    accountType: "microsoft",
    popular: true,
    officialUrl: "https://www.curseforge.com/download/app",
    officialUrlLabel: "curseforge.com",
    keywords: ["curseforge", "cf", "overwolf", "profile"],
    stepsZh: [
      "在 CurseForge App 建立自訂 Fabric 1.19.4 Profile（Loader ≥ 0.18.4），打開該 Profile 資料夾記下路徑後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該 Profile 資料夾。",
      "進入 CurseForge 的 Minecraft Settings → Additional Arguments 加入 -javaagent:unsup.jar。"
    ],
    stepsEn: [
      "Create a custom Fabric 1.19.4 Profile (Loader ≥ 0.18.4) in CurseForge App, note its folder path, and close the app.",
      "Run the one-line installer above and choose [m] to select that Profile folder.",
      "Go to Minecraft Settings → Additional Arguments and add -javaagent:unsup.jar."
    ]
  },
  {
    id: "gdlauncher",
    name: "GDLauncher",
    nameZh: "GDLauncher",
    category: "multi-instance",
    accountType: "microsoft",
    popular: true,
    officialUrl: "https://gdlauncher.com/",
    officialUrlLabel: "gdlauncher.com",
    keywords: ["gdlauncher", "gdl", "多實例"],
    stepsZh: [
      "在 GDLauncher 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例並記下其資料夾路徑，然後關閉 GDLauncher。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該實例資料夾。",
      "於該實例的設定頁面自訂 Java / JVM 參數中加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in GDLauncher, note its folder path, and close GDLauncher.",
      "Run the one-line installer above and select [m] to point to that instance directory.",
      "Add -javaagent:unsup.jar to the instance's custom Java / JVM arguments and launch."
    ]
  },

  // ─── Group B (可展開 +12 款): 其他支援 Fabric + 自訂 JVM 參數之啟動器 ───────
  {
    id: "xmcl",
    name: "X Minecraft Launcher (XMCL)",
    nameZh: "X Minecraft Launcher (XMCL)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://xmcl.app/",
    officialUrlLabel: "xmcl.app",
    keywords: ["xmcl", "x minecraft", "離線", "offline", "多實例"],
    stepsZh: [
      "在 XMCL 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例並查看實例資料夾路徑，然後關閉 XMCL。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該實例資料夾。",
      "於 XMCL 實例設定 → 進階設定 → JVM 參數加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in XMCL, note its folder path, and close XMCL.",
      "Run the one-line installer above and choose [m] to select that instance folder.",
      "In XMCL Instance Settings → Advanced → JVM Arguments, add -javaagent:unsup.jar and launch."
    ]
  },
  {
    id: "legacy",
    name: "Legacy Launcher",
    nameZh: "Legacy Launcher (TL Legacy)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://llaun.ch/",
    officialUrlLabel: "llaun.ch",
    keywords: ["legacy", "tl legacy", "llaunch", "離線", "offline"],
    stepsZh: [
      "在 Legacy Launcher 安裝 MC 1.19.4 + Fabric ≥ 0.18.4（建議為版本使用獨立資料夾），隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該版本的遊戲資料夾。",
      "於 Legacy Launcher 設定的 Java / JVM 參數中加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Install MC 1.19.4 + Fabric ≥ 0.18.4 in Legacy Launcher (isolated folder recommended), then close it.",
      "Run the one-line installer above and pick [m] to select that game directory.",
      "Add -javaagent:unsup.jar to Java / JVM arguments in Legacy Launcher settings and launch."
    ]
  },
  {
    id: "pcl2_ce",
    name: "PCL2 Community Edition",
    nameZh: "PCL2 社群版 (PCL2-CE)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://github.com/PCL-Community/PCL2-CE",
    officialUrlLabel: "github.com/PCL-Community/PCL2-CE",
    keywords: ["pcl2-ce", "pcl2 ce", "community", "社群版", "離線", "offline"],
    stepsZh: [
      "在 PCL2-CE 安裝 MC 1.19.4 + Fabric ≥ 0.18.4（建議開啟版本隔離），隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該版本資料夾。",
      "在版本設定 → 進階啟動選項 → JVM 參數加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Install MC 1.19.4 + Fabric ≥ 0.18.4 in PCL2-CE (version isolation recommended), then close it.",
      "Run the one-line installer above and select [m] to pick that version folder.",
      "In Version Settings → Advanced Launch Options → JVM Arguments, add -javaagent:unsup.jar and launch."
    ]
  },
  {
    id: "fluent",
    name: "Fluent Launcher",
    nameZh: "Fluent Launcher",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://github.com/Xcube-Studio/Natsurainko.FluentLauncher",
    officialUrlLabel: "github.com/Xcube-Studio/FluentLauncher",
    keywords: ["fluent", "winui", "離線", "offline"],
    stepsZh: [
      "在 Fluent Launcher 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例（啟用獨立遊戲目錄），隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該實例目錄。",
      "在實例進階設定的 JVM 參數加入 -javaagent:unsup.jar 並啟動遊戲。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in Fluent Launcher (with isolated directory), then close it.",
      "Run the one-line installer above and select [m] for that instance directory.",
      "Add -javaagent:unsup.jar to the instance's JVM arguments and launch."
    ]
  },
  {
    id: "colormc",
    name: "ColorMC",
    nameZh: "ColorMC",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://www.coloryr.com/",
    officialUrlLabel: "coloryr.com",
    keywords: ["colormc", "coloryr", "離線", "offline", "跨平台"],
    stepsZh: [
      "在 ColorMC 新增 MC 1.19.4 + Fabric ≥ 0.18.4 遊戲實例並確認實例資料夾位置，隨後關閉 ColorMC。",
      "執行網站上方的一行安裝指令，輸入 [m] 指向該實例的 .minecraft 資料夾。",
      "在 ColorMC 實例設定 → JVM 參數加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in ColorMC, note its folder path, and close ColorMC.",
      "Run the one-line installer above and select [m] to point to the instance's .minecraft directory.",
      "Add -javaagent:unsup.jar under Instance Settings → JVM Arguments and launch."
    ]
  },
  {
    id: "pollymc",
    name: "PollyMC",
    nameZh: "PollyMC",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://github.com/fn2006/PollyMC",
    officialUrlLabel: "github.com/fn2006/PollyMC",
    keywords: ["pollymc", "polly", "prism", "離線", "offline", "多實例"],
    stepsZh: [
      "在 PollyMC 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例並記下其 .minecraft 路徑，然後關閉 PollyMC。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該實例的遊戲資料夾。",
      "開啟該實例 Settings → Java → JVM arguments 加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in PollyMC, note its .minecraft path, and close PollyMC.",
      "Run the one-line installer above and select [m] to choose that instance game folder.",
      "Open instance Settings → Java → JVM arguments, add -javaagent:unsup.jar, and launch."
    ]
  },
  {
    id: "fjord",
    name: "Fjord Launcher",
    nameZh: "Fjord Launcher",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://github.com/unmojang/FjordLauncher",
    officialUrlLabel: "github.com/unmojang/FjordLauncher",
    keywords: ["fjord", "unmojang", "prism", "離線", "offline", "多實例"],
    stepsZh: [
      "在 Fjord Launcher 建立 MC 1.19.4 + Fabric ≥ 0.18.4 實例並記下 .minecraft 位置，隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該實例的 .minecraft 資料夾。",
      "於實例 Settings → Java → JVM arguments 加入 -javaagent:unsup.jar 並啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric ≥ 0.18.4 instance in Fjord Launcher, note its .minecraft path, and close it.",
      "Run the one-line installer above and choose [m] to select the instance's .minecraft folder.",
      "In instance Settings → Java → JVM arguments, add -javaagent:unsup.jar and launch."
    ]
  },
  {
    id: "ftb",
    name: "FTB App",
    nameZh: "FTB App",
    category: "multi-instance",
    accountType: "microsoft",
    popular: false,
    officialUrl: "https://www.feed-the-beast.com/ftb-app",
    officialUrlLabel: "feed-the-beast.com",
    keywords: ["ftb", "feed the beast", "多實例"],
    stepsZh: [
      "在 FTB App 建立自訂 MC 1.19.4 + Fabric ≥ 0.18.4 實例並透過 Open Folder 記下路徑，隨後關閉 FTB App。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該實例資料夾。",
      "在該實例 Settings → Java Arguments 加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create a custom MC 1.19.4 + Fabric ≥ 0.18.4 instance in FTB App, note its path via Open Folder, and close it.",
      "Run the one-line installer above and choose [m] to select that instance folder.",
      "Add -javaagent:unsup.jar in Instance Settings → Java Arguments and launch."
    ]
  },
  {
    id: "technic",
    name: "Technic Launcher",
    nameZh: "Technic Launcher",
    category: "multi-instance",
    accountType: "microsoft",
    popular: false,
    officialUrl: "https://www.technicpack.net/download",
    officialUrlLabel: "technicpack.net",
    keywords: ["technic", "technicpack", "modpack"],
    stepsZh: [
      "在 Technic Launcher 準備好 MC 1.19.4 + Fabric ≥ 0.18.4 整合包目錄並記下路徑，隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 指向該整合包目錄。",
      "在 Launcher Options → Java Settings → Java Args 加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Prepare an MC 1.19.4 + Fabric ≥ 0.18.4 pack folder in Technic Launcher, note its path, and close it.",
      "Run the one-line installer above and choose [m] to point to that pack directory.",
      "Add -javaagent:unsup.jar under Launcher Options → Java Settings → Java Args and launch."
    ]
  },
  {
    id: "crystal",
    name: "Crystal Launcher",
    nameZh: "Crystal Launcher",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://crystal-launcher.net/",
    officialUrlLabel: "crystal-launcher.net",
    keywords: ["crystal", "離線", "offline", "多實例"],
    stepsZh: [
      "在 Crystal Launcher 建立 MC 1.19.4 + Fabric ≥ 0.18.4 自訂實例並記下資料夾路徑，隨後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該實例目錄。",
      "於實例進階 Java 參數中加入 -javaagent:unsup.jar 後啟動遊戲。"
    ],
    stepsEn: [
      "Create a custom MC 1.19.4 + Fabric ≥ 0.18.4 instance in Crystal Launcher, note its directory, and close it.",
      "Run the one-line installer above and choose [m] to select that instance folder.",
      "Add -javaagent:unsup.jar to the instance's custom Java arguments and launch."
    ]
  },
  {
    id: "cmcl",
    name: "CMCL",
    nameZh: "CMCL (命令列啟動器)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    officialUrl: "https://github.com/MrShieh-X/console-minecraft-launcher",
    officialUrlLabel: "github.com/MrShieh-X/cmcl",
    keywords: ["cmcl", "console", "cli", "離線", "offline", "終端機"],
    stepsZh: [
      "透過 CMCL 安裝 MC 1.19.4 + Fabric ≥ 0.18.4（建議啟用版本隔離）並記下對應遊戲目錄。",
      "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該版本資料夾。",
      "執行 cmcl jvmArgs -a \"-javaagent:unsup.jar\"（或於版本設定加入）後啟動遊戲。"
    ],
    stepsEn: [
      "Install MC 1.19.4 + Fabric ≥ 0.18.4 with CMCL (version isolation recommended) and note its game directory.",
      "Run the one-line installer above and choose [m] to select that version folder.",
      "Add -javaagent:unsup.jar via CMCL JVM arguments (e.g., cmcl jvmArgs -a \"-javaagent:unsup.jar\") and launch."
    ]
  },
  {
    id: "shiginima",
    name: "Shiginima Launcher",
    nameZh: "Shiginima Launcher",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
    popular: false,
    keywords: ["shiginima", "kei", "keinett", "離線", "offline"],
    stepsZh: [
      "先安裝 MC 1.19.4 + Fabric ≥ 0.18.4，於 Shiginima Profile 確認 Game Directory 後關閉啟動器。",
      "執行網站上方的一行安裝指令，輸入 [m] 選擇該 Profile 的 Game Directory。",
      "在 Shiginima 編輯該 Profile，勾選 JVM Arguments 並加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Install MC 1.19.4 + Fabric ≥ 0.18.4, confirm the Profile's Game Directory in Shiginima, then close it.",
      "Run the one-line installer above and select [m] for that Game Directory.",
      "Edit the Profile in Shiginima, enable JVM Arguments, add -javaagent:unsup.jar, and launch."
    ]
  }
];

export function filterLaunchers(
  query: string,
  accountFilter: LauncherAccountFilter = "all"
): LauncherGuideEntry[] {
  const q = query.trim().toLowerCase();
  return LAUNCHER_GUIDES.filter((item) => {
    if (accountFilter === "microsoft" && item.accountType !== "microsoft") return false;
    if (accountFilter === "offline" && item.accountType !== "offline-or-microsoft") return false;
    if (!q) return true;
    const haystack = [
      item.id,
      item.name,
      item.nameZh,
      ...item.keywords,
      item.warningZh || "",
      item.warningEn || "",
      ...item.stepsZh,
      ...item.stepsEn
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}
