# JustinTse257MTR 伺服器 / JustinTse257MTR Server

[![Test Installers (macOS, Windows & Linux E2E)](https://github.com/JustinTse257/JustinTse257MTR/actions/workflows/test-installers.yml/badge.svg)](https://github.com/JustinTse257/JustinTse257MTR/actions/workflows/test-installers.yml)

> **伺服器網站 / Server Portal**：
> - **主網址 / Primary**：https://justintse257mtr-server-web.jt257.is-a.dev/
> - **備用網址 / Backup**：https://justintse257mtr-server-web.pages.dev/
> - 繁體中文：前往網站即可瀏覽最新模組與資源包清單、查看白話更新紀錄、提交模組／資源包建議，以及一鍵複製安裝指令。
> - English: Visit the portal to browse the live mod & resource pack inventory, read plain-language update summaries, submit suggestions, and copy one-line install commands.

[繁體中文](#繁體中文) | [English](#english)

---

<a id="繁體中文"></a>
## 繁體中文

本整合包為 **JustinTse257MTR 伺服器**專用的自動同步整合包（支援離線瀏覽網站及 Packwiz + `unsup` 自動同步）。

### 伺服器版本需求
- **版本規格**：`MC 1.19.4` · `Fabric Loader ≥ 0.18.4` · `MTR 3.2.2-hotfix-1`（嚴格鎖定 MTR 3，請勿升級至 MTR 4）
- **Java 版本**：建議 `Java 17`（各常見啟動器大多已內置）

> ⚠️ **安裝前重要提醒**
> 1. **請先完全關閉 Minecraft 啟動器**，再執行下方安裝指令（安裝程式亦會自動檢查運行中的常見啟動器）。
> 2. 啟動安裝程式後先選擇語言（繁體中文 / English），全程以選定語言操作；自動偵測本機啟動器與硬體配置（CPU / GPU / RAM），支援 **9 款自動寫入啟動器**（官方啟動器、Prism / MultiMC / PolyMC / Freesm / ElyPrismLauncher / UltimMC、SKlauncher、TLauncher）及**其他所有啟動器安全萬用模式**（自動匯出 `.mrpack` 與重複模組檢查）。
> 3. 預設可建立完全獨立的遊戲資料夾（`instances/JustinTse257MTR`）與獨立設定檔，自動繼承原有按鍵設定與伺服器列表，**絕不會覆蓋你原本的世界存檔、設定檔或其他版本的模組**。
> 4. 安裝完成後會於桌面建立 **`JustinTse257MTR 管理器`**，日後隨時可一鍵**同步更新、重選可選模組、調整記憶體（RAM）、切換設定檔、切換語言或安全移除整合包**。

---

### Windows 安裝教學

1. 先完全關閉 Minecraft 啟動器。
2. 開啟 **PowerShell**（按 `Win + X` 選擇「終端機」或「Windows PowerShell」），貼上並執行以下 1 行指令：

```powershell
irm https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-win.ps1 | iex
```

### macOS 安裝教學

1. 先完全關閉 Minecraft 啟動器。
2. 開啟「終端機（Terminal）」，貼上並執行以下 1 行指令：

```bash
curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-mac.sh | bash
```

### Linux 安裝教學

1. 先完全關閉 Minecraft 啟動器。
2. 開啟終端機，貼上並執行以下 1 行指令：

```bash
curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-linux.sh | bash
```

> 若主網址暫時無法連線，可將上述指令內的網域替換為備用網址 `justintse257mtr-server-web.pages.dev`。

---

### 啟動器與前置工具連結

- **Fabric Installer**（安裝對應 `MC 1.19.4` 的 `Fabric Loader ≥ 0.18.4`）：https://fabricmc.net/use/installer/
- **更多啟動器設定指南**（涵蓋 28 款正版及支援離線帳號啟動器）：請參閱 [伺服器網站](https://justintse257mtr-server-web.jt257.is-a.dev/)。

---

### 模組與資源包清單

最新且完整的模組（含客戶端及伺服器端／客戶端／伺服器端標示與可選模組）、資源包（進遊戲自動套用／預先下載可選）及白話更新紀錄，請直接於 [**JustinTse257MTR 伺服器網站**](https://justintse257mtr-server-web.jt257.is-a.dev/)（備用網址：https://justintse257mtr-server-web.pages.dev/）查閱。

---

### 資源包分流與管理說明（管理員參考）

本整合包內置純客戶端 **Paxi**（連同前置 **YUNG's API**，伺服器免裝），將資源包分為兩類：
- **`config/paxi/resourcepacks/`（進遊戲自動套用）**：開 Game 時自動載入，無需玩家手動啟用或重載。
- **`resourcepacks/`（預先下載、可選啟用）**：隨整合包自動下載與更新，預設停用，由玩家於遊戲內自由開關。
- 管理員可於 [**JustinTse257MTR 伺服器網站**](https://justintse257mtr-server-web.jt257.is-a.dev/) 控制台統一管理模組、資源包與發佈更新。

---

<a id="english"></a>
## English

This repository hosts the auto-updating modpack for **JustinTse257MTR Server** (powered by Packwiz + `unsup`, with an offline-capable web portal).

### Server Version Requirements
- **Version Lock**: `MC 1.19.4` · `Fabric Loader ≥ 0.18.4` · `MTR 3.2.2-hotfix-1` (strictly locked to MTR 3 — do **not** upgrade to MTR 4)
- **Java**: `Java 17` recommended (bundled by most modern launchers)

> ⚠️ **Important Notice Before Installing**
> 1. **Completely close your Minecraft launcher** before running the install command below (the installer also checks for running launchers).
> 2. Choose your preferred language at Step 0 (繁體中文 / English). The installer auto-detects installed launchers and hardware specs (CPU / GPU / RAM), supporting **9 auto-configured launchers** (Official Launcher, Prism / MultiMC / PolyMC / Freesm / ElyPrismLauncher / UltimMC, SKlauncher, TLauncher) plus a **Universal Safe Mode** (with `.mrpack` export and duplicate mod ID checks) for all other launchers.
> 3. By default, setup creates an isolated game directory (`instances/JustinTse257MTR`) and profile while carrying over your keybinds and server list — **never overwriting your worlds, saves, or other profiles**.
> 4. Setup creates **`JustinTse257MTR Manager`** on your Desktop so you can **sync updates, change optional mods, adjust RAM, switch profiles, switch language, or safely uninstall** anytime.

---

### Windows Installation

1. Close your Minecraft launcher completely.
2. Open **PowerShell** (`Win + X` → **Terminal** or **Windows PowerShell**) and run:

```powershell
irm https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-win.ps1 | iex
```

### macOS Installation

1. Close your Minecraft launcher completely.
2. Open **Terminal** and run:

```bash
curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-mac.sh | bash
```

### Linux Installation

1. Close your Minecraft launcher completely.
2. Open a terminal and run:

```bash
curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-linux.sh | bash
```

> If the primary URL is temporarily unreachable, replace the hostname with the backup URL `justintse257mtr-server-web.pages.dev`.

---

### Launchers & Prerequisites

- **Fabric Installer** (install `Fabric Loader ≥ 0.18.4` for `MC 1.19.4`): https://fabricmc.net/use/installer/
- **Full Launcher Guides** (covering 28 launchers including Microsoft & offline-account launchers): visit the [Server Portal](https://justintse257mtr-server-web.jt257.is-a.dev/).

---

### Mod & Resource Pack Inventory

For the live list of mods (Client & Server / Client / Server and optional mods), resource packs (Auto-Apply / Pre-downloaded Optional), and plain-language update history, visit [**JustinTse257MTR Server Portal**](https://justintse257mtr-server-web.jt257.is-a.dev/) (Backup: https://justintse257mtr-server-web.pages.dev/).

---

### Resource Pack Split & Management (For Maintainers)

This pack includes client-only **Paxi** (with **YUNG's API**; not needed on the server) to separate resource packs into two tiers:
- **`config/paxi/resourcepacks/` (Auto-Apply on Launch)**: Automatically loaded on game launch without manual enabling.
- **`resourcepacks/` (Pre-downloaded / Optional)**: Automatically downloaded and kept up to date, disabled by default for players to toggle freely in-game.
- Admins can manage packages and publish updates directly from the Console on [**JustinTse257MTR Server Portal**](https://justintse257mtr-server-web.jt257.is-a.dev/).
