# JustinTse257MTR — 伺服器模組整合包 / Server Modpack

[繁體中文](#繁體中文) | [English](#english)

---

<a id="繁體中文"></a>
## 繁體中文

本整合包為 **JustinTse257MTR** Minecraft Transit Railway（MTR 3）伺服器專用的自動同步整合包（採用 Packwiz + unsup）。

### 伺服器版本需求
- **Minecraft 版本**：`1.19.4`
- **模組載入器**：`Fabric Loader >= 0.18.4`（[下載 Fabric Installer](https://fabricmc.net/use/installer/)）
- **核心版本**：`MTR 3.2.2`（嚴格鎖定 MTR 3 生態，請勿手動升級至 MTR 4）
- **Java 版本**：建議 `Java 17`（官方 Minecraft 啟動器會自動內置）

> ⚠️ **安裝前重要提醒**
> 1. **請先完全關閉 Minecraft 啟動器**，再執行下方安裝指令。
> 2. 安裝程式偵測到官方啟動器時會顯示**互動選單**，**直接按 Enter（預設 `[0]`）**即會建立獨立的 `gameDir` 資料夾（`instances/JustinTse257MTR`）與獨立啟動檔，自動繼承原有按鍵與伺服器列表，**絕不會覆蓋你原本的版本、存檔或其他目錄的 Mod**（亦支援輸入編號套用至現有安裝檔）。
> 3. 請確認已安裝對應 Minecraft `1.19.4` 的 **Fabric Loader `>= 0.18.4`**（FangSu MTR Addon 硬性要求）。

---

### macOS 安裝教學（官方啟動器／其他啟動器）

1. 先完全關閉 Minecraft 啟動器。
2. 開啟「終端機（Terminal）」，貼上並執行以下 1 行指令：

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. 完成後：
   - **官方啟動器**：執行時按 Enter 即可建立獨立安裝檔 **`JustinTse257MTR`**（或輸入編號揀選現有安裝檔）。重開啟動器後啟動該安裝檔，每次開 Game 均會自動透過 `unsup` 同步最新 Mod 及資源包。
   - **Prism Launcher / HMCL / TLauncher 等其他啟動器**：在啟動器中建立 Minecraft `1.19.4` + Fabric（`>= 0.18.4`）的獨立實例，並雙擊桌面的 **`更新JustinTse257MTR.command`**（首次按 Enter 同步至預設獨立資料夾或拖入你的獨立實例資料夾；**之後會自動記憶上次路徑，下次雙擊直接按 Enter 即可一鍵更新**）。

---

### Windows 安裝教學（官方啟動器／TLauncher／Prism Launcher／其他啟動器）

1. 先完全關閉 Minecraft 啟動器。
2. 開啟 **PowerShell**（可按 `Win + X` 選擇「終端機」或「Windows PowerShell」），貼上並執行以下 1 行指令：

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. 完成後：
   - **官方啟動器**：執行時按 Enter 即可建立獨立安裝檔 **`JustinTse257MTR`**（或輸入編號揀選現有安裝檔）。重開啟動器後啟動該安裝檔，開 Game 時會自動透過 `unsup` 同步最新 Mod 與資源包。
   - **TLauncher / Prism Launcher / HMCL / PCL2 等其他啟動器**：
     - 建議在啟動器中建立獨立實例，或將遊戲目錄（`gameDir`）指向獨立資料夾 `%APPDATA%\.minecraft\instances\JustinTse257MTR`（使用 Fabric `>= 0.18.4` for `1.19.4`）。
     - 每次伺服器更新 Mod 或資源包時，雙擊桌面的 **`更新JustinTse257MTR.bat`** 即可一鍵同步（**會自動記憶上次同步路徑，下次直接按 Enter 即可重用**，亦內置自動偵測 Minecraft / TLauncher / 系統 Java，並保護非獨立目錄不被誤刪原有 Mod）。
     - **可選進階提示（TLauncher 全自動更新）**：如果想連 TLauncher 都「每次開 Game 全自動更新（唔使再雙擊桌面 `.bat`）」，可喺 TLauncher 設定開啟「**版本獨立資料夾**」，先同步／放入 `unsup.jar` 與 `unsup.ini` 至該版本資料夾，再喺 TLauncher 設定的 **JVM Arguments** 加上 `-javaagent:unsup.jar`。

### 推薦第三方啟動器（可選）

如果你習慣同時管理多個不同版本或整合包，推薦使用以下開源／官方整合包啟動器（原生支援獨立實例隔離，管理 Mod 更輕鬆）：
- **Prism Launcher**：https://prismlauncher.org/
- **Modrinth App**：https://modrinth.com/app

> 唔想轉啟動器嘅朋友，直接用上方 1 行安裝指令即可（支援官方啟動器及各種第三方啟動器，且會自動繼承原有按鍵設定與伺服器列表）。

---

### 資源包分流與管理說明（管理員參考）

本整合包已內置純客戶端 **Paxi**（連同前置 **YUNG's API**，伺服器免裝），支援將非 Modrinth 資源包（`.zip` 或外部直鏈）分成兩類：
- **`config/paxi/resourcepacks/`（強制自動加載）**：開 Game 時由 Paxi 自動載入，無需玩家手動啟用或重載；可將 `.zip` 直接放入該資料夾並 push（GitHub Actions 會自動 `packwiz refresh`），或於 GitHub Actions 手動執行 `url_add_rp_auto` 貼入直鏈。
- **`resourcepacks/`（預設唔加載、可選啟用）**：會隨整合包自動下載與更新，但預設保持停用，由玩家喺遊戲「資源包」選單自由開關；可將 `.zip` 直接放入該資料夾並 push，或於 GitHub Actions 手動執行 `url_add_rp_optional` 貼入直鏈。

---

### 內含 Mod 清單（11 個伺服器必裝 ＋ 2 個純客戶端，鎖定 MTR 3.2.2）

| Mod 名稱 | 版本 | 端別 | 說明 |
| :--- | :--- | :--- | :--- |
| Fabric API | `0.87.2+1.19.4` | 雙端 | Fabric 核心前置 API |
| Architectury API | `8.2.91+fabric` | 雙端 | 跨平台前置 API（滿足 FangSu `>= 8.2.89` 依賴） |
| Minecraft Transit Railway (MTR) | `FABRIC-1.19.4-3.2.2-hotfix-1` | 雙端 | 軌道交通核心模組（MTR 3 最終熱修版） |
| Joban Client Mod (JCM) | `1.19.4-1.2.2` | 雙端 | 港鐵／車站螢幕與裝飾擴展 |
| Aphrodite's Nemo's Transit Expansion (ANTE) | `1.1.0+1.19.4` | 雙端 | NTE 進階分支（取代 NTE，支援軌道超高與進階腳本渲染） |
| Station Decoration (MSD) | `1.19.4-3.2.2-1.3.4-enhancement-1` (Fabric) | 雙端 | 車站裝飾擴展 |
| Reality City Construction (RCC) | `1.0.0-unofficial-7-S2F1` | 雙端 | 城市建設裝飾擴展（伺服器修復版） |
| Slideshow (Fabric) | `1.0.3-Enhancement-1` | 雙端 | 幻燈片圖片顯示器 |
| Sound Physics Remastered | `fabric-1.19.4-1.2.1` | 雙端 | 真實聲學物理效果 |
| FangSu MTR Addon (方速 MTR 擴展) | `MTR3+1.6.0+fabric.1.19.4` | 雙端 | 方速 MTR 3 擴展（需 Fabric Loader `>= 0.18.4`） |
| MTR London Underground Addon (The Tube) | `1.19.4-2.1.2` (`hotfix2`) | 雙端 | 倫敦地鐵擴展（MTR 3 專用版） |
| Paxi | `1.19.4-Fabric-3.2.0` | **純客戶端** | 強制自動加載指定資源包（伺服器免裝） |
| YUNG's API | `1.19.4-Fabric-3.10.1` | **純客戶端** | Paxi 必裝前置（伺服器免裝） |

---

<a id="english"></a>
## English

This repository hosts the auto-updating Packwiz + `unsup` modpack for the **JustinTse257MTR** Minecraft Transit Railway (MTR 3) server.

### Server Version Requirements
- **Minecraft**: `1.19.4`
- **Mod Loader**: `Fabric Loader >= 0.18.4` ([Download Fabric Installer](https://fabricmc.net/use/installer/))
- **Core Transit Mod**: `MTR 3.2.2` (strictly locked to MTR 3 — do **not** upgrade to MTR 4)
- **Java**: `Java 17` recommended (bundled automatically by the official Minecraft Launcher)

> ⚠️ **Important Notice Before Installing**
> 1. **Please completely close your Minecraft Launcher** before running the install command below.
> 2. When the official launcher is detected, the installer shows an **interactive menu** — simply **press Enter (default `[0]`)** to create an isolated `gameDir` folder (`instances/JustinTse257MTR`) and dedicated profile, automatically carrying over your keybinds and server list without **ever overwriting your existing installations, worlds/saves, or mods** (you may also pick an existing profile by number).
> 3. Make sure **Fabric Loader `>= 0.18.4`** for Minecraft `1.19.4` is installed (strictly required by FangSu MTR Addon).

---

### macOS Installation (Official Launcher / Other Launchers)

1. Close your Minecraft Launcher completely.
2. Open **Terminal** and run this one-line command:

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. Next steps:
   - **Official Launcher**: Press Enter during setup to create the isolated **`JustinTse257MTR`** profile (or select an existing profile by number). Reopen the launcher and play — `unsup` will automatically sync the latest mods and resource packs on every launch.
   - **Prism Launcher / HMCL / TLauncher / Other Launchers**: Create a dedicated Minecraft `1.19.4` + Fabric (`>= 0.18.4`) instance and double-click **`更新JustinTse257MTR.command`** on your Desktop (press Enter to sync to the isolated default folder, or drag-and-drop your instance folder; **the updater remembers your last synced folder so next time you can just press Enter**).

---

### Windows Installation (Official Launcher / TLauncher / Prism Launcher / Other Launchers)

1. Close your Minecraft Launcher completely.
2. Open **PowerShell** (`Win + X` → **Terminal** or **Windows PowerShell**) and run this one-line command:

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. Next steps:
   - **Official Launcher**: Press Enter during setup to create the isolated **`JustinTse257MTR`** profile (or select an existing profile by number). Reopen the launcher and play — `unsup` will automatically sync the latest mods and resource packs on every launch.
   - **TLauncher / Prism Launcher / HMCL / PCL2 / Other Launchers**:
     - Create an isolated instance or point your launcher's `gameDir` to `%APPDATA%\.minecraft\instances\JustinTse257MTR` (using Fabric `>= 0.18.4` for `1.19.4`).
     - Double-click **`更新JustinTse257MTR.bat`** on your Desktop whenever the server updates mods or resource packs (**automatically remembers your last target path so next time you can just press Enter**, falls back to Minecraft / TLauncher / system Java if `java` is not in `PATH`, and warns before touching non-isolated folders with existing mods).
     - **Optional Advanced Tip (Auto-Update in TLauncher)**: If you want TLauncher to auto-update on every launch without double-clicking the desktop `.bat`, enable **Separate directory for each version** in TLauncher settings, sync/copy `unsup.jar` and `unsup.ini` into that version's folder, and add `-javaagent:unsup.jar` to **JVM Arguments** in TLauncher settings.

### Recommended Launchers (Optional)

If you regularly manage multiple Minecraft versions or modpacks, we recommend these launchers with built-in isolated instance management:
- **Prism Launcher**: https://prismlauncher.org/
- **Modrinth App**: https://modrinth.com/app

> If you prefer not to switch launchers, simply use the one-line install command above (works with the official launcher and third-party launchers, and automatically carries over your existing keybinds and server list).

---

### Resource Pack Split & Management (For Maintainers)

This pack includes client-only **Paxi** (with **YUNG's API**; not needed on the server) to separate non-Modrinth resource packs (`.zip` files or direct download URLs) into two tiers:
- **`config/paxi/resourcepacks/` (Auto-Loaded / Mandatory)**: Automatically forced-loaded by Paxi on game launch without manual enabling or reloading. Either commit `.zip` files directly to this folder (GitHub Actions auto-runs `packwiz refresh`), or trigger the **`url_add_rp_auto`** workflow dispatch action with a direct URL.
- **`resourcepacks/` (Pre-Downloaded / Optional)**: Automatically downloaded and kept up to date, but disabled by default so players can toggle them freely in-game. Either commit `.zip` files directly to this folder, or trigger the **`url_add_rp_optional`** workflow dispatch action with a direct URL.

---

### Included Mods (11 Required Server Mods + 2 Client-Only, Locked to MTR 3.2.2)

| Mod | Version | Side | Notes |
| :--- | :--- | :--- | :--- |
| Fabric API | `0.87.2+1.19.4` | Both | Core Fabric API |
| Architectury API | `8.2.91+fabric` | Both | Cross-platform API (satisfies FangSu `>= 8.2.89`) |
| Minecraft Transit Railway (MTR) | `FABRIC-1.19.4-3.2.2-hotfix-1` | Both | Core railway mod (MTR 3 final hotfix) |
| Joban Client Mod (JCM) | `1.19.4-1.2.2` | Both | MTR station PIDS & decoration addon |
| Aphrodite's Nemo's Transit Expansion (ANTE) | `1.1.0+1.19.4` | Both | Enhanced NTE fork (replaces NTE, adds track tilting & scripting) |
| Station Decoration (MSD) | `1.19.4-3.2.2-1.3.4-enhancement-1` (Fabric) | Both | Station decoration addon |
| Reality City Construction (RCC) | `1.0.0-unofficial-7-S2F1` | Both | Urban construction addon (server fix) |
| Slideshow (Fabric) | `1.0.3-Enhancement-1` | Both | In-game image projector |
| Sound Physics Remastered | `fabric-1.19.4-1.2.1` | Both | Realistic sound acoustics |
| FangSu MTR Addon | `MTR3+1.6.0+fabric.1.19.4` | Both | FangSu MTR 3 addon (requires Fabric Loader `>= 0.18.4`) |
| MTR London Underground Addon (The Tube) | `1.19.4-2.1.2` (`hotfix2`) | Both | London Underground addon (MTR 3 edition) |
| Paxi | `1.19.4-Fabric-3.2.0` | **Client only** | Auto-loads mandatory resource packs (not needed on server) |
| YUNG's API | `1.19.4-Fabric-3.10.1` | **Client only** | Required library for Paxi (not needed on server) |
