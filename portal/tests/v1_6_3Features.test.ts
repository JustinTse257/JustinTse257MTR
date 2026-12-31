import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import appSource from "../src/client/App.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsViewSource from "../src/client/components/SuggestionsView.tsx?raw";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import type { PackModItem, PublicUser, SuggestionBoardSettings } from "../src/shared/types";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";
import {
  buildOrderedDisplayEntries,
  createDefaultPackDisplaySettings,
  createDefaultPackItemRule,
  createDefaultVisibilityRules,
  evaluateAllVisibility,
  resolveActiveItemHighlight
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
    SESSION_SECRET: "session-secret-key-for-v163-tests-123456",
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
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.6.3.1" },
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

describe("v1.6.3 showAuthButtons Default & Guest Preview Protection", () => {
  it("defaults showAuthButtons=true only on server_connection and forwards admin updates", async () => {
    const defaults = createDefaultVisibilityRules();
    expect(defaults.server_connection.showAuthButtons).toBe(true);
    expect(defaults.mods.showAuthButtons).toBe(false);
    expect(defaults.resourcepacks.showAuthButtons).toBe(false);
    expect(defaults.install_sync.showAuthButtons).toBe(false);
    expect(defaults.install_sync_macos.showAuthButtons).toBe(false);
    expect(defaults.install_sync_windows.showAuthButtons).toBe(false);
    expect(defaults.suggestions.showAuthButtons).toBe(false);
    expect(defaults.site_maintenance.showAuthButtons).toBe(false);

    const evaluated = evaluateAllVisibility(defaults, null);
    expect(evaluated.server_connection.visible).toBe(false);
    if (!evaluated.server_connection.visible && evaluated.server_connection.displayMode === "notice") {
      expect(evaluated.server_connection.showAuthButtons).toBe(true);
    }

    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    const putRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          showAuthButtons: true,
          allowedRoles: ["admin", "approved"]
        })
      }),
      env
    );
    expect(putRes.status).toBe(200);

    const guestCfg = (await (
      await handleApiRequest(new Request("https://portal.example/api/config"), env)
    ).json()) as { visibility: ReturnType<typeof evaluateAllVisibility> };
    expect(guestCfg.visibility.mods.visible).toBe(false);
    if (!guestCfg.visibility.mods.visible && guestCfg.visibility.mods.displayMode === "notice") {
      expect(guestCfg.visibility.mods.showAuthButtons).toBe(true);
    }
  });

  it("disables all auth buttons in Guest preview across PublicHome, App maintenance, and SuggestionsView", () => {
    expect(publicHomeSource).toContain("renderLockAuthActions");
    expect(publicHomeSource).toContain("disabled={isOffline || isPreviewing}");
    expect(appSource).toContain("!effectiveUser && maintVis.showAuthButtons");
    expect(suggestionsViewSource).toContain("!user && visibility.showAuthButtons");
    expect(suggestionsViewSource).toContain("disabled={isOffline || isPreviewing}");
  });
});

