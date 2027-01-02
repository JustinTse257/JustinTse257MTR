import { describe, expect, it } from "vitest";
import swJsSource from "../public/sw.js?raw";
import appSource from "../src/client/App.tsx?raw";
import profileModalSource from "../src/client/components/ProfileSettingsModal.tsx?raw";
import { PublicHome, buildChangelogDisplayTitle } from "../src/client/components/PublicHome";

const fsModId = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
};
const publicHomeRaw = readFileSync(new URL("../src/client/components/PublicHome.tsx", import.meta.url), "utf8");
import { readPortalCss } from "./helpers/readPortalCss";
const stylesSource = readPortalCss();
import { getDict } from "../src/client/i18n";
import {
  clearAllRamCache,
  getCachedAdminDrafts,
  getCachedAdminUsers,
  getCachedChangelogSummary,
  getCachedServerStatus,
  getRamCacheEpoch,
  setCachedAdminDrafts,
  setCachedAdminUsers,
  setCachedChangelogSummary,
  setCachedServerStatus
} from "../src/client/ramCache";
import { OFFLINE_CACHE_NAME, resolveVersionUpdateAction } from "../src/client/sw";
import { formatLocalizedOptionNote } from "../src/shared/mtr3";
import { parseMcStatusPayload } from "../src/worker/index";

describe("v1.8.2 Aternos offline proxy filter (parseMcStatusPayload)", () => {
  it("marks Aternos offline placeholders as offline with zero players", () => {
    expect(
      parseMcStatusPayload({
        online: true,
        players: { online: 0, max: 6 },
        version: { name_clean: "Aternos Offline", name_raw: "§cOffline" }
      })
    ).toEqual({ configured: true, online: false, playersOnline: 0, playersMax: 0 });

    expect(
      parseMcStatusPayload({
        online: true,
        players: { online: 0, max: 20 },
        motd: { clean: "This server is offline. Start it on Aternos.", raw: "" }
      })
    ).toEqual({ configured: true, online: false, playersOnline: 0, playersMax: 0 });

    expect(
      parseMcStatusPayload({
        online: true,
        players: { online: 0, max: 20 },
        motd: { clean: "Server not found", raw: "" }
      })
    ).toEqual({ configured: true, online: false, playersOnline: 0, playersMax: 0 });

    expect(
      parseMcStatusPayload({
        online: true,
        players: { online: 0, max: 0 },
        version: { name_clean: "1.19.4" }
      })
    ).toEqual({ configured: true, online: false, playersOnline: 0, playersMax: 0 });
  });

  it("keeps legitimate online responses intact", () => {
    const parsed = parseMcStatusPayload(
      {
        online: true,
        players: { online: 3, max: 12 },
        version: { name_clean: "Fabric 1.19.4" },
        motd: { clean: "Welcome to JustinTse257MTR!" }
      },
      128
    );
    expect(parsed).toEqual({
      configured: true,
      online: true,
      playersOnline: 3,
      playersMax: 12,
      version: "Fabric 1.19.4",
      latencyMs: 128
    });
  });
});

describe("v1.8.2 OS titles, PowerShell wording & bilingual note splitting", () => {
  it("unifies OS card labels and PowerShell guide summary in both zh and en", () => {
    const zh = getDict("zh");
    const en = getDict("en");
    expect(zh.winInstallLabel).toBe("Windows");
    expect(zh.macInstallLabel).toBe("macOS");
    expect(zh.linuxInstallLabel).toBe("Linux");
    expect(en.winInstallLabel).toBe("Windows");
    expect(en.macInstallLabel).toBe("macOS");
    expect(en.linuxInstallLabel).toBe("Linux");
    expect(zh.winHelpSummary).toBe("不知道怎麼開 PowerShell？點此查看 2 步教學");
    expect(en.winHelpSummary).toBe("How to open PowerShell? View 2-step guide");
    expect(zh.macHelpSummary).toBe("不知道怎麼開終端機？點此查看 2 步教學");
    expect(zh.linuxHelpSummary).toBe("不知道怎麼開終端機？點此查看 2 步教學");
  });

  it("strips unsup: and internal prefixes and splits semicolon bilingual notes cleanly", () => {
    expect(formatLocalizedOptionNote("unsup: 需配合 Sodium; Required with Sodium", "zh")).toBe("需配合 Sodium");
    expect(formatLocalizedOptionNote("unsup: 需配合 Sodium; Required with Sodium", "en")).toBe("Required with Sodium");
    expect(formatLocalizedOptionNote("[模組 / Mod] 需配合 Sodium; Required with Sodium", "en")).toBe(
      "Required with Sodium"
    );
    expect(formatLocalizedOptionNote("[模組 / Mod] Rendering optimization", "en")).toBe("Rendering optimization");
    expect(formatLocalizedOptionNote("unsup:   ", "zh")).toBe("");
    expect(publicHomeRaw).not.toContain("<strong>unsup:</strong>");
    expect(publicHomeRaw).toContain("ⓘ 提示：");
    expect(publicHomeRaw).toContain("ⓘ Note:");
  });
});

