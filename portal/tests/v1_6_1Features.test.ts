import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import overlaySource from "../src/client/components/VisibilityNoticeOverlay.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";

const adminDashboardSource = readAdminDashboardSource();
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import {
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
  DEFAULT_VISIBILITY_MESSAGES
} from "../src/shared/visibilityDefaults";
import type {
  PackModItem,
  PortalConfig,
  PublicUser
} from "../src/shared/types";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";
import {
  buildOrderedDisplayEntries,
  createDefaultPackDisplaySettings,
  createDefaultPackItemRule,
  createDefaultVisibilityRules,
  evaluateAllVisibility,
  evaluatePackItemVisibility
} from "../src/worker/visibility";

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
  async list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }> {
    const prefix = options?.prefix || "";
    const keys: Array<{ name: string }> = [];
    for (const k of this.store.keys()) {
      if (k.startsWith(prefix)) keys.push({ name: k });
    }
    return { keys };
  }
}

function makeEnv(kv: MemoryKV, extra?: Partial<Env>): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    RELEASE_TAG: "resourcepacks",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "owner-secret-password",
    SESSION_SECRET: "session-secret-key-for-v161-tests-123456",
    INVITE_CODE: "MTR322",
    ...extra
  };
}

function extractCookie(res: Response): string {
  return (res.headers.get("Set-Cookie") || "").split(";")[0];
}

async function loginOwner(env: Env): Promise<string> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.6.1.1" },
      body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
    }),
    env
  );
  expect(res.status).toBe(200);
  return extractCookie(res);
}

async function registerUser(
  env: Env,
  name: string,
  ip: string
): Promise<{ cookie: string; userId: string }> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
      body: JSON.stringify({ displayName: name, password: "password123", inviteCode: "MTR322" })
    }),
    env
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string } };
  return { cookie: extractCookie(res), userId: body.user.id };
}

async function approveUser(env: Env, ownerCookie: string, userId: string): Promise<void> {
  const res = await handleApiRequest(
    new Request(`https://portal.example/api/admin/users/${userId}/approve`, {
      method: "POST",
      headers: { Cookie: ownerCookie }
    }),
    env
  );
  expect(res.status).toBe(200);
}

function makeFakeUser(id: string, role: PublicUser["role"], status: PublicUser["status"]): PublicUser {
  return {
    id,
    displayName: id,
    initials: id.slice(0, 2).toUpperCase(),
    role,
    status,
    avatarColor: "#0b3c5d",
    createdAt: "2026-12-26T00:00:00.000Z"
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("v1.6.1 Per-OS Install Terminal Masking & Dual-OS Merge Toggle", () => {
  it("masks macOS and Windows install commands independently while preserving the other OS and cascading parent install_sync", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    // Mask macOS only (notice mode, allow admin only)
    const patchMac = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/install_sync_macos", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          allowedRoles: ["admin"],
          messageZh: "macOS 指令維護中",
          messageEn: "macOS command under maintenance"
        })
      }),
      env
    );
    expect(patchMac.status).toBe(200);

    // Guest should lose macInstallCmd only; winInstallCmd remains intact
    const guestCfgRes = await handleApiRequest(
      new Request("https://portal.example/api/config"),
      env
    );
    expect(guestCfgRes.status).toBe(200);
    const guestCfg = (await guestCfgRes.json()) as PortalConfig;
    expect(guestCfg.macInstallCmd).toBe("");
    expect(guestCfg.winInstallCmd.length).toBeGreaterThan(0);
    expect(guestCfg.visibility?.install_sync.visible).toBe(true);
    expect(guestCfg.visibility?.install_sync_macos.visible).toBe(false);
    expect(guestCfg.visibility?.install_sync_windows.visible).toBe(true);
    if (
      guestCfg.visibility &&
      !guestCfg.visibility.install_sync_macos.visible &&
      guestCfg.visibility.install_sync_macos.displayMode === "notice"
    ) {
      expect(guestCfg.visibility.install_sync_macos.displayMode).toBe("notice");
      expect(guestCfg.visibility.install_sync_macos.messageZh).toBe("macOS 指令維護中");
    }

    // Owner View As guest also sees macOS masked & Windows visible
    const previewRes = await handleApiRequest(
      new Request("https://portal.example/api/config", {
        headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "guest" }
      }),
      env
    );
    const previewCfg = (await previewRes.json()) as PortalConfig;
    expect(previewCfg.macInstallCmd).toBe("");
    expect(previewCfg.winInstallCmd.length).toBeGreaterThan(0);

    // Owner without preview sees both
    const ownerCfgRes = await handleApiRequest(
      new Request("https://portal.example/api/config", { headers: { Cookie: ownerCookie } }),
      env
    );
    const ownerCfg = (await ownerCfgRes.json()) as PortalConfig;
    expect(ownerCfg.macInstallCmd.length).toBeGreaterThan(0);
    expect(ownerCfg.winInstallCmd.length).toBeGreaterThan(0);

    // Enabling parent install_sync cascades to both macOS and Windows
    const patchParent = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/install_sync", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "hidden",
          allowedRoles: ["admin"]
        })
      }),
      env
    );
    expect(patchParent.status).toBe(200);

    const guestCascadeRes = await handleApiRequest(
      new Request("https://portal.example/api/config"),
      env
    );
    const guestCascade = (await guestCascadeRes.json()) as PortalConfig;
    expect(guestCascade.macInstallCmd).toBe("");
    expect(guestCascade.winInstallCmd).toBe("");
    expect(guestCascade.visibility?.install_sync_macos.visible).toBe(false);
    expect(guestCascade.visibility?.install_sync_windows.visible).toBe(false);
  });

  it("persists mergeInstallTerminalLocks and custom bilingual copy with defaults fallback", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    // Check defaults via /api/config
    const defRes = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    const defCfg = (await defRes.json()) as PortalConfig;
    expect(defCfg.installTerminalMerge).toEqual({
      enabled: false,
      messageZh: DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
      messageEn: DEFAULT_MERGED_INSTALL_TERMINAL_EN,
      hideMessage: false,
      showAuthButtons: false
    });

    // Enable merge + custom copy
    const updRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          mergeInstallTerminalLocks: true,
          mergedInstallTerminalMessageZh: "雙系統指令更新中",
          mergedInstallTerminalMessageEn: "Both terminal commands updating"
        })
      }),
      env
    );
    expect(updRes.status).toBe(200);

    const cfgRes = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    const cfg = (await cfgRes.json()) as PortalConfig;
    expect(cfg.installTerminalMerge).toEqual({
      enabled: true,
      messageZh: "雙系統指令更新中",
      messageEn: "Both terminal commands updating",
      hideMessage: false,
      showAuthButtons: false
    });

    // Blank strings fall back to defaults
    const resetRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          mergedInstallTerminalMessageZh: "   ",
          mergedInstallTerminalMessageEn: ""
        })
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const afterReset = (await (
      await handleApiRequest(new Request("https://portal.example/api/config"), env)
    ).json()) as PortalConfig;
    expect(afterReset.installTerminalMerge?.messageZh).toBe(DEFAULT_MERGED_INSTALL_TERMINAL_ZH);
    expect(afterReset.installTerminalMerge?.messageEn).toBe(DEFAULT_MERGED_INSTALL_TERMINAL_EN);
  });
});

