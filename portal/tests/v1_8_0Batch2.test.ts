import { describe, expect, it } from "vitest";
import appSource from "../src/client/App.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const adminVisibilitySource = readAdminVisibilitySource();
import launcherGuideSource from "../src/client/components/LauncherGuideModal.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsViewSource from "../src/client/components/SuggestionsView.tsx?raw";
import { getDict } from "../src/client/i18n";
import { filterLaunchers, LAUNCHER_GUIDES } from "../src/shared/launchers";
import { detectMtr3Locked, formatUnsupOptionDescription, stripUnsupPrefix } from "../src/shared/mtr3";
import { DEFAULT_BUILTIN_RP_FAQ } from "../src/shared/visibilityDefaults";
import { handleApiRequest } from "../src/worker/index";
import { buildOrderedDisplayEntries } from "../src/worker/visibility";
import type { Env } from "../src/worker/types";
import type { PackModItem } from "../src/shared/types";

import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";
import { readPortalCss } from "./helpers/readPortalCss";

const adminDashboardSource = readAdminDashboardSource();
const stylesSource = readPortalCss();

class MemoryKV {
  store = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

function makeEnv(kv: MemoryKV): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    RELEASE_TAG: "resourcepacks",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "owner-secret-password",
    SESSION_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    INVITE_CODE: "MTR322"
  };
}

async function loginAsOwner(env: Env): Promise<string> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.1" },
      body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
    }),
    env
  );
  expect(res.status).toBe(200);
  return (res.headers.get("Set-Cookie") || "").split(";")[0];
}

describe("v1.8.0 Batch 2 — Launchers, MTR 3.2.2, 4-Tier Sort & unsup Prefix", () => {
  it("lists exactly 27 launchers with 9 Auto (incl. MultiMC & ElyPrismLauncher), 7 Popular (fixed PCL2 URL), and 11 Expandable (incl. PollyMC, excl. Shiginima)", () => {
    expect(LAUNCHER_GUIDES).toHaveLength(27);
    const auto = LAUNCHER_GUIDES.filter((l) => l.category === "auto");
    const popular = LAUNCHER_GUIDES.filter((l) => l.category === "multi-instance" && l.popular);
    const expandable = LAUNCHER_GUIDES.filter((l) => l.category === "multi-instance" && !l.popular);

    expect(auto).toHaveLength(9);
    expect(auto.map((l) => l.id)).toContain("multimc");
    expect(auto.map((l) => l.id)).toContain("elyprism");
    expect(auto.map((l) => l.id)).not.toContain("pollymc");

    expect(popular).toHaveLength(7);
    const pcl2 = popular.find((l) => l.id === "pcl2");
    expect(pcl2?.officialUrl).toBe("https://github.com/Hex-Dragon/PCL2");

    expect(expandable).toHaveLength(11);
    expect(expandable.map((l) => l.id)).toContain("pollymc");
    expect(LAUNCHER_GUIDES.map((l) => l.id)).not.toContain("shiginima");

    // Search spans all 27 launchers including expandable ones, plus account filter
    expect(filterLaunchers("PollyMC", "all").some((l) => l.id === "pollymc")).toBe(true);
    expect(filterLaunchers("shiginima", "all")).toEqual([]);
    expect(filterLaunchers("", "microsoft").every((l) => l.accountType === "microsoft")).toBe(true);
    expect(filterLaunchers("", "offline").every((l) => l.accountType === "offline-or-microsoft")).toBe(true);
  });

  it("dynamically detects MTR 3.2.2 locked mods while ignoring MTR 4 markers", () => {
    expect(detectMtr3Locked({ categoryId: "mtr-core", name: "Custom Addon" })).toBe(true);
    expect(detectMtr3Locked({ slug: "minecraft-transit-railway" })).toBe(true);
    expect(detectMtr3Locked({ name: "Joban Client Mod" })).toBe(true);
    expect(detectMtr3Locked({ filename: "addon-MTR3-3.2.2.jar" })).toBe(true);
    expect(detectMtr3Locked({ filename: "addon-MTR4-4.0.0.jar" })).toBe(false);
    expect(detectMtr3Locked({ slug: "sodium", name: "Sodium", filename: "sodium-0.4.10.jar" })).toBe(false);
  });

  it("formats compact bilingual unsup [option].description prefixes idempotently", () => {
    const modDesc = formatUnsupOptionDescription({ kind: "mod", baseDescription: "小地圖 / Minimap" });
    expect(modDesc).toBe("[模組 / Mod] 小地圖 / Minimap");
    expect(formatUnsupOptionDescription("mod", modDesc)).toBe(modDesc);

    const rpAuto = formatUnsupOptionDescription({
      kind: "resourcepack",
      rpMode: "auto",
      baseDescription: "港鐵字體 / MTR Font"
    });
    expect(rpAuto).toBe("[資源包·自動 / RP·Auto] 港鐵字體 / MTR Font");

    const rpManual = formatUnsupOptionDescription({
      kind: "resourcepack",
      rpMode: "optional",
      baseDescription: "夜視材質 / Night Vision"
    });
    expect(rpManual).toContain("[資源包·手動 / RP·Manual]");
    expect(rpManual).toContain("需於遊戲內資源包手動啟用 / Enable manually in-game");
    expect(stripUnsupPrefix(rpManual)).toBe("夜視材質 / Night Vision");
  });

  it("applies 4-tier default sorting: Required (0) -> Optional (1) -> Server (2) -> Locked (3)", () => {
    const mods: PackModItem[] = [
      {
        slug: "server-a",
        path: "mods/server-a.pw.toml",
        name: "ServerHelper",
        filename: "server-helper.jar",
        side: "server",
        versionLabel: "1.0.0",
        downloadUrl: "https://example.com/server-helper.jar",
        sourceUrl: "",
        mtr3Locked: false
      },
      {
        slug: "opt-a",
        path: "mods/opt-a.pw.toml",
        name: "Zoomify",
        filename: "zoomify.jar",
        side: "client",
        optional: true,
        versionLabel: "1.0.0",
        downloadUrl: "https://example.com/zoomify.jar",
        sourceUrl: "",
        mtr3Locked: false
      },
      {
        slug: "req-a",
        path: "mods/req-a.pw.toml",
        name: "Fabric API",
        filename: "fabric-api.jar",
        side: "both",
        versionLabel: "0.87.0",
        downloadUrl: "https://example.com/fabric-api.jar",
        sourceUrl: "",
        mtr3Locked: false
      },
      {
        slug: "locked-a",
        path: "mods/locked-a.pw.toml",
        name: "SecretMod",
        filename: "secret.jar",
        side: "both",
        versionLabel: "1.0.0",
        downloadUrl: "https://example.com/secret.jar",
        sourceUrl: "",
        mtr3Locked: false
      }
    ];

    const result = buildOrderedDisplayEntries({
      kind: "mod",
      items: mods,
      user: null,
      settings: {
        sortMode: "default",
        customOrderMods: [],
        customOrderRps: [],
        mergeAdjacentLocked: false,
        mergedLockedTemplateZh: "{count} 個籌備中項目",
        mergedLockedTemplateEn: "{count} items in preparation",
        categories: [],
        itemCategories: {},
        items: {
          "mods/locked-a.pw.toml": {
            enabled: true,
            displayMode: "notice",
            allowedRoles: ["admin"],
            allowUserIds: [],
            denyUserIds: [],
            messageZh: "鎖定中",
            messageEn: "Locked"
          }
        }
      }
    });

    const orderedKeys = result.displayEntries.map((e) => (e.kind === "item" ? e.item.name : "LOCKED"));
    expect(orderedKeys).toEqual(["Fabric API", "Zoomify", "ServerHelper", "LOCKED"]);
  });
});