describe("v1.8.2 Full changelog title de-duplication", () => {
  it("compacts verbose comma-joined titles when a release has > 2 changes", () => {
    const changesZh = Array.from({ length: 17 }, (_, i) => `更新模組 ${i + 1}`);
    const verboseSummary = changesZh.join("、");
    const compactZh = buildChangelogDisplayTitle(verboseSummary, changesZh, "zh");
    expect(compactZh).toContain("17");
    expect(compactZh.length).toBeLessThan(verboseSummary.length);

    const changesEn = Array.from({ length: 17 }, (_, i) => `Updated mod ${i + 1}`);
    const verboseEn = changesEn.join(", ");
    const compactEn = buildChangelogDisplayTitle(verboseEn, changesEn, "en");
    expect(compactEn).toContain("17");
    expect(compactEn.length).toBeLessThan(verboseEn.length);
  });

  it("keeps short titles (<= 2 items) untouched", () => {
    expect(buildChangelogDisplayTitle("新增 Sodium", ["新增 Sodium 0.4.10"], "zh")).toBe("新增 Sodium");
  });
});

describe("v1.8.2 RAM-only tab cache & stale epoch guard", () => {
  it("caches slices in RAM only, ignores stale epoch writes, and clears cleanly", () => {
    clearAllRamCache();
    const e1 = getRamCacheEpoch();

    setCachedServerStatus({ visible: true, primary: { configured: true, online: false, playersOnline: 0, playersMax: 0 } }, e1);
    setCachedChangelogSummary({ items: [], page: 1, hasMore: false }, e1);
    setCachedAdminUsers({ users: [], pendingCount: 2 }, e1);
    setCachedAdminDrafts([], e1);

    expect(getCachedServerStatus()?.visible).toBe(true);
    expect(getCachedChangelogSummary()?.page).toBe(1);
    expect(getCachedAdminUsers()?.pendingCount).toBe(2);
    expect(getCachedAdminDrafts()).toEqual([]);

    clearAllRamCache();
    expect(getRamCacheEpoch()).toBe(e1 + 1);
    expect(getCachedServerStatus()).toBeNull();
    expect(getCachedChangelogSummary()).toBeNull();
    expect(getCachedAdminUsers()).toBeNull();
    expect(getCachedAdminDrafts()).toBeNull();

    // Stale request from previous epoch must NOT repopulate cache
    setCachedAdminUsers({ users: [], pendingCount: 99 }, e1);
    expect(getCachedAdminUsers()).toBeNull();
  });
});

