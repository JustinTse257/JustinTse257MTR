# JustinTse257MTR 伺服器 — 管理網站部署指南 / JustinTse257MTR Server — Portal Deployment Guide

[繁體中文](#繁體中文) | [English](#english)

---

<a id="繁體中文"></a>
## 繁體中文

本子目錄（`portal/`）為 **JustinTse257MTR 伺服器** 專用的繁體中文＋English 雙語模組與資源包管理網站，部署於 **Cloudflare Workers（Static Assets + Cloudflare KV）**。

> ✅ 根目錄 `.packwizignore` 已加入 `portal/**`，本目錄完全不會影響原有 GitHub Pages 與 Packwiz / `unsup` 玩家自動同步分發。

---

### 部署前準備

1. 已安裝 Node.js 20+ 與 [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)（或直接使用 `npx wrangler`）。
2. 已準備一個具有權限操作 `JustinTse257/JustinTse257MTR` 的 **GitHub Fine-grained Personal Access Token (`GITHUB_TOKEN`)**：
   - **Repository access**：僅選取 `JustinTse257/JustinTse257MTR`
   - **Repository permissions（必開）**：
     - `Actions`: **Read and write**（用於觸發 `packwiz.yml` 的 `batch_sync` 批量同步）
     - `Contents`: **Read and write**（用於讀取 `mods/` / 資源包清單及上傳本地 `.zip` 到 GitHub Releases）
     - `Issues`: **Read and write**（用於建立玩家建議、催更 `+1` 留言、標籤管理與審批關閉）
     - `Metadata`: **Read-only**（GitHub 預設自動選取）

---

### 部署步驟

#### 1. 安裝依賴並登入 Cloudflare

```bash
cd portal
npm install
npx wrangler login
```

#### 2. 建立 Cloudflare KV Namespace（`PORTAL_KV`）

```bash
npx wrangler kv namespace create PORTAL_KV
npx wrangler kv namespace create PORTAL_KV --preview
```

將指令輸出中的 `id` 與 `preview_id` 填入 `portal/wrangler.toml` 的 `[[kv_namespaces]]` 區塊：

```toml
[[kv_namespaces]]
binding = "PORTAL_KV"
id = "<貼上你的 production KV id>"
preview_id = "<貼上你的 preview KV id>"
```

#### 3. 設定 Cloudflare Worker Secrets（機密變數）

> ⚠️ 所有密碼、Token 與 Webhook **只可透過 `wrangler secret put` 或 Cloudflare Dashboard Secrets 設定**，切勿寫死在 `wrangler.toml` 或原始碼內！

**必填 Secrets：**

```bash
# 1. GitHub Fine-grained PAT（見上方所需權限）
npx wrangler secret put GITHUB_TOKEN

# 2. 管理後台登入密碼（建議設定高強度密碼）
npx wrangler secret put ADMIN_PASSWORD

# 3. Session Cookie HMAC-SHA256 簽章金鑰（建議使用至少 32 字元隨機字串，例如 openssl rand -hex 32）
npx wrangler secret put SESSION_SECRET
```

**選填 Secrets：**

```bash
# 4. 會員註冊群組暗號（若設定，新會員註冊時必填；若不設定則開放免暗號註冊，仍須管理員批核）
npx wrangler secret put INVITE_CODE

# 5. 公開 Discord 群組 Webhook（用於發送新建議提醒與審批結果雙語公告；未設定則略過）
npx wrangler secret put DISCORD_WEBHOOK_URL

# 6. 管理員私人頻道 Discord Webhook（專門推送新會員註冊通知，避免公開群洗版；若未設定則自動回退使用 DISCORD_WEBHOOK_URL）
npx wrangler secret put ADMIN_DISCORD_WEBHOOK_URL
```

#### 4. 建置前端並部署到 Cloudflare Workers

```bash
npm run build
npx wrangler deploy
```

部署成功後，Cloudflare 會回傳你的專屬網址（例如 `https://justintse257mtr-portal.<你的子網域>.workers.dev`），同時提供靜態前端與 `/api/*` API。

#### 5. 本機開發與測試

```bash
# 執行自動化單元與 API 整合測試
npm test

# 建置前端並以 Wrangler 本機預覽（需先於 portal/.dev.vars 填入本機測試用 Secrets）
npm run build && npx wrangler dev
```

---

<a id="english"></a>
## English

This subdirectory (`portal/`) hosts the bilingual (Traditional Chinese + English) mod & resource pack management portal for **JustinTse257MTR Server**, deployed on **Cloudflare Workers (Static Assets + Cloudflare KV)**.

> ✅ `portal/**` is excluded in root `.packwizignore`, so this site never interferes with GitHub Pages or Packwiz / `unsup` client syncing.

---

### Prerequisites

1. Node.js 20+ and [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) (or `npx wrangler`).
2. A **GitHub Fine-grained Personal Access Token (`GITHUB_TOKEN`)** scoped to `JustinTse257/JustinTse257MTR` with:
   - `Actions`: **Read and write** (dispatch `packwiz.yml` `batch_sync`)
   - `Contents`: **Read and write** (read pack inventory & upload `.zip` packs to GitHub Releases)
   - `Issues`: **Read and write** (create suggestions, post `+1` upvote comments, update labels & close issues)
   - `Metadata`: **Read-only**

---

### Deployment Steps

#### 1. Install dependencies & sign in to Cloudflare

```bash
cd portal
npm install
npx wrangler login
```

#### 2. Create Cloudflare KV Namespace (`PORTAL_KV`)

```bash
npx wrangler kv namespace create PORTAL_KV
npx wrangler kv namespace create PORTAL_KV --preview
```

Paste the returned `id` and `preview_id` into `portal/wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "PORTAL_KV"
id = "<your production KV id>"
preview_id = "<your preview KV id>"
```

#### 3. Configure Cloudflare Worker Secrets

> ⚠️ Never hardcode secrets in `wrangler.toml` or source code. Always store them via `wrangler secret put` or Cloudflare Dashboard Secrets.

**Required Secrets:**

```bash
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```

**Optional Secrets:**

```bash
# Group invite code required during member registration (omit to disable)
npx wrangler secret put INVITE_CODE

# Public Discord channel webhook for suggestions & approval announcements
npx wrangler secret put DISCORD_WEBHOOK_URL

# Private admin Discord channel webhook for new member registration alerts
# (falls back to DISCORD_WEBHOOK_URL if unset; skipped if both are unset)
npx wrangler secret put ADMIN_DISCORD_WEBHOOK_URL
```

#### 4. Build & Deploy

```bash
npm run build
npx wrangler deploy
```

#### 5. Local Testing

```bash
npm test
```
