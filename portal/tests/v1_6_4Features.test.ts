import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import pkgRaw from "../package.json?raw";
import routesRaw from "../public/_routes.json?raw";
import icon512DataUrl from "../public/icon-512.png?inline";
import manifestRaw from "../public/manifest.webmanifest?raw";
import appSource from "../src/client/App.tsx?raw";
import draftsSource from "../src/client/components/AdminDraftsPanel.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import iconsSource from "../src/client/components/Icons.tsx?raw";
import modalSource from "../src/client/components/ModalDialog.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsSource from "../src/client/components/SuggestionsView.tsx?raw";
import i18nSource from "../src/client/i18n.ts?raw";
import { getDict, SAFE_RESOURCE_SITES } from "../src/client/i18n";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";

import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";
import { readPortalCss } from "./helpers/readPortalCss";

const adminDashboardSource = readAdminDashboardSource();
const stylesSource = readPortalCss();

const manifest = JSON.parse(manifestRaw) as {
  icons: Array<{ src: string; sizes: string; type: string }>;
};
const routesJson = JSON.parse(routesRaw) as { exclude: string[] };
const pkgJson = JSON.parse(pkgRaw) as { version: string };

function decodeBase64Bytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

describe("v1.6.4 Bug Fixes & Loading Protection", () => {
  it("prevents install command flash before /api/bootstrap completes", () => {
    expect(appSource).not.toContain("curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh");
    expect(appSource).not.toContain("irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1");
    expect(appSource).toContain("bootstrapReady");
    expect(appSource).toContain("loadBootstrap()");
    expect(publicHomeSource).toContain("bootstrapReady = false");
    expect(publicHomeSource).toContain("install-loading-skel");
  });

  it("removes all undefined .badge-mtr3 references", () => {
    expect(appSource).not.toContain("badge-mtr3");
    expect(draftsSource).not.toContain("badge-mtr3");
    expect(suggestionsSource).not.toContain("badge-mtr3");
    expect(appSource).toContain("badge-danger");
    expect(draftsSource).toContain("badge-danger");
    expect(suggestionsSource).toContain("badge-both");
  });

  it("replaces all 4 missing-glyph close symbols (U+2715) with inline SVG CloseIcon", () => {
    expect(iconsSource).toContain("export function CloseIcon");
    expect(modalSource).not.toContain("✕");
    expect(adminDashboardSource).not.toContain("✕");
    expect(suggestionsSource).not.toContain("✕");
    expect(modalSource).toContain("<CloseIcon");
    expect(adminDashboardSource).toContain("<CloseIcon");
    expect(suggestionsSource).toContain("<CloseIcon");
  });

  it("uses CSS Grid stacking for lock overlays so bottom corners are never clipped", () => {
    expect(stylesSource).toMatch(/\.vis-lock-shell\s*\{[^}]*display:\s*grid;/);
    expect(stylesSource).toMatch(/\.vis-skel-backdrop\s*\{[^}]*grid-area:\s*1\s*\/\s*1;/);
    expect(stylesSource).toMatch(/\.vis-glass-overlay\s*\{[^}]*grid-area:\s*1\s*\/\s*1;/);
  });

  it("provides bilingual zero-result search empty states with Clear Search button", () => {
    expect(publicHomeSource).toContain("empty-search-state");
    expect(publicHomeSource).toContain("t.noSearchResults");
    expect(publicHomeSource).toContain("t.clearSearchBtn");
    expect(getDict("zh").clearSearchBtn).toBe("清除搜尋");
    expect(getDict("en").clearSearchBtn).toBe("Clear Search");
  });

  it("fixes mobile 3-tab scrollbar and truncation on Add card", () => {
    expect(adminDashboardSource).toContain("外部連結／大檔拉取");
    expect(adminDashboardSource).toContain("外部連結");
    expect(stylesSource).toMatch(/\.add-tablist\s*\{[^}]*scrollbar-width:\s*none;/);
    expect(stylesSource).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
  });
});

