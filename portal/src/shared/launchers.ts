export type LauncherCategory = "auto" | "multi-instance";
export type LauncherAccountType = "microsoft" | "offline-or-microsoft";

export interface LauncherGuideEntry {
  id: string;
  name: string;
  nameZh: string;
  category: LauncherCategory;
  accountType: LauncherAccountType;
  officialUrl?: string;
  officialUrlLabel?: string;
  keywords: string[];
  warningZh?: string;
  warningEn?: string;
  stepsZh: string[];
  stepsEn: string[];
}

export const LAUNCHER_GUIDES: LauncherGuideEntry[] = [
  // A. 一鍵自動整合類（安裝器自動偵測／寫入設定）
  {
    id: "official",
    name: "Official Minecraft Launcher",
    nameZh: "官方 Minecraft Launcher",
    category: "auto",
    accountType: "microsoft",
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
    id: "sklauncher",
    name: "SKlauncher",
    nameZh: "SKlauncher",
    category: "auto",
    accountType: "offline-or-microsoft",
    officialUrl: "https://skmedix.pl/",
    officialUrlLabel: "skmedix.pl",
    keywords: ["sklauncher", "sk", "skmedix", "離線", "offline", "4.0"],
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
    id: "tlauncher",
    name: "TLauncher",
    nameZh: "TLauncher",
    category: "auto",
    accountType: "offline-or-microsoft",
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

  // B. 多實例隔離類（建好 MC 1.19.4 + Fabric ≥ 0.18.4 實例 → 手動選該實例資料夾 → 加 -javaagent:unsup.jar）
  {
    id: "modrinth",
    name: "Modrinth App",
    nameZh: "Modrinth App",
    category: "multi-instance",
    accountType: "microsoft",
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
    id: "multimc",
    name: "MultiMC",
    nameZh: "MultiMC",
    category: "multi-instance",
    accountType: "microsoft",
    officialUrl: "https://multimc.org/",
    officialUrlLabel: "multimc.org",
    keywords: ["multimc", "mmc", "多實例"],
    warningZh: "註：MultiMC 不支援 component JSON，請直接透過實例的 JVM arguments 加入 -javaagent:unsup.jar。",
    warningEn: "Note: MultiMC does not support component JSON; add -javaagent:unsup.jar directly in instance JVM arguments.",
    stepsZh: [
      "建立 MC 1.19.4 + Fabric Loader ≥ 0.18.4 實例並關閉 MultiMC。",
      "執行網站上方的一行安裝指令，選擇 [m] 手動指向該實例的 .minecraft（或 minecraft）資料夾。",
      "開啟該實例 Settings → Java → JVM arguments，加入 -javaagent:unsup.jar 後啟動。"
    ],
    stepsEn: [
      "Create an MC 1.19.4 + Fabric Loader ≥ 0.18.4 instance and close MultiMC.",
      "Run the one-line installer above and choose [m] to point to the instance's .minecraft (or minecraft) folder.",
      "Open instance Settings → Java → JVM arguments, add -javaagent:unsup.jar, and launch."
    ]
  },
  {
    id: "atlauncher",
    name: "ATLauncher",
    nameZh: "ATLauncher",
    category: "multi-instance",
    accountType: "microsoft",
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
    id: "hmcl",
    name: "HMCL",
    nameZh: "HMCL (Hello Minecraft! Launcher)",
    category: "multi-instance",
    accountType: "offline-or-microsoft",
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
    id: "curseforge",
    name: "CurseForge App",
    nameZh: "CurseForge App",
    category: "multi-instance",
    accountType: "microsoft",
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
  }
];

export function filterLaunchers(query: string): LauncherGuideEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return LAUNCHER_GUIDES;
  return LAUNCHER_GUIDES.filter((item) => {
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
