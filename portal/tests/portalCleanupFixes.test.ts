import { describe, expect, it } from "vitest";
import swJsSource from "../public/sw.js?raw";
import appSource from "../src/client/App.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import launcherGuideSource from "../src/client/components/LauncherGuideModal.tsx?raw";
import adminLauncherStatusCardSource from "../src/client/components/admin/AdminLauncherStatusCard.tsx?raw";
import { readPortalCss } from "./helpers/readPortalCss";
import { DEFAULT_PACK_CATEGORIES, PACK_CATEGORY_SCHEMA_VERSION } from "../src/shared/visibilityDefaults";
import { suggestModCategoryId } from "../src/client/zipInspect";
import { inferCategoryForPackItem } from "../src/client/components/visibility/visibilityConstants";
import {
  PACK_DISPLAY_STORAGE_KEY,
  getPackDisplaySettings,
  savePackDisplaySettings,
  upgradeLegacyPackCategories
} from "../src/worker/visibility/packDisplay";
import { buildAdminPackItemEntries } from "../src/worker/visibility/packEntries";
import { buildSafeVisibilityDiscordSummary } from "../src/worker/discord";
import { isImmutableStaticAssetPath } from "../src/client/sw";
import type { PackModItem, PackResourcePackItem, PublicUser } from "../src/shared/types";

class MemoryKV {
  private store = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async list(): Promise<{ keys: Array<{ name: string }> }> {
    return { keys: Array.from(this.store.keys()).map((name) => ({ name })) };
  }
}