describe("v1.8.0 Batch 2 — Site Content API, Attachment Delete & Aternos URL", () => {
  it("exposes updated aternosModsUrl and built-in RP FAQ title without (3 合 1 指南)", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);

    const cfgRes = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    expect(cfgRes.status).toBe(200);
    const cfg = (await cfgRes.json()) as {
      aternosModsUrl: string;
      siteContent?: { faqItems: Array<{ questionZh: string; questionEn: string }> };
    };
    expect(cfg.aternosModsUrl).toBe("https://aternos.org/content/");
    expect(DEFAULT_BUILTIN_RP_FAQ.questionZh).toBe(
      "遊戲「資源包」內見到粉紫色字、紅色底或無法移走代表什麼？"
    );
    expect(DEFAULT_BUILTIN_RP_FAQ.questionEn).toBe(
      "What do pink/purple text, red backgrounds, or locked items in Resource Packs mean?"
    );
    expect(DEFAULT_BUILTIN_RP_FAQ.questionZh).not.toContain("3 合 1");
    expect(cfg.siteContent?.faqItems[0]?.questionZh).toBe(DEFAULT_BUILTIN_RP_FAQ.questionZh);
  });

  it("persists unlimited announcements, map link, and FAQs via PUT /api/admin/site-content and strips unsafe URLs", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const cookie = await loginAsOwner(env);

    const sevenNotices = Array.from({ length: 7 }, (_, i) => ({
      id: `n-${i + 1}`,
      tone: i % 3 === 0 ? "notice" : i % 3 === 1 ? "maintenance" : "important",
      textZh: `公告項目 ${i + 1}`,
      textEn: `Announcement ${i + 1}`,
      url: i === 0 ? "javascript:alert(1)" : "https://justintse257mtr-server-web.jt257.is-a.dev/"
    }));

    const saveRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/site-content", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          announcementsEnabled: true,
          announcements: sevenNotices,
          mapLink: {
            enabled: true,
            url: "https://map.example.com/",
            labelZh: "即時地鐵路網圖",
            labelEn: "Live Rail Map"
          },
          faqEnabled: true,
          faqItems: [DEFAULT_BUILTIN_RP_FAQ]
        })
      }),
      env
    );
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as {
      siteContent: {
        announcements: Array<{ id: string; url?: string }>;
        mapLink: { enabled: boolean; url: string };
      };
    };
    expect(saved.siteContent.announcements).toHaveLength(7);
    expect(saved.siteContent.announcements[0].url).toBeUndefined();
    expect(saved.siteContent.mapLink.url).toBe("https://map.example.com/");
  });

  it("allows deleting uploaded feedback attachments via DELETE /api/suggestions/attachments/:id", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const cookie = await loginAsOwner(env);

    const fd = new FormData();
    fd.append("file", new File(["hello-log"], "crash.txt", { type: "text/plain" }));

    const uploadRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/attachments", {
        method: "POST",
        headers: { Cookie: cookie },
        body: fd
      }),
      env
    );
    expect(uploadRes.status).toBe(201);
    const up = (await uploadRes.json()) as { attachment: { id: string } };
    expect(up.attachment.id).toBeTruthy();

    const delRes = await handleApiRequest(
      new Request(`https://portal.example/api/suggestions/attachments/${encodeURIComponent(up.attachment.id)}`, {
        method: "DELETE",
        headers: { Cookie: cookie }
      }),
      env
    );
    expect(delRes.status).toBe(200);

    const getRes = await handleApiRequest(
      new Request(`https://portal.example/api/suggestions/attachments/${encodeURIComponent(up.attachment.id)}`, {
        headers: { Cookie: cookie }
      }),
      env
    );
    expect(getRes.status).toBe(404);
  });
});