describe("v1.6.3 Custom Suggestions Board Rules (Submit Roles, Prompt & Anonymization)", () => {
  it("supports configuring allowSubmitRoles (including pending), custom blocked copy, and anonymizeRoles with View As support", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const pendingUser = await registerUser(env, "PendingAlice", "10.6.3.2");
    const approvedUser = await registerUser(env, "ApprovedBob", "10.6.3.3");
    await approveUser(env, ownerCookie, approvedUser.userId);

    // Seed a suggestion directly via GitHub Issues mock so GET /api/suggestions returns an item with submitterName
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/issues")) {
        return new Response(
          JSON.stringify([
            {
              number: 42,
              title: "[SUGGESTION] MTR Test Addon",
              body:
                "<!-- portal-meta:" +
                JSON.stringify({
                  type: "mod",
                  targetName: "MTR Test Addon",
                  targetUrl: "https://modrinth.com/mod/test",
                  submitterId: approvedUser.userId,
                  submitterName: "ApprovedBob",
                  notes: "Great addon"
                }) +
                " -->",
              state: "open",
              created_at: "2026-12-26T00:00:00.000Z",
              updated_at: "2026-12-26T00:00:00.000Z"
            }
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    // Default: anonymizeRoles = ["guest", "pending"], allowSubmitRoles = ["approved"]
    const defGuestSug = (await (
      await handleApiRequest(new Request("https://portal.example/api/suggestions"), env)
    ).json()) as { items: Array<{ submitterName: string; isAnonymous: boolean }> };
    expect(defGuestSug.items[0].isAnonymous).toBe(true);
    expect(defGuestSug.items[0].submitterName).toBe("已驗證會員");

    const defApprovedSug = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/suggestions", { headers: { Cookie: approvedUser.cookie } }),
        env
      )
    ).json()) as { items: Array<{ submitterName: string; isAnonymous: boolean }> };
    expect(defApprovedSug.items[0].isAnonymous).toBe(false);
    expect(defApprovedSug.items[0].submitterName).toBe("ApprovedBob");

    // Pending user blocked by default
    const blockedPost = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: pendingUser.cookie },
        body: JSON.stringify({ type: "mod", targetName: "Pending Try", targetUrl: "https://modrinth.com/mod/x" })
      }),
      env
    );
    expect(blockedPost.status).toBe(403);

    // Update settings: anonymize approved too, open submit to pending, customize blocked message
    const updRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/suggestion-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          allowSubmitRoles: ["approved", "pending"],
          anonymizeRoles: ["guest", "pending", "approved"],
          blockedMessageZh: "自訂封鎖提示",
          blockedMessageEn: "Custom blocked message",
          blockedShowAuthButtons: false
        } satisfies SuggestionBoardSettings)
      }),
      env
    );
    expect(updRes.status).toBe(200);

    // Now approved sees anonymous too!
    const anonApproved = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/suggestions", { headers: { Cookie: approvedUser.cookie } }),
        env
      )
    ).json()) as { items: Array<{ submitterName: string; isAnonymous: boolean }> };
    expect(anonApproved.items[0].isAnonymous).toBe(true);
    expect(anonApproved.items[0].submitterName).toBe("已驗證會員");

    // Owner View As approved also sees anonymous!
    const previewApproved = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/suggestions", {
          headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "approved" }
        }),
        env
      )
    ).json()) as { items: Array<{ submitterName: string; isAnonymous: boolean }> };
    expect(previewApproved.items[0].isAnonymous).toBe(true);

    // Owner real view still sees real identity
    const ownerSug = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/suggestions", { headers: { Cookie: ownerCookie } }),
        env
      )
    ).json()) as { items: Array<{ submitterName: string; isAnonymous: boolean }> };
    expect(ownerSug.items[0].isAnonymous).toBe(false);
    expect(ownerSug.items[0].submitterName).toBe("ApprovedBob");

    // Pending user now passes submit role check (reaches validation, not 403)
    const pendingPost = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: pendingUser.cookie },
        body: JSON.stringify({ type: "mod", targetName: "" })
      }),
      env
    );
    expect(pendingPost.status).toBe(400);
  });
});

