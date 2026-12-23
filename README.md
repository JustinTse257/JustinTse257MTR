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
> 2. 本安裝程式會建立獨立的 `gameDir` 遊戲資料夾（`instances/JustinTse257MTR`），並新增獨立啟動檔，**絕不會覆蓋或刪除你原本的 Minecraft 版本、世界存檔或其他目錄的 Mod**。
> 3. 請確認已安裝對應 Minecraft `1.19.4` 的 **Fabric Loader `>= 0.18.4`**（FangSu MTR Addon 硬性要求）。

---

### macOS 安裝教學（官方啟動器／其他啟動器）

1. 先完全關閉 Minecraft 啟動器。
2. 開啟「終端機（Terminal）」，貼上並執行以下 1 行指令：

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. 完成後：
   - **官方啟動器**：重新開啟啟動器，直接選擇安裝檔 **`JustinTse257MTR`** 即可進入遊戲，每次啟動會自動透過 `unsup` 同步最新 Mod 及資源包。
   - **Prism Launcher / HMCL / TLauncher 等其他啟動器**：在啟動器中建立 Minecraft `1.19.4` + Fabric（`>= 0.18.4`）的獨立實例，並雙擊桌面的 **`更新JustinTse257MTR.command`**（直接按 Enter 同步至預設獨立資料夾，或拖入你的獨立實例資料夾）。

---

### Windows 安裝教學（官方啟動器／TLauncher／Prism Launcher／其他啟動器）

1. 先完全關閉 Minecraft 啟動器。
2. 開啟 **PowerShell**（可按 `Win + X` 選擇「終端機」或「Windows PowerShell」），貼上並執行以下 1 行指令：

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. 完成後：
   - **官方啟動器**：重新開啟啟動器，直接選擇安裝檔 **`JustinTse257MTR`** 即可進入遊戲，啟動時會自動透過 `unsup` 同步最新 Mod 與資源包。
   - **TLauncher / Prism Launcher / HMCL / PCL2 等其他啟動器**：
     - 建議在啟動器中建立獨立實例，或將遊戲目錄（`gameDir`）指向獨立資料夾 `%APPDATA%\.minecraft\instances\JustinTse257MTR`（使用 Fabric `>= 0.18.4` for `1.19.4`）。
     - 每次伺服器更新 Mod 或資源包時，雙擊桌面的 **`更新JustinTse257MTR.bat`** 即可一鍵同步（內置自動偵測 Minecraft / TLauncher / 系統 Java，並保護非獨立目錄不被誤刪原有 Mod）。
     - **可選進階提示（TLauncher 全自動更新）**：如果想連 TLauncher 都「每次開 Game 全自動更新（唔使再雙擊桌面 `.bat`）」，可喺 TLauncher 設定開啟「**版本獨立資料夾**」，先同步／放入 `unsup.jar` 與 `unsup.ini` 至該版本資料夾，再喺 TLauncher 設定的 **JVM Arguments** 加上 `-javaagent:unsup.jar`。

### 推薦第三方啟動器（可選）

如果你習慣同時管理多個不同版本或整合包，推薦使用以下開源／官方整合包啟動器（原生支援獨立實例隔離，管理 Mod 更輕鬆）：
- **Prism Launcher**：https://prismlauncher.org/
- **Modrinth App**：https://modrinth.com/app

> 唔想轉啟動器嘅朋友，直接用上方 1 行安裝指令即可（支援官方啟動器及各種第三方啟動器，且會自動繼承原有按鍵設定與伺服器列表）。

---

### 內含伺服器必裝 Mod 清單（11 個，鎖定 MTR 3.2.2）

| Mod 名稱 | 版本 | 說明 |
| :--- | :--- | :--- |
| Fabric API | `0.87.2+1.19.4` | Fabric 核心前置 API |
| Architectury API | `8.2.91+fabric` | 跨平台前置 API（滿足 FangSu `>= 8.2.89` 依賴） |
| Minecraft Transit Railway (MTR) | `FABRIC-1.19.4-3.2.2-hotfix-1` | 軌道交通核心模組（MTR 3 最終熱修版） |
| Joban Client Mod (JCM) | `1.19.4-1.2.2` | 港鐵／車站螢幕與裝飾擴展 |
| Aphrodite's Nemo's Transit Expansion (ANTE) | `1.1.0+1.19.4` | NTE 進階分支（取代 NTE，支援軌道超高與進階腳本渲染） |
| Station Decoration (MSD) | `1.19.4-3.2.2-1.3.4-enhancement-1` (Fabric) | 車站裝飾擴展 |
| Reality City Construction (RCC) | `1.0.0-unofficial-7-S2F1` | 城市建設裝飾擴展（伺服器修復版） |
| Slideshow (Fabric) | `1.0.3-Enhancement-1` | 幻燈片圖片顯示器 |
| Sound Physics Remastered | `fabric-1.19.4-1.2.1` | 真實聲學物理效果 |
| FangSu MTR Addon (方速 MTR 擴展) | `MTR3+1.6.0+fabric.1.19.4` | 方速 MTR 3 擴展（需 Fabric Loader `>= 0.18.4`） |
| MTR London Underground Addon (The Tube) | `1.19.4-2.1.2` (`hotfix2`) | 倫敦地鐵擴展（MTR 3 專用版） |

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
> 2. The installer creates an **isolated `gameDir` folder** (`instances/JustinTse257MTR`) and adds a dedicated launcher profile. It **never overwrites or deletes your existing installations, worlds/saves, or mods in other directories**.
> 3. Make sure **Fabric Loader `>= 0.18.4`** for Minecraft `1.19.4` is installed (strictly required by FangSu MTR Addon).