describe("v1.8.0 Batch 2 — Terminology, Layout Invariants & Zero EN CJK Leakage", () => {
  it("unifies terminology in i18n and eliminates legacy phrases", () => {
    const zh = getDict("zh");
    const en = getDict("en");
    expect(zh.sideServer).toBe("伺服器端");
    expect(en.sideServer).toBe("Server");
    expect(zh.safeSitesTitle).toBe("資源網站");
    expect(en.safeSitesTitle).toBe("Resource Sites");
    expect(zh.rpAuto).toBe("自動套用");
    expect(zh.rpOptional).toBe("手動啟用");
    expect(en.rpOptional).toBe("Manual Enable");
    expect(zh.modrinthSearchPlaceholder).not.toContain("端點");
  });

  it("preserves exact desktop topbar 3-column order: brand (left) | main-nav (center) | topbar-right (right)", () => {
    expect(appSource).toContain('className="brand"');
    expect(appSource).toContain("<nav className={`main-nav");
    expect(appSource).toContain('className="topbar-right"');
    expect(stylesSource).toMatch(/\.brand\s*\{[\s\S]*grid-column:\s*1;[\s\S]*justify-self:\s*start;/);
    expect(stylesSource).toMatch(/\.main-nav\s*\{[\s\S]*grid-column:\s*2;[\s\S]*justify-self:\s*center;/);
    expect(stylesSource).toMatch(/\.topbar-right\s*\{[\s\S]*grid-column:\s*3;[\s\S]*justify-self:\s*end;/);
  });

  it("keeps [hidden] display:none !important, soft-tone palette, and fixes all previously reported EN leaks", () => {
    expect(stylesSource).toContain("[hidden]");
    expect(stylesSource).toContain("display: none !important;");
    expect(stylesSource).toContain("#e8f1ff");
    expect(stylesSource).toContain("#e6f7ef");
    expect(stylesSource).toContain("#fdecee");
    expect(stylesSource).toContain(".vis-lock-shell-grid");
    expect(stylesSource).toContain("@container");

    // 4+ EN leak sites resolved
    expect(adminDashboardSource).not.toContain('".jar 模組" : ".zip 資源包"');
    expect(adminDashboardSource).not.toContain('placeholder="https://drive.google.com/file/d/... 或 https://github.com/..."');
    expect(adminDashboardSource).not.toContain('placeholder="伺服器按需開啟，如顯示離線請於 Discord 通知管理員開服"');
    expect(appSource).not.toContain('alt="心繫古怪每一程 · 千變萬化聯合假鐵路"');
    expect(adminVisibilitySource).not.toContain(">\n                    + 插入數量\n");

    // Launcher Guide modal Chinese title removes "(Launcher Guides)"
    expect(launcherGuideSource).not.toContain("(Launcher Guides)");
    // PublicHome OS order starts with Windows -> macOS -> Linux
    expect(publicHomeSource).toContain('key: "windows"');
    expect(publicHomeSource.indexOf('key: "windows"')).toBeLessThan(publicHomeSource.indexOf('key: "macos"'));
    expect(publicHomeSource.indexOf('key: "macos"')).toBeLessThan(publicHomeSource.indexOf('key: "linux"'));
    // SuggestionsView pending card removes "登入並"
    expect(suggestionsViewSource).not.toContain("登入並經管理員批核");
  });
});