describe("v1.6.1 Blank Hide-Message Mode (hideMessage)", () => {
  it("emits empty messages only when hideMessage is true; blank input with hideMessage=false inherits default copy", () => {
    const rules = createDefaultVisibilityRules();
    const guest = null;
    const approved = makeFakeUser("u-app", "member", "approved");

    // Case 1: hideMessage = false, empty messageZh/messageEn -> inherits default
    rules.install_sync_windows = {
      ...rules.install_sync_windows,
      enabled: true,
      displayMode: "notice",
      hideMessage: false,
      messageZh: "",
      messageEn: "",
      allowedRoles: ["admin"]
    };
    const inherited = evaluateAllVisibility(rules, guest);
    expect(inherited.install_sync_windows.visible).toBe(false);
    if (!inherited.install_sync_windows.visible && inherited.install_sync_windows.displayMode === "notice") {
      expect(Boolean(inherited.install_sync_windows.hideMessage)).toBe(false);
      expect(inherited.install_sync_windows.messageZh).toBe(DEFAULT_VISIBILITY_MESSAGES.install_sync_windows.zh);
      expect(inherited.install_sync_windows.messageEn).toBe(DEFAULT_VISIBILITY_MESSAGES.install_sync_windows.en);
    }

    // Case 2: hideMessage = true -> returns empty messages even if default/custom copy exists
    rules.install_sync_windows = {
      ...rules.install_sync_windows,
      hideMessage: true,
      messageZh: "這段不應顯示",
      messageEn: "Should not be exposed"
    };
    const blank = evaluateAllVisibility(rules, approved);
    expect(blank.install_sync_windows.visible).toBe(false);
    if (!blank.install_sync_windows.visible && blank.install_sync_windows.displayMode === "notice") {
      expect(blank.install_sync_windows.hideMessage).toBe(true);
      expect(blank.install_sync_windows.messageZh).toBe("");
      expect(blank.install_sync_windows.messageEn).toBe("");
    }
  });

  it("applies hideMessage to per-item visibility rules and ordered display entries", () => {
    const mod: PackModItem = {
      name: "Secret Mod",
      slug: "secret-mod",
      filename: "secret-mod.jar",
      path: "mods/secret-mod.pw.toml",
      side: "client",
      downloadUrl: "https://example.com/secret-mod.jar",
      sourceUrl: "https://example.com/secret-mod",
      versionLabel: "1.0.0",
      mtr3Locked: false,
      optional: false
    };
    const rule = createDefaultPackItemRule();
    rule.enabled = true;
    rule.displayMode = "notice";
    rule.hideMessage = true;
    rule.messageZh = "不外洩";
    rule.messageEn = "Hidden";
    rule.allowedRoles = ["admin"];

    const vis = evaluatePackItemVisibility(rule, null);
    expect(vis.visible).toBe(false);
    if (!vis.visible && vis.displayMode === "notice") {
      expect(vis.hideMessage).toBe(true);
      expect(vis.messageZh).toBe("");
      expect(vis.messageEn).toBe("");
    }

    const settings = createDefaultPackDisplaySettings();
    settings.mergeAdjacentLocked = false;
    settings.items = { [mod.path]: rule };
    const { displayEntries: entries } = buildOrderedDisplayEntries({
      items: [mod],
      kind: "mod",
      settings,
      user: null
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("locked");
    if (entries[0].kind === "locked") {
      expect(entries[0].hideMessage).toBe(true);
      expect(entries[0].messageZh).toBe("");
      expect(entries[0].messageEn).toBe("");
    }
  });

  it("persists hideMessage via admin API and hides copy from delegated admins when admin role is excluded", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const adminUser = await registerUser(env, "ModAdmin", "10.6.1.2");
    await approveUser(env, ownerCookie, adminUser.userId);
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${adminUser.userId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );

    const putRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/install_sync_macos", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          hideMessage: true,
          allowedRoles: [],
          messageZh: "內部機密文字",
          messageEn: "Internal secret copy"
        })
      }),
      env
    );
    expect(putRes.status).toBe(200);

    const adminListRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility", {
        headers: { Cookie: adminUser.cookie }
      }),
      env
    );
    const adminList = (await adminListRes.json()) as {
      sections: Array<{
        section: string;
        readOnly?: boolean;
        hideMessage?: boolean;
        messageZh: string;
        messageEn: string;
      }>;
    };
    const macItem = adminList.sections.find((s) => s.section === "install_sync_macos");
    expect(macItem?.readOnly).toBe(true);
    expect(macItem?.hideMessage).toBe(true);
    expect(macItem?.messageZh).toBe("");
    expect(macItem?.messageEn).toBe("");
  });
});