---

### macOS Installation (Official Launcher / Other Launchers)

1. Close your Minecraft Launcher completely.
2. Open **Terminal** and run this one-line command:

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. Next steps:
   - **Official Launcher**: Reopen the launcher and select the **`JustinTse257MTR`** profile. `unsup` will automatically sync the latest mods and resource packs on every launch.
   - **Prism Launcher / HMCL / TLauncher / Other Launchers**: Create a dedicated Minecraft `1.19.4` + Fabric (`>= 0.18.4`) instance and double-click **`更新JustinTse257MTR.command`** on your Desktop (press Enter to sync to the isolated default folder, or drag-and-drop your dedicated instance folder).

---

### Windows Installation (Official Launcher / TLauncher / Prism Launcher / Other Launchers)

1. Close your Minecraft Launcher completely.
2. Open **PowerShell** (`Win + X` → **Terminal** or **Windows PowerShell**) and run this one-line command:

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. Next steps:
   - **Official Launcher**: Reopen the launcher and select the **`JustinTse257MTR`** profile. `unsup` will automatically sync the latest mods and resource packs on every launch.
   - **TLauncher / Prism Launcher / HMCL / PCL2 / Other Launchers**:
     - Create an isolated instance or point your launcher's `gameDir` to `%APPDATA%\.minecraft\instances\JustinTse257MTR` (using Fabric `>= 0.18.4` for `1.19.4`).
     - Double-click **`更新JustinTse257MTR.bat`** on your Desktop whenever the server updates mods or resource packs (automatically falls back to Minecraft / TLauncher / system Java if `java` is not in `PATH`, and warns before touching non-isolated folders with existing mods).
     - **Optional Advanced Tip (Auto-Update in TLauncher)**: If you want TLauncher to auto-update on every launch without double-clicking the desktop `.bat`, enable **Separate directory for each version** in TLauncher settings, sync/copy `unsup.jar` and `unsup.ini` into that version's folder, and add `-javaagent:unsup.jar` to **JVM Arguments** in TLauncher settings.

### Recommended Launchers (Optional)

If you regularly manage multiple Minecraft versions or modpacks, we recommend these launchers with built-in isolated instance management:
- **Prism Launcher**: https://prismlauncher.org/
- **Modrinth App**: https://modrinth.com/app

> If you prefer not to switch launchers, simply use the one-line install command above (works with the official launcher and third-party launchers, and automatically carries over your existing keybinds and server list).

---

### Included Required Server Mods (11 Mods, Locked to MTR 3.2.2)

| Mod | Version | Notes |
| :--- | :--- | :--- |
| Fabric API | `0.87.2+1.19.4` | Core Fabric API |
| Architectury API | `8.2.91+fabric` | Cross-platform API (satisfies FangSu `>= 8.2.89`) |
| Minecraft Transit Railway (MTR) | `FABRIC-1.19.4-3.2.2-hotfix-1` | Core railway mod (MTR 3 final hotfix) |
| Joban Client Mod (JCM) | `1.19.4-1.2.2` | MTR station PIDS & decoration addon |
| Aphrodite's Nemo's Transit Expansion (ANTE) | `1.1.0+1.19.4` | Enhanced NTE fork (replaces NTE, adds track tilting & scripting) |
| Station Decoration (MSD) | `1.19.4-3.2.2-1.3.4-enhancement-1` (Fabric) | Station decoration addon |
| Reality City Construction (RCC) | `1.0.0-unofficial-7-S2F1` | Urban construction addon (server fix) |
| Slideshow (Fabric) | `1.0.3-Enhancement-1` | In-game image projector |
| Sound Physics Remastered | `fabric-1.19.4-1.2.1` | Realistic sound acoustics |
| FangSu MTR Addon | `MTR3+1.6.0+fabric.1.19.4` | FangSu MTR 3 addon (requires Fabric Loader `>= 0.18.4`) |
| MTR London Underground Addon (The Tube) | `1.19.4-2.1.2` (`hotfix2`) | London Underground addon (MTR 3 edition) |