describe("v1.6.3 Batch Pack Display Save, Pinned Notices & Item Highlights", () => {
  it("saves top settings (including pinned notices) and multiple modified items in one batch call", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/contents/mods")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("/contents/")) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const batchRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/batch", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          settings: {
            sortMode: "category",
            mergeAdjacentLocked: true,
            pinnedNoticeMods: {
              enabled: true,
              tone: "featured",
              messageZh: "已更新 MTR 擴展，重開遊戲即自動同步",
              messageEn: "Updated MTR addons — restart to sync."
            },
            pinnedNoticeRps: {
              enabled: false,
              tone: "info",
              messageZh: "",
              messageEn: ""
            }
          },
          items: [
            {
              path: "mods/alpha.pw.toml",
              enabled: false,
              highlight: {
                enabled: true,
                tone: "featured",
                labelZh: "✨ 新模組",
                labelEn: "✨ New",
                expireDays: 7
              }
            },
            {
              path: "mods/secret.pw.toml",
              enabled: true,
              displayMode: "notice",
              allowedRoles: ["admin"],
              highlight: {
                enabled: true,
                tone: "danger",
                labelZh: "機密標籤",
                labelEn: "Secret label",
                expireDays: 0
              }
            }
          ]
        })
      }),
      env
    );
    expect(batchRes.status).toBe(200);
    const body = (await batchRes.json()) as {
      ok: boolean;
      updatedItemCount: number;
      settings: { sortMode: string; pinnedNoticeMods?: { enabled: boolean; tone: string } };
    };
    expect(body.ok).toBe(true);
    expect(body.updatedItemCount).toBe(2);
    expect(body.settings.sortMode).toBe("category");
    expect(body.settings.pinnedNoticeMods?.enabled).toBe(true);
    expect(body.settings.pinnedNoticeMods?.tone).toBe("featured");
  });

  it("hides expired highlights and strictly prevents leaking highlight strips on locked or hidden items", () => {
    const expired = resolveActiveItemHighlight(
      {
        enabled: true,
        tone: "info",
        labelZh: "過期標籤",
        labelEn: "Expired",
        expireDays: 3,
        expiresAt: new Date(Date.now() - 60_000).toISOString()
      },
      Date.now()
    );
    expect(expired).toBeUndefined();

    const active = resolveActiveItemHighlight(
      {
        enabled: true,
        tone: "warning",
        labelZh: "⭐ 推薦",
        labelEn: "⭐ Recommended",
        expireDays: 7,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString()
      },
      Date.now()
    );
    expect(active?.labelZh).toBe("⭐ 推薦");

    const openMod: PackModItem = {
      name: "Open Mod",
      slug: "open-mod",
      filename: "open.jar",
      path: "mods/open.pw.toml",
      side: "client",
      downloadUrl: "https://example.com/open.jar",
      sourceUrl: "https://example.com/open",
      versionLabel: "1.0.0",
      mtr3Locked: false,
      optional: false
    };
    const lockedMod: PackModItem = {
      name: "Locked Mod",
      slug: "locked-mod",
      filename: "locked.jar",
      path: "mods/locked.pw.toml",
      side: "client",
      downloadUrl: "https://example.com/locked.jar",
      sourceUrl: "https://example.com/locked",
      versionLabel: "1.0.0",
      mtr3Locked: false,
      optional: false
    };

    const settings = createDefaultPackDisplaySettings();
    settings.mergeAdjacentLocked = false;
    const openRule = createDefaultPackItemRule();
    openRule.highlight = {
      enabled: true,
      tone: "featured",
      labelZh: "✨ 新模組",
      labelEn: "✨ New",
      expireDays: 0
    };
    const lockedRule = createDefaultPackItemRule();
    lockedRule.enabled = true;
    lockedRule.displayMode = "notice";
    lockedRule.allowedRoles = ["admin"];
    lockedRule.highlight = {
      enabled: true,
      tone: "danger",
      labelZh: "秘密內容",
      labelEn: "Secret",
      expireDays: 0
    };
    settings.items = {
      [openMod.path]: openRule,
      [lockedMod.path]: lockedRule
    };

    const guestResult = buildOrderedDisplayEntries({
      items: [openMod, lockedMod],
      kind: "mod",
      settings,
      user: null
    });
    expect(guestResult.visibleItems).toHaveLength(1);
    expect(guestResult.visibleItems[0].highlight?.labelZh).toBe("✨ 新模組");
    expect(JSON.stringify(guestResult.displayEntries)).not.toContain("秘密內容");
    expect(JSON.stringify(guestResult.displayEntries)).not.toContain("Secret");

    const owner = makeFakeUser("admin", "owner", "approved");
    const ownerResult = buildOrderedDisplayEntries({
      items: [openMod, lockedMod],
      kind: "mod",
      settings,
      user: owner
    });
    expect(ownerResult.visibleItems).toHaveLength(2);
    expect(ownerResult.visibleItems.find((m) => m.path === lockedMod.path)?.highlight?.labelZh).toBe("秘密內容");
  });
});

describe("v1.6.3 UI Integration & Compliance", () => {
  it("verifies template insert button, live preview, batch save label, pinned notice & highlight UI, changelog v1.6.3+, and zero-CDN compliance", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(PORTAL_CHANGELOG.some((r) => r.version === "v1.6.3")).toBe(true);
    expect(PORTAL_CHANGELOG[0].itemsZh.length).toBeGreaterThanOrEqual(4);
    expect(PORTAL_CHANGELOG[0].itemsEn.length).toBeGreaterThanOrEqual(4);

    expect(panelSource).toContain("對未登入訪客顯示登入／註冊按鈕");
    expect(panelSource).toContain("一次儲存全部設定與已修改項目");
    expect(panelSource).toContain('"插入數量"');
    expect(panelSource).toContain('"Insert Count"');
    expect(panelSource).toContain('replaceAll("{count}", "3")');
    expect(panelSource).toContain("同步最新發佈摘要");
    expect(panelSource).toContain("建議板互動規則");
    expect(panelSource).toContain("隱藏提交人名稱（匿名顯示）");

    expect(publicHomeSource).toContain("pinned-notice-banner");
    expect(publicHomeSource).toContain("item-highlight-strip");
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
  });
});
