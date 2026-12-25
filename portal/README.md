# JustinTse257MTR 伺服器 — 管理網站部署指南 / JustinTse257MTR Server — Portal Deployment Guide

[繁體中文](#繁體中文) | [English](#english)

---

<a id="繁體中文"></a>
## 繁體中文

本子目錄（`portal/`）為 **JustinTse257MTR 伺服器** 專用的繁體中文＋English 雙語模組與資源包管理網站，支援部署於 **Cloudflare Pages + Pages Functions（推薦，可免費綁定 `*.is-a.dev` 自訂域名，香港／海外／中國內地免翻牆流暢存取）** 及 **Cloudflare Workers（Static Assets）**，並共用同一個 `PORTAL_KV` 與 Workers AI 綁定。

> ✅ 根目錄 `.packwizignore` 已加入 `portal/**`，本目錄完全不會影響原有 GitHub Pages 與 Packwiz / `unsup` 玩家自動同步分發。
> ✅ 全站零 Google Fonts／境外 CDN／Turnstile 依賴，純系統字型堆疊；Open Graph（`og:url`、`og:image`）會按實際訪問域名自動動態生成，零寫死域名。

---

### 部署前準備

1. 已安裝 Node.js 20+ 與 [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/)（或直接使用 `npx wrangler`）。
2. 已準備一個具有權限操作 `JustinTse257/JustinTse257MTR` 的 **GitHub Fine-grained Personal Access Token (`GITHUB_TOKEN`)**：
   - **Repository access**：僅選取 `JustinTse257/JustinTse257MTR`
   - **Repository permissions（必開）**：
     - `Actions`: **Read and write**（用於觸發 `packwiz.yml` 的 `batch_sync` 批量同步）
     - `Contents`: **Read and write**（用於讀取 `mods/` / 資源包清單及上傳本地 `.zip` / `.jar` 到 GitHub Releases）
     - `Issues`: **Read and write**（用於建立玩家建議、催更 `+1` 留言、標籤管理與審批關閉）
     - `Metadata`: **Read-only**（GitHub 預設自動選取）

---

### 部署步驟（推薦：Cloudflare Pages + Pages Functions，支援綁定 `*.is-a.dev`）

#### 1. Cloudflare Dashboard 連結 GitHub Repo（自動持續部署）

1. 在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，選擇 `JustinTse257/JustinTse257MTR`。
2. Build 設定：
   - **Production branch**：`main`
   - **Root directory**：`portal`
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
3. Cloudflare Pages 會自動讀取 `portal/wrangler.toml`（已預綁現有 `PORTAL_KV` ID `e8d8a239bdd543f9870ab512da385abb`、Workers AI `[ai]` 及公開 `[vars]`）並自動編譯 `portal/functions/[[path]].ts`。
4. 在 Pages 專案 → **Settings → Variables and Secrets** 填入以下 6 個 Secrets（Production 與 Preview 皆可設定），資料與舊 Workers 完全無縫共用零遺失：
   - 必填：`GITHUB_TOKEN`、`ADMIN_PASSWORD`、`SESSION_SECRET`
   - 選填：`INVITE_CODE`、`DISCORD_WEBHOOK_URL`、`ADMIN_DISCORD_WEBHOOK_URL`
5. 在 Pages 專案 → **Custom domains** 綁定你的免費 `*.is-a.dev` 子域名（例如 CNAME 指向 `<project>.pages.dev`），全站 API 與 Open Graph 預覽卡片將自動套用新域名。

#### 2. CLI 手動部署與本機開發

```bash
cd portal
npm install

# 執行自動化單元與 API 整合測試
npm test

# 建置並部署至 Cloudflare Pages（使用 portal/wrangler.toml）
npm run deploy:pages

# 如需相容部署至既有 Cloudflare Workers Static Assets（使用 portal/wrangler.workers.toml）
npm run deploy:workers

# 本機預覽 Pages + Functions（需先於 portal/.dev.vars 填入本機測試用 Secrets）
npm run build && npm run cf:dev
```

---

<a id="english"></a>
## English

This subdirectory (`portal/`) hosts the bilingual (Traditional Chinese + English) mod & resource pack management portal for **JustinTse257MTR Server**, supporting **Cloudflare Pages + Pages Functions** (recommended for free `*.is-a.dev` custom domains & smooth direct access in HK / Overseas / Mainland China) as well as **Cloudflare Workers (Static Assets)**, sharing the same `PORTAL_KV` and Workers AI bindings.

> ✅ `portal/**` is excluded in root `.packwizignore`, so this site never interferes with GitHub Pages or Packwiz / `unsup` client syncing.
> ✅ Zero third-party blocked CDNs, Google Fonts, or Turnstile; pure system font stack and dynamic runtime-origin Open Graph tags (`og:url`, `og:image`).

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

#### 1. Cloudflare Pages Git Integration (Recommended for free `*.is-a.dev` custom domains)

1. In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, select `JustinTse257/JustinTse257MTR`.
2. Build settings:
   - **Production branch**: `main`
   - **Root directory**: `portal`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Cloudflare Pages automatically reads `portal/wrangler.toml` (pre-bound to `PORTAL_KV` ID `e8d8a239bdd543f9870ab512da385abb`, Workers AI `[ai]`, and public `[vars]`) and compiles `portal/functions/[[path]].ts`.
4. Add the 6 Secrets under **Settings → Variables and Secrets** (zero data loss; shares the same KV namespace):
   - Required: `GITHUB_TOKEN`, `ADMIN_PASSWORD`, `SESSION_SECRET`
   - Optional: `INVITE_CODE`, `DISCORD_WEBHOOK_URL`, `ADMIN_DISCORD_WEBHOOK_URL`
5. Attach your custom domain (e.g. `*.is-a.dev`) under **Custom domains** — API routes and Open Graph meta tags automatically adapt to the live request origin.

#### 2. CLI Deployment & Local Testing

```bash
cd portal
npm install

# Run automated tests
npm test

# Deploy to Cloudflare Pages (uses portal/wrangler.toml)
npm run deploy:pages

# Deploy to Cloudflare Workers Static Assets (uses portal/wrangler.workers.toml)
npm run deploy:workers

# Local preview with Pages Functions
npm run build && npm run cf:dev
```