describe("Portal cleanup & fixes verification suite", () => {
  it("1. upgrades default pack categories and auto-categorization rules with smooth KV migration", async () => {
    const byId = new Map(DEFAULT_PACK_CATEGORIES.map((c) => [c.id, c]));
    expect(byId.get("mtr-core")).toMatchObject({ nameZh: "MTR 系列", nameEn: "MTR & Addons" });
    expect(byId.get("performance")).toMatchObject({ nameZh: "效能優化", nameEn: "Performance" });
    expect(byId.get("visuals")).toMatchObject({ nameZh: "畫面／光影", nameEn: "Visuals & Shaders" });
    expect(byId.get("audio")).toMatchObject({ nameZh: "音效", nameEn: "Audio" });
    expect(byId.get("general-pack")).toMatchObject({ nameZh: "一般資源包", nameEn: "General Resource Packs" });

    // Performance mods
    expect(suggestModCategoryId({ modId: "sodium", name: "Sodium" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "lithium", name: "Lithium" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "phosphor", name: "Phosphor" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "krypton", name: "Krypton" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "lazydfu", name: "LazyDFU" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "smoothboot", name: "Smooth Boot" })).toBe("performance");
    expect(suggestModCategoryId({ modId: "lazy-language-loader", name: "Lazy Language Loader" })).toBe("performance");

    // Visuals & Shaders mods (must win over generic "sodium")
    expect(suggestModCategoryId({ modId: "iris", name: "Iris Shaders" })).toBe("visuals");
    expect(suggestModCategoryId({ modId: "indium", name: "Indium" })).toBe("visuals");
    expect(suggestModCategoryId({ modId: "sodium-extra", name: "Sodium Extra" })).toBe("visuals");
    expect(suggestModCategoryId({ modId: "reeses-sodium-options", name: "Reese's Sodium Options" })).toBe("visuals");
    expect(suggestModCategoryId({ modId: "sodium-blending-registry", name: "Sodium Blending Registry" })).toBe("visuals");

    // Audio mods
    expect(suggestModCategoryId({ modId: "dsurround", name: "Dynamic Sound Filters" })).toBe("audio");
    expect(suggestModCategoryId({ modId: "sound_physics_remastered", name: "Sound Physics Remastered" })).toBe("audio");

    // Libraries including YUNG's API
    expect(suggestModCategoryId({ modId: "yungsapi", name: "YUNG's API" })).toBe("library");
    expect(suggestModCategoryId({ modId: "architectury", name: "Architectury API" })).toBe("library");
    expect(suggestModCategoryId({ modId: "cloth-config", name: "Cloth Config API" })).toBe("library");
    expect(suggestModCategoryId({ modId: "balm", name: "Balm" })).toBe("library");
    expect(suggestModCategoryId({ modId: "collective", name: "Collective" })).toBe("library");

    // inferCategoryForPackItem integration
    expect(
      inferCategoryForPackItem(
        { path: "mods/sodium-extra.pw.toml", name: "Sodium Extra", kind: "mod", side: "client" },
        { slug: "sodium-extra" },
        DEFAULT_PACK_CATEGORIES
      )
    ).toBe("visuals");
    expect(
      inferCategoryForPackItem(
        { path: "mods/sound-physics-remastered.pw.toml", name: "Sound Physics Remastered", kind: "mod", side: "client" },
        { slug: "sound-physics-remastered" },
        DEFAULT_PACK_CATEGORIES
      )
    ).toBe("audio");

    // Smooth KV legacy migration: preserves custom renames, custom categories, and existing itemCategories
    const kv = new MemoryKV();
    await kv.put(
      PACK_DISPLAY_STORAGE_KEY,
      JSON.stringify({
        sortMode: "category",
        customOrderMods: [],
        customOrderRps: [],
        mergeAdjacentLocked: true,
        categories: [
          { id: "mtr-core", nameZh: "MTR 核心／擴展", nameEn: "MTR Core & Addons", order: 0 },
          { id: "library", nameZh: "前置 API", nameEn: "Libraries & APIs", order: 1 },
          { id: "performance", nameZh: "畫面優化", nameEn: "Performance & Visuals", order: 2 },
          { id: "utility", nameZh: "我的實用工具", nameEn: "My Utilities", order: 3 },
          { id: "general-pack", nameZh: "一般材質／音效包", nameEn: "General Textures & Audio", order: 4 },
          { id: "custom-cat", nameZh: "自訂分類", nameEn: "Custom Cat", order: 5 }
        ],
        itemCategories: {
          "mods/sodium.pw.toml": "performance",
          "mods/custom.pw.toml": "custom-cat"
        },
        items: {}
      })
    );

    const loaded = await getPackDisplaySettings(kv as unknown as KVNamespace);
    const loadedMap = new Map((loaded.categories || []).map((c) => [c.id, c]));
    expect(loadedMap.get("mtr-core")).toMatchObject({ nameZh: "MTR 系列", nameEn: "MTR & Addons" });
    expect(loadedMap.get("performance")).toMatchObject({ nameZh: "效能優化", nameEn: "Performance" });
    expect(loadedMap.get("visuals")).toMatchObject({ nameZh: "畫面／光影", nameEn: "Visuals & Shaders" });
    expect(loadedMap.get("audio")).toMatchObject({ nameZh: "音效", nameEn: "Audio" });
    expect(loadedMap.get("utility")).toMatchObject({ nameZh: "我的實用工具", nameEn: "My Utilities" });
    expect(loadedMap.get("general-pack")).toMatchObject({ nameZh: "一般資源包", nameEn: "General Resource Packs" });
    expect(loadedMap.get("custom-cat")).toMatchObject({ nameZh: "自訂分類", nameEn: "Custom Cat" });
    expect(loaded.itemCategories).toEqual({
      "mods/sodium.pw.toml": "performance",
      "mods/custom.pw.toml": "custom-cat"
    });

    // Once saved with schema v2, deliberate category deletions are respected
    await savePackDisplaySettings(kv as unknown as KVNamespace, {
      ...loaded,
      categories: (loaded.categories || []).filter((c) => c.id !== "audio")
    });
    const reloaded = await getPackDisplaySettings(kv as unknown as KVNamespace);
    expect((reloaded.categories || []).some((c) => c.id === "audio")).toBe(false);
    expect(upgradeLegacyPackCategories(reloaded.categories || [], PACK_CATEGORY_SCHEMA_VERSION)).toEqual(
      reloaded.categories
    );
  });

  it("2a. sorts admin pack items by display name (case-insensitive) instead of .pw.toml slug", () => {
    const owner: PublicUser = {
      id: "admin",
      displayName: "Owner",
      role: "owner",
      status: "approved",
      avatarColor: "#0b3c5d",
      initials: "OW",
      createdAt: "2026-01-01T00:00:00Z"
    };
    const mods: PackModItem[] = [
      {
        path: "mods/fabric-api.pw.toml",
        slug: "fabric-api",
        name: "Fabric API",
        filename: "fabric-api.jar",
        side: "both",
        downloadUrl: "",
        sourceUrl: "",
        versionLabel: "0.87.2",
        mtr3Locked: false
      },
      {
        path: "mods/mtr-ante.pw.toml",
        slug: "mtr-ante",
        name: "Aphrodite's Nemo's Transit Expansion",
        filename: "mtr-ante.jar",
        side: "both",
        downloadUrl: "",
        sourceUrl: "",
        versionLabel: "0.5.1",
        mtr3Locked: true
      },
      {
        path: "mods/the-tube.pw.toml",
        slug: "the-tube",
        name: "MTR London Underground Addon",
        filename: "the-tube.jar",
        side: "both",
        downloadUrl: "",
        sourceUrl: "",
        versionLabel: "2.1.0",
        mtr3Locked: true
      },
      {
        path: "mods/sodium.pw.toml",
        slug: "sodium",
        name: "Sodium",
        filename: "sodium.jar",
        side: "client",
        downloadUrl: "",
        sourceUrl: "",
        versionLabel: "0.4.10",
        mtr3Locked: false
      }
    ];
    const rps: PackResourcePackItem[] = [
      {
        path: "resourcepacks/z-pack.pw.toml",
        name: "Alpha Sounds",
        filename: "z-pack.zip",
        mode: "optional",
        isMetafile: true,
        downloadUrl: "",
        sourceUrl: ""
      },
      {
        path: "resourcepacks/a-pack.pw.toml",
        name: "beta signs",
        filename: "a-pack.zip",
        mode: "optional",
        isMetafile: true,
        downloadUrl: "",
        sourceUrl: ""
      }
    ];

    const entries = buildAdminPackItemEntries(
      mods,
      rps,
      {
        sortMode: "default",
        customOrderMods: [],
        customOrderRps: [],
        mergeAdjacentLocked: true,
        items: {}
      },
      owner,
      []
    );

    expect(entries.filter((e) => e.kind === "mod").map((e) => e.name)).toEqual([
      "Aphrodite's Nemo's Transit Expansion",
      "Fabric API",
      "MTR London Underground Addon",
      "Sodium"
    ]);
    expect(entries.filter((e) => e.kind === "resourcepack").map((e) => e.name)).toEqual([
      "Alpha Sounds",
      "beta signs"
    ]);
  });

  it("2b. differentiates Discord audit summaries for page visibility, pack settings, and combined updates without leaking user data", () => {
    expect(buildSafeVisibilityDiscordSummary({ changedSections: ["mods"] })).toEqual({
      zh: "更新了頁面可見度設定",
      en: "Updated page & section visibility settings"
    });
    expect(buildSafeVisibilityDiscordSummary({ packChanged: true, changedItemCount: 3 })).toEqual({
      zh: "更新了模組與資源包設定（3 項）",
      en: "Updated mod & resource pack settings (3 item(s))"
    });
    expect(buildSafeVisibilityDiscordSummary({ packChanged: true, sortMode: "category" })).toEqual({
      zh: "更新了模組與資源包設定",
      en: "Updated mod & resource pack settings"
    });
    expect(
      buildSafeVisibilityDiscordSummary({
        changedSections: ["server_connection"],
        packChanged: true,
        changedItemCount: 2
      })
    ).toEqual({
      zh: "更新了頁面可見度與模組與資源包設定（2 項）",
      en: "Updated page visibility and mod/resource pack settings (2 item(s))"
    });
    expect(
      buildSafeVisibilityDiscordSummary({
        suggestionBoardChanged: true,
        packChanged: true,
        changedItemCount: 0
      })
    ).toEqual({
      zh: "更新了頁面可見度與模組與資源包設定",
      en: "Updated page visibility and mod/resource pack settings"
    });
  });

  it("3. unifies .server-ver-badge and replaces hardcoded 27 with dynamic LAUNCHER_GUIDES.length", () => {
    const badgeMatch = publicHomeSource.match(/<span className="server-ver-badge">([\s\S]*?)<\/span>/);
    expect(badgeMatch?.[1] || "").toContain("MC ${config.mcVersion} · Fabric ≥ ${config.fabricLoaderMin}");
    expect(badgeMatch?.[1] || "").not.toContain("serverStatus?.primary?.online");

    expect(launcherGuideSource).toContain("搜尋 ${LAUNCHER_GUIDES.length} 款啟動器...");
    expect(launcherGuideSource).toContain("Search ${LAUNCHER_GUIDES.length} launchers...");
    expect(launcherGuideSource).not.toContain("搜尋 27 款啟動器");
    expect(adminLauncherStatusCardSource).toContain("啟動器實測狀態管理（${LAUNCHER_GUIDES.length} 款）");
    expect(adminLauncherStatusCardSource).toContain(
      "Launcher Verification Status (${LAUNCHER_GUIDES.length} Launchers)"
    );
    expect(adminLauncherStatusCardSource).not.toContain("27 款");
  });

  it("4. defines previously missing CSS rules without adding scale(0.97) or user-select: none", () => {
    const css = readPortalCss();
    const requiredSelectors = [
      /\.muted-xs\s*\{/,
      /\.btn-danger-text\s*\{/,
      /\.pack-filter-row\s*\{/,
      /\.pack-filter-label\s*\{/,
      /\.pack-filter-chips\s*\{/,
      /\.pack-filter-actions\s*\{/,
      /\.alert-info\s*\{/,
      /\.modal-actions\s*\{/,
      /\.pending-compact-head\s*\{/,
      /\.pending-compact-copy\s*\{/,
      /\.pending-compact-desc\s*\{/,
      /\.chip-link-featured\s*\{/,
      /\.scheme-a-all-btn\s*\{/,
      /\.scheme-a-pager\s*\{/,
      /\.scheme-a-fade-in\s*\{/,
      /\.launcher-status-select\s*\{/
    ];
    for (const re of requiredSelectors) {
      expect(css).toMatch(re);
    }
    expect(css).not.toContain("scale(0.97)");
  });

  it("5. uses Cache-First for /assets/ in sw.js while keeping Network-First for pages and public APIs", () => {
    expect(isImmutableStaticAssetPath("/assets/index-abc123.js")).toBe(true);
    expect(isImmutableStaticAssetPath("/assets/style-def456.css")).toBe(true);
    expect(isImmutableStaticAssetPath("/api/pack")).toBe(false);
    expect(isImmutableStaticAssetPath("/")).toBe(false);

    expect(swJsSource).toContain("function isImmutableAssetPath(pathname)");
    expect(swJsSource).toContain('pathname.startsWith("/assets/")');
    // Verify Cache-First branch checks cache.match before fetch for /assets/
    const cacheFirstBlock = swJsSource.slice(
      swJsSource.indexOf("if (isImmutableAssetPath(pathname))"),
      swJsSource.indexOf("// Network-First")
    );
    expect(cacheFirstBlock.indexOf("cache.match(request)")).toBeGreaterThan(-1);
    expect(cacheFirstBlock.indexOf("fetch(request)")).toBeGreaterThan(
      cacheFirstBlock.indexOf("cache.match(request)")
    );
  });

  it("6. restricts footer GitHub link and its single separator to effective owner role only", () => {
    const footerStart = appSource.indexOf('<footer className="site-footer">');
    const footerEnd = appSource.indexOf("</footer>", footerStart);
    const footerSlice = appSource.slice(footerStart, footerEnd);

    expect(footerSlice).toContain('{effectiveUser?.role === "owner" && (');
    expect(footerSlice).toContain("href={config.repoUrl}");
    // Exactly one .footer-sep inside the owner-only block, and one before Share button
    const ownerBlockMatch = footerSlice.match(/\{effectiveUser\?\.role === "owner" && \(([\s\S]*?)\)\}/);
    expect(ownerBlockMatch).not.toBeNull();
    const ownerBlock = ownerBlockMatch?.[1] || "";
    expect((ownerBlock.match(/className="footer-sep"/g) || []).length).toBe(1);
    expect(ownerBlock).toContain("<span>GitHub</span>");
  });

  it("7. shows short commit SHA on footer version button only for effective owner with valid BUILD_COMMIT_SHA", () => {
    const footerStart = appSource.indexOf('<footer className="site-footer">');
    const footerEnd = appSource.indexOf("</footer>", footerStart);
    const footerSlice = appSource.slice(footerStart, footerEnd);

    const versionBtnStart = footerSlice.indexOf('className="footer-version-btn"');
    const versionBtnEnd = footerSlice.indexOf("</button>", versionBtnStart);
    const versionBtnSlice = footerSlice.slice(versionBtnStart, versionBtnEnd);

    expect(versionBtnSlice).toContain('effectiveUser?.role === "owner"');
    expect(versionBtnSlice).toContain("BUILD_COMMIT_SHA");
    expect(versionBtnSlice).toContain('BUILD_COMMIT_SHA !== "dev"');
    expect(versionBtnSlice).toContain("`${CURRENT_PORTAL_VERSION} · ${BUILD_COMMIT_SHA.slice(0, 7)}`");
    expect(versionBtnSlice).toContain(": CURRENT_PORTAL_VERSION");
    expect(footerSlice).not.toContain("footer-commit-sha");
  });
});