describe("v1.8.2 SW v2, foreground version update, Keychain & UI guardrails", () => {
  it("upgrades sw.js cache to v2 and uses cache: no-cache for navigation requests", () => {
    expect(OFFLINE_CACHE_NAME).toBe("ftr-portal-offline-v2");
    expect(swJsSource).toContain("}v2`");
    expect(swJsSource).toContain('request.mode === "navigate"');
    expect(swJsSource).toContain('cache: "no-cache"');
  });

  it("resolves version updates without infinite reload loops and protects unsaved admin forms", () => {
    expect(
      resolveVersionUpdateAction({
        currentPortalVersion: "v1.8.0",
        currentCommitSha: "1111111",
        remotePortalVersion: "v1.8.0",
        remoteCommitSha: "1111111",
        hasUnsavedAdminChanges: false
      })
    ).toEqual({ action: "none", targetKey: null });

    expect(
      resolveVersionUpdateAction({
        currentPortalVersion: "v1.8.0",
        currentCommitSha: "1111111",
        remotePortalVersion: "v1.8.0",
        remoteCommitSha: "2222222",
        lastReloadedKey: null,
        hasUnsavedAdminChanges: false
      })
    ).toEqual({ action: "auto-reload", targetKey: "v1.8.0@2222222" });

    // Same targetKey already reloaded -> never reload again
    expect(
      resolveVersionUpdateAction({
        currentPortalVersion: "v1.8.0",
        currentCommitSha: "1111111",
        remotePortalVersion: "v1.8.0",
        remoteCommitSha: "2222222",
        lastReloadedKey: "v1.8.0@2222222",
        hasUnsavedAdminChanges: false
      })
    ).toEqual({ action: "none", targetKey: "v1.8.0@2222222" });

    // Unsaved admin edits -> gentle prompt instead of forced reload
    expect(
      resolveVersionUpdateAction({
        currentPortalVersion: "v1.8.0",
        currentCommitSha: "1111111",
        remotePortalVersion: "v1.8.2",
        remoteCommitSha: "2222222",
        lastReloadedKey: null,
        hasUnsavedAdminChanges: true
      })
    ).toEqual({ action: "prompt", targetKey: "v1.8.2@2222222" });
  });

  it("includes iPadOS Safari Keychain form attrs, hides color swatches for custom avatars, and unifies touch feedback CSS", () => {
    expect(appSource).toContain('method="post" action="/api/auth/login"');
    expect(appSource).toContain('name="username"');
    expect(appSource).toContain('name="password"');
    expect(appSource).toContain("visibilitychange");
    expect(profileModalSource).toContain("{!effectiveAvatarSrc && (");
    expect(stylesSource).toContain("-webkit-tap-highlight-color: transparent;");
    expect(stylesSource).not.toContain("scale(0.97)");
    expect(stylesSource).toContain("filter: brightness(0.92);");
    expect(stylesSource).toContain("@media (prefers-reduced-motion: reduce)");
    expect(stylesSource).toContain(".cmd-card-hero");
    expect(typeof PublicHome).toBe("function");
  });
});

describe("Server status pill alignment, class parity, MTR label & live version badge", () => {
  it("aligns server status pill classes and flex layout with PublicHome output", () => {
    const homeInstallCss = readFileSync(
      new URL("../src/client/styles/03-home-install.css", import.meta.url),
      "utf8"
    );

    expect(stylesSource).toMatch(
      /\.server-status-pills\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*align-items:\s*center;[^}]*gap:\s*0\.45rem;/
    );
    expect(homeInstallCss).not.toContain(".server-status-pill.is-online");
    expect(homeInstallCss).not.toContain(".server-status-pill.is-offline");
    expect(homeInstallCss).not.toMatch(/^\.status-dot\s*\{/m);

    expect(stylesSource).toMatch(/\.server-status-pill\.status-online\s*\{/);
    expect(stylesSource).toMatch(/\.server-status-pill\.status-offline\s*\{/);
    expect(stylesSource).toMatch(/\.server-status-dot\s*\{/);
    expect(stylesSource).toMatch(/\.server-status-pill\.status-online\s+\.server-status-dot\s*\{/);

    expect(publicHomeRaw).toContain('`server-status-pill ${node.online ? "status-online" : "status-offline"}`');
    expect(publicHomeRaw).toContain('className="server-status-dot"');
    expect(publicHomeRaw).toContain('className="server-status-pills"');
  });

  it("uses MTR label and prefers live primary version with compact offline fallback in .server-ver-badge", () => {
    expect(publicHomeRaw).toContain('<span className="spec-label">MTR</span>');
    expect(publicHomeRaw).not.toContain('<span className="spec-label">MTR Core</span>');

    const badgeMatch = publicHomeRaw.match(/<span className="server-ver-badge">([\s\S]*?)<\/span>/);
    expect(badgeMatch).not.toBeNull();
    const badgeBody = badgeMatch?.[1] || "";
    expect(badgeBody).toContain("serverStatus?.primary?.online && serverStatus.primary.version?.trim()");
    expect(badgeBody).toContain("serverStatus.primary.version.trim()");
    expect(badgeBody).toContain("MC ${config.mcVersion} · Fabric ≥ ${config.fabricLoaderMin}");
    expect(badgeBody).not.toContain("mtrVersion");
  });
});