describe("v1.6.4 UX Polish, Plain-Language Copy, MTRBBS & PWA Assets", () => {
  it("computes dynamic pending banner from actual OS lock states and pending submit permission", () => {
    expect(publicHomeSource).toContain("buildPendingNote");
    expect(publicHomeSource).toContain('allowSubmitRoles?.includes("pending")');
    expect(publicHomeSource).toContain("unlockedOs");
    expect(publicHomeSource).toContain("install_sync_linux");
  });

  it("moves server IP exposure hint below toggle as a gentle notice", () => {
    expect(panelSource).toContain("vis-enable-row-stack");
    expect(panelSource).toContain("vis-ip-hint");
    expect(panelSource).toContain("關閉遮蓋將向訪客公開伺服器 IP");
    expect(panelSource).not.toContain('style={{ color: "var(--rail-red)" }}');
  });

  it("polishes home card visuals: neutral MTR Core card, launcher tip spacing, version wrapping & balanced board", () => {
    expect(publicHomeSource).not.toContain("spec-box-accent");
    expect(stylesSource).toMatch(/\.hero-pre-bar\s*\{[^}]*margin-top:\s*0\.9rem;/);
    expect(stylesSource).toMatch(/\.version-tag\s*\{[^}]*text-overflow:\s*ellipsis;/);
    expect(stylesSource).toMatch(/\.suggest-layout\s*\{[^}]*align-items:\s*start;/);
  });

  it("standardizes plain-language copy across Chinese and English", () => {
    const zh = getDict("zh");
    const en = getDict("en");
    expect(zh.devModeHint).toContain("跨裝置自動同步");
    expect(zh.devModeHint).not.toContain("手機與電腦自動同步");
    expect(en.devModeHint).toContain("Syncs across devices");

    expect(zh.scanCustomFilesBtn).toBe("手動檔配對 Modrinth");
    expect(zh.scanCustomFilesHint).toContain("非 Modrinth 手動上傳檔案");
    expect(adminDashboardSource).toContain("<LinkSyncIcon");
    expect(adminDashboardSource).toContain("t.scanCustomFilesHint");

    expect(zh.sideClient).toBe("客戶端");
    expect(zh.sideBoth).toBe("客戶端及伺服器端");
    expect(zh.rpOptional).toBe("手動啟用");
    expect(adminDashboardSource).toContain("標準同步（推薦）");
    expect(adminDashboardSource).toContain("遊戲內手動啟用");
    expect(adminDashboardSource).toContain("同步時可選下載");
    expect(adminDashboardSource).not.toContain("純電腦");
    expect(panelSource).not.toContain("純電腦");
    expect(i18nSource).not.toContain("純電腦");
  });

  it("adds combined MTRBBS card with both official domains", () => {
    const mtrbbs = SAFE_RESOURCE_SITES.find((s) => s.name === "MTRBBS");
    expect(mtrbbs).toBeDefined();
    const urls = (mtrbbs?.subLinks || []).map((l) => l.url);
    expect(urls).toContain("https://www.mtrbbs.top/");
    expect(urls).toContain("https://www.mtrbbs.com.cn/");
    expect(suggestionsSource).toContain("safe-site-sublinks");
  });

  it("ships valid 512x512 /icon-512.png and wires manifest, _routes.json, index.html & Share button", () => {
    expect(icon512DataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const pngBuf = decodeBase64Bytes(icon512DataUrl);
    const view = new DataView(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength);
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    expect(Array.from(pngBuf.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR width & height = 512x512
    expect(view.getUint32(16, false)).toBe(512);
    expect(view.getUint32(20, false)).toBe(512);

    expect(manifest.icons.some((i) => i.src.startsWith("/icon-512.png") && i.sizes === "512x512")).toBe(true);
    expect(routesJson.exclude).toContain("/icon-512.png");
    expect(indexHtml).toContain("/icon-512.png");
    expect(appSource).toContain("navigator.share");
    expect(appSource).toContain("footer-share-btn");
  });

  it("keeps current version synchronized across changelog and package.json and stays strictly Mainland China accessible (zero CDN/Fonts/Turnstile)", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(pkgJson.version).toBe(CURRENT_PORTAL_VERSION.replace(/^v/, ""));
    expect(PORTAL_CHANGELOG.some((r) => r.version === "v1.6.4")).toBe(true);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
    expect(appSource).not.toMatch(/\.workers\.dev/i);
    expect(publicHomeSource).not.toMatch(/\.workers\.dev|\.pages\.dev/i);
  });
});
