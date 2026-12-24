# JustinTse257MTR 伺服器 / JustinTse257MTR Server

[![Test Installers (macOS & Windows E2E)](https://github.com/JustinTse257/JustinTse257MTR/actions/workflows/test-installers.yml/badge.svg)](https://github.com/JustinTse257/JustinTse257MTR/actions/workflows/test-installers.yml)

> **伺服器網站 / Server Portal**：[**JustinTse257MTR 伺服器 / JustinTse257MTR Server**](https://justintse257mtr-portal.jt257.workers.dev/)
> - 繁體中文：前往網站即可瀏覽最新模組與資源包清單、查看白話更新紀錄、提交模組／資源包建議，以及一鍵複製安裝指令。
> - English: Visit the portal to browse the live mod & resource pack inventory, read plain-language update summaries, submit suggestions, and copy one-line install commands.

[繁體中文](#繁體中文) | [English](#english)

---

<a id="繁體中文"></a>
## 繁體中文

本整合包為 **JustinTse257MTR 伺服器**專用的自動同步整合包（支援 PWA 唯讀離線瀏覽網站及 Packwiz + `unsup` 自動同步）。

### 伺服器版本需求
- **版本規格**：`MC 1.19.4` · `Fabric Loader ≥ 0.18.4` · `MTR 3.2.2-hotfix-1`（嚴格鎖定 MTR 3，請勿升級至 MTR 4）
- **Java 版本**：建議 `Java 17`（官方 Minecraft 啟動器會自動內置）

> ⚠️ **安裝前重要提醒**
> 1. **請先完全關閉 Minecraft 啟動器**，再執行下方安裝指令。
> 2. 一行安裝程式會**自動偵測 CPU / GPU / RAM 並動態建議最合適的記憶體配置（RAM）**，同時自動偵測已安裝的**官方啟動器／TLauncher／Prism Launcher**（按啟動器分類顯示），亦支援開啟**原生資料夾選擇視窗**手動指定目錄。
> 3. 預設按 Enter 即會建立完全獨立的 `gameDir` 資料夾（`instances/JustinTse257MTR`）與獨立設定檔，自動繼承原有按鍵設定與伺服器列表，**絕不會覆蓋你原本的世界存檔、設定檔或其他版本的模組**。
> 4. 安裝完成後會於桌面建立 **`JustinTse257MTR 管理器`**，日後隨時可一鍵**同步更新、重選可選模組、調整記憶體（RAM）或切換設定檔**。

---

### macOS 安裝教學

1. 先完全關閉 Minecraft 啟動器。
2. 開啟「終端機（Terminal）」，貼上並執行以下 1 行指令：

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. 完成後：
   - **官方啟動器**：重開啟動器並選擇 **`JustinTse257MTR`** 設定檔，每次開 Game 均會自動同步最新模組及資源包。
   - **TLauncher / Prism Launcher / 其他啟動器**：可於安裝選單直接選擇偵測到的實例或使用原生資料夾選擇視窗指定目錄；日後雙擊桌面上的 **`JustinTse257MTR 管理器`** 即可隨時同步更新、重選可選模組、調整 RAM 或切換設定檔。

---

### Windows 安裝教學

1. 先完全關閉 Minecraft 啟動器。
2. 開啟 **PowerShell**（可按 `Win + X` 選擇「終端機」或「Windows PowerShell」），貼上並執行以下 1 行指令：

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. 完成後：
   - **官方啟動器**：重開啟動器並選擇 **`JustinTse257MTR`** 設定檔，每次開 Game 均會自動同步最新模組及資源包。
   - **TLauncher / Prism Launcher / 其他啟動器**：支援自動偵測啟動器實例與原生資料夾選擇視窗；日後雙擊桌面上的 **`JustinTse257MTR 管理器`** 即可隨時同步更新、重選可選模組、調整 RAM 或切換設定檔。
   - **可選進階提示（TLauncher 全自動更新）**：如希望 TLauncher 每次開 Game 自動同步，可於 TLauncher 設定開啟「**版本獨立資料夾**」，同步 `unsup.jar` 與 `unsup.ini` 至該資料夾，並於 **JVM Arguments** 加入 `-javaagent:unsup.jar`。

---

### 啟動器與前置工具連結

#### 官方啟動器必備
- **Fabric Installer**（安裝對應 `MC 1.19.4` 的 `Fabric Loader ≥ 0.18.4`）：https://fabricmc.net/use/installer/

#### 推薦第三方啟動器（可選）
- **Prism Launcher**：https://prismlauncher.org/
- **Modrinth App**：https://modrinth.com/app

> 如不打算更換啟動器，直接使用上方 1 行安裝指令即可（完整支援官方啟動器與常見第三方啟動器）。

---

### 模組與資源包清單

最新且完整的模組（含雙端／純客戶端／可選模組標示）、資源包（進遊戲自動套用／預先下載可選）及白話更新紀錄，請直接於 [**JustinTse257MTR 伺服器網站**](https://justintse257mtr-portal.jt257.workers.dev/) 查閱。

---

### 資源包分流與管理說明（管理員參考）

本整合包內置純客戶端 **Paxi**（連同前置 **YUNG's API**，伺服器免裝），將資源包分為兩類：
- **`config/paxi/resourcepacks/`（進遊戲自動套用）**：開 Game 時自動載入，無需玩家手動啟用或重載。
- **`resourcepacks/`（預先下載、可選啟用）**：隨整合包自動下載與更新，預設停用，由玩家於遊戲內自由開關。
- 管理員可於 [**JustinTse257MTR 伺服器網站**](https://justintse257mtr-portal.jt257.workers.dev/) 的「控制台」搜尋 Modrinth、上傳 `.zip` 資源包、調整可選模組或一次發佈所有變更，系統會自動透過 GitHub Actions 執行 `packwiz refresh` 並寫入白話更新紀錄。

---

<a id="english"></a>
## English

This repository hosts the auto-updating modpack for **JustinTse257MTR Server** (powered by Packwiz + `unsup`, with a PWA-enabled web portal).

### Server Version Requirements
- **Version Lock**: `MC 1.19.4` · `Fabric Loader ≥ 0.18.4` · `MTR 3.2.2-hotfix-1` (strictly locked to MTR 3 — do **not** upgrade to MTR 4)
- **Java**: `Java 17` recommended (bundled automatically by the official Minecraft Launcher)

> ⚠️ **Important Notice Before Installing**
> 1. **Completely close your Minecraft Launcher** before running the install command below.
> 2. The one-line installer **automatically detects your CPU / GPU / RAM to recommend optimal memory (RAM)**, detects existing **Official Launcher / TLauncher / Prism Launcher** installations (grouped by launcher), and provides a **native folder picker dialog** for custom directories.
> 3. Pressing Enter by default creates a fully isolated `gameDir` (`instances/JustinTse257MTR`) and dedicated profile while carrying over your existing keybinds and server list — **never overwriting your worlds, saves, or other profiles**.
> 4. Setup creates **`JustinTse257MTR 管理器`** on your Desktop so you can **sync updates, re-select optional mods, adjust RAM, or switch profiles** anytime.

---

### macOS Installation

1. Close your Minecraft Launcher completely.
2. Open **Terminal** and run this one-line command:

```bash
curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash
```

3. Next steps:
   - **Official Launcher**: Reopen the launcher and launch the **`JustinTse257MTR`** profile — mods and resource packs sync automatically on every launch.
   - **TLauncher / Prism Launcher / Other Launchers**: Pick a detected instance or choose a folder via the native folder picker; double-click **`JustinTse257MTR 管理器`** on your Desktop anytime to sync updates, toggle optional mods, adjust RAM, or switch profiles.

---

### Windows Installation

1. Close your Minecraft Launcher completely.
2. Open **PowerShell** (`Win + X` → **Terminal** or **Windows PowerShell**) and run this one-line command:

```powershell
irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex
```

3. Next steps:
   - **Official Launcher**: Reopen the launcher and launch the **`JustinTse257MTR`** profile — mods and resource packs sync automatically on every launch.
   - **TLauncher / Prism Launcher / Other Launchers**: Pick a detected instance or choose a folder via the native folder picker; double-click **`JustinTse257MTR 管理器`** on your Desktop anytime to sync updates, toggle optional mods, adjust RAM, or switch profiles.
   - **Optional Advanced Tip (Auto-Update in TLauncher)**: To enable automatic updates on every TLauncher launch, turn on **Separate directory for each version**, place `unsup.jar` and `unsup.ini` into that version's folder, and add `-javaagent:unsup.jar` to **JVM Arguments**.

---

### Launchers & Prerequisites

#### Required for Official Launcher
- **Fabric Installer** (install `Fabric Loader ≥ 0.18.4` for `MC 1.19.4`): https://fabricmc.net/use/installer/

#### Recommended Third-Party Launchers (Optional)
- **Prism Launcher**: https://prismlauncher.org/
- **Modrinth App**: https://modrinth.com/app

> You do not need to switch launchers — the one-line installer supports both the official launcher and popular third-party launchers out of the box.

---

### Mod & Resource Pack Inventory

For the live, always up-to-date list of mods (Server & Client / Client Only / Optional), resource packs (Auto-Apply / Pre-downloaded Optional), and plain-language update history, visit [**JustinTse257MTR Server Portal**](https://justintse257mtr-portal.jt257.workers.dev/).

---

### Resource Pack Split & Management (For Maintainers)

This pack includes client-only **Paxi** (with **YUNG's API**; not needed on the server) to separate resource packs into two tiers:
- **`config/paxi/resourcepacks/` (Auto-Apply on Launch)**: Automatically loaded on game launch without manual enabling.
- **`resourcepacks/` (Pre-downloaded / Optional)**: Automatically downloaded and kept up to date, disabled by default for players to toggle freely in-game.
- Admins can manage Modrinth packages, upload `.zip` resource packs, configure optional mods, and publish batch updates directly from the **Console** on [**JustinTse257MTR Server Portal**](https://justintse257mtr-portal.jt257.workers.dev/), which automatically triggers `packwiz refresh` via GitHub Actions and publishes plain-language changelog entries.