describe("v1.6.1 Auto Sync categoryId after batch-sync", () => {
  it("writes valid categoryId from batch operations into PORTAL_KV itemCategories and ignores unknown category IDs", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/actions/workflows/") && url.includes("/dispatches")) {
        return new Response(null, { status: 204 });
      }
      if (url.includes("/contents/mods/")) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      if (url.includes("/repos/JustinTse257/JustinTse257MTR/contents/mods")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("/repos/JustinTse257/JustinTse257MTR")) {
        return new Response(JSON.stringify({ default_branch: "main" }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const syncRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "url_add_mod",
              url: "https://github.com/JustinTse257/JustinTse257MTR/releases/download/resourcepacks/mtr-helper.jar",
              name: "MTR Helper",
              side: "both",
              categoryId: "mtr-core"
            },
            {
              op: "url_add_rp_auto",
              url: "https://github.com/JustinTse257/JustinTse257MTR/releases/download/resourcepacks/hk-signs.zip",
              name: "HK Signs Pack",
              categoryId: "mtr-decor"
            },
            {
              op: "url_add_mod",
              url: "https://github.com/JustinTse257/JustinTse257MTR/releases/download/resourcepacks/bad-cat.jar",
              name: "Bad Cat Mod",
              side: "client",
              categoryId: "nonexistent_cat_id"
            }
          ]
        })
      }),
      env
    );
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as { categoriesSynced: number };
    expect(syncBody.categoriesSynced).toBe(2);

    const rawPd = await kv.get("portal:pack_display:v1");
    expect(rawPd).toBeTruthy();
    const pd = JSON.parse(rawPd!) as { itemCategories: Record<string, string> };
    expect(pd.itemCategories["mods/mtr-helper.pw.toml"]).toBe("mtr-core");
    expect(pd.itemCategories["config/paxi/resourcepacks/hk-signs-pack.pw.toml"]).toBe("mtr-decor");
    expect(pd.itemCategories["mods/bad-cat-mod.pw.toml"]).toBeUndefined();
  });
});

describe("v1.6.1 UI Integration & Compliance", () => {
  it("verifies per-OS terminal masking UI, hideMessage controls, categoryId propagation, changelog v1.6.1, and zero-CDN compliance", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    const v161 = PORTAL_CHANGELOG.find((r) => r.version === "v1.6.1");
    expect(v161).toBeDefined();
    expect(v161!.itemsZh.length).toBeGreaterThanOrEqual(3);
    expect(v161!.itemsEn.length).toBeGreaterThanOrEqual(3);

    expect(panelSource).toContain("install_sync_macos");
    expect(panelSource).toContain("install_sync_windows");
    expect(panelSource).toContain("mergeInstallTerminalLocks");
    expect(panelSource).toContain("hideMessage");
    expect(panelSource).toContain("隱藏提示文字，僅顯示鎖頭與模糊遮罩");

    expect(publicHomeSource).toContain("install_sync_macos");
    expect(publicHomeSource).toContain("install_sync_windows");
    expect(publicHomeSource).toContain("installTerminalMerge");
    expect(publicHomeSource).toContain("hideMessage");

    expect(overlaySource).toContain("vis-glass-card-blank");
    expect(overlaySource).toContain("hideMessage");

    expect(adminDashboardSource).toContain("categoryId: row.categoryId");

    // Zero external blocking CDN / Google Fonts / Turnstile
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
  });
});
