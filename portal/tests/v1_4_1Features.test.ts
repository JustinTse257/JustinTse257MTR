import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import swPublicSource from "../public/sw.js?raw";
import appSource from "../src/client/App.tsx?raw";
import draftsPanelSource from "../src/client/components/AdminDraftsPanel.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import suggestionsSource from "../src/client/components/SuggestionsView.tsx?raw";
import i18nSource from "../src/client/i18n.ts?raw";
import { buildVisibilitySummary } from "../src/client/components/AdminVisibilityPanel";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import type { AdminVisibilityItem, PublicUser, VisibilityRuleRecord } from "../src/shared/types";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";

const adminSource = readAdminDashboardSource();
import { DEFAULT_VISIBILITY_MESSAGES } from "../src/shared/visibilityDefaults";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";
import {
  buildAdminVisibilityView,
  createDefaultVisibilityRule,
  evaluateAllVisibility,
  evaluateSectionVisibility,
  resolveMaskedMessageForRole,
  updateVisibilityRule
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
    SESSION_SECRET: "session-secret-key-for-v141-tests-123456",
    INVITE_CODE: "MTR322",
    ...extra
  };
}

function extractCookie(res: Response): string {
  const sc = res.headers.get("Set-Cookie") || "";
  return sc.split(";")[0];
}

async function loginOwner(env: Env): Promise<string> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.1.0.1" },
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

async function promoteToAdmin(env: Env, ownerCookie: string, userId: string): Promise<void> {
  const res = await handleApiRequest(
    new Request(`https://portal.example/api/admin/users/${userId}/role`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({ role: "admin" })
    }),
    env
  );
  expect(res.status).toBe(200);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("v1.4.1 Per-Role Notice Messages, Zero Cross-Role Leakage & One-Click Reset", () => {
  const ownerUser: PublicUser = {
    id: "admin",
    displayName: "Owner",
    role: "owner",
    status: "approved",
    avatarColor: "#0b3c5d",
    initials: "OW",
    createdAt: "2026-12-01T00:00:00Z"
  };
  const adminUser: PublicUser = {
    id: "u-admin",
    displayName: "StaffAdmin",
    role: "admin",
    status: "approved",
    avatarColor: "#1d4ed8",
    initials: "SA",
    createdAt: "2026-12-01T00:00:00Z"
  };
  const approvedUser: PublicUser = {
    id: "u-approved",
    displayName: "MemberA",
    role: "member",
    status: "approved",
    avatarColor: "#0f8a52",
    initials: "MA",
    createdAt: "2026-12-01T00:00:00Z"
  };
  const pendingUser: PublicUser = {
    id: "u-pending",
    displayName: "PendingB",
    role: "member",
    status: "pending",
    avatarColor: "#b45309",
    initials: "PB",
    createdAt: "2026-12-01T00:00:00Z"
  };

  it("resolves per-role messages with default fallback and never leaks other role overrides", () => {
    const rule: VisibilityRuleRecord = {
      ...createDefaultVisibilityRule("mods"),
      enabled: true,
      displayMode: "notice",
      messageZh: "預設中文提示",
      messageEn: "Default English notice",
      allowedRoles: [],
      roleMessages: {
        admin: { messageZh: "給管理員的專屬訊息", messageEn: "Admin-only notice" },
        approved: { messageZh: "會員版維護提示" }, // English intentionally omitted -> falls back to default
        guest: { messageEn: "Please sign in first." } // Chinese intentionally omitted -> falls back to default
      }
    };

    expect(evaluateSectionVisibility(rule, ownerUser)).toEqual({ visible: true });

    const adminRes = evaluateSectionVisibility(rule, adminUser);
    expect(adminRes).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "給管理員的專屬訊息",
      messageEn: "Admin-only notice"
    });
    expect(JSON.stringify(adminRes)).not.toContain("roleMessages");
    expect(JSON.stringify(adminRes)).not.toContain("會員版維護提示");

    const approvedRes = evaluateSectionVisibility(rule, approvedUser);
    expect(approvedRes).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "會員版維護提示",
      messageEn: "Default English notice"
    });
    expect(JSON.stringify(approvedRes)).not.toContain("給管理員的專屬訊息");
    expect(JSON.stringify(approvedRes)).not.toContain("Please sign in first.");

    const pendingRes = evaluateSectionVisibility(rule, pendingUser);
    expect(pendingRes).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "預設中文提示",
      messageEn: "Default English notice"
    });

    const guestRes = evaluateSectionVisibility(rule, null);
    expect(guestRes).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "預設中文提示",
      messageEn: "Please sign in first."
    });

    // Helper direct check
    expect(resolveMaskedMessageForRole(rule, "pending")).toEqual({
      messageZh: "預設中文提示",
      messageEn: "Default English notice"
    });
  });

  it("isolates admin roleMessages overrides from delegated admins and supports owner vs admin Reset", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const admin = await registerUser(env, "DelegatedAdmin", "10.5.0.1");
    const approved = await registerUser(env, "ApprovedMember", "10.5.0.2");
    const pending = await registerUser(env, "PendingMember", "10.5.0.3");
    await approveUser(env, ownerCookie, admin.userId);
    await approveUser(env, ownerCookie, approved.userId);
    await promoteToAdmin(env, ownerCookie, admin.userId);

    // Owner configures custom default & per-role messages for `mods` (allowing admin to manage)
    const setRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          messageZh: "模組更新中",
          messageEn: "Mods updating",
          allowedRoles: ["admin"],
          roleMessages: {
            admin: { messageZh: "Owner 機密提示（給 Admin）", messageEn: "Owner secret for admin" },
            approved: { messageZh: "會員稍候 10 分鐘", messageEn: "Members please wait 10m" },
            pending: { messageZh: "請等待批核", messageEn: "Awaiting approval" },
            guest: { messageZh: "訪客請先登入", messageEn: "Guests please sign in" }
          }
        })
      }),
      env
    );
    expect(setRes.status).toBe(200);

    // 1. Public /api/config & /api/bootstrap return ONLY the caller's resolved notice
    const approvedCfg = await (
      await handleApiRequest(
        new Request("https://portal.example/api/config", { headers: { Cookie: approved.cookie } }),
        env
      )
    ).text();
    expect(approvedCfg).toContain("會員稍候 10 分鐘");
    expect(approvedCfg).not.toContain("Owner 機密提示");
    expect(approvedCfg).not.toContain("訪客請先登入");
    expect(approvedCfg).not.toContain("roleMessages");

    const pendingBoot = await (
      await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", { headers: { Cookie: pending.cookie } }),
        env
      )
    ).text();
    expect(pendingBoot).toContain("請等待批核");
    expect(pendingBoot).not.toContain("Owner 機密提示");
    expect(pendingBoot).not.toContain("會員稍候 10 分鐘");

    const guestCfg = await (
      await handleApiRequest(new Request("https://portal.example/api/config"), env)
    ).text();
    expect(guestCfg).toContain("訪客請先登入");
    expect(guestCfg).not.toContain("Owner 機密提示");
    expect(guestCfg).not.toContain("請等待批核");

    // 2. Delegated admin GET /api/admin/visibility MUST NOT see `admin` roleMessages override
    const adminVisRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility", {
        headers: { Cookie: admin.cookie }
      }),
      env
    );
    const adminVisText = await adminVisRes.text();
    expect(adminVisText).not.toContain("Owner 機密提示");
    expect(adminVisText).not.toContain("Owner secret for admin");
    const adminVisJson = JSON.parse(adminVisText) as {
      sections: AdminVisibilityItem[];
    };
    const modsForAdmin = adminVisJson.sections.find((s) => s.section === "mods")!;
    expect(modsForAdmin.roleMessages?.admin).toBeUndefined();
    expect(modsForAdmin.roleMessages?.approved?.messageZh).toBe("會員稍候 10 分鐘");

    // 3. Delegated admin attempting to edit `admin` roleMessages MUST get 403
    const forbiddenEdit = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: admin.cookie },
        body: JSON.stringify({
          roleMessages: {
            admin: { messageZh: "篡改" }
          }
        })
      }),
      env
    );
    expect(forbiddenEdit.status).toBe(403);

    // 4. Delegated admin resets non-admin messages -> succeeds AND preserves Owner's `admin` override
    const adminResetRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: admin.cookie },
        body: JSON.stringify({
          messageZh: DEFAULT_VISIBILITY_MESSAGES.mods.zh,
          messageEn: DEFAULT_VISIBILITY_MESSAGES.mods.en,
          roleMessages: { approved: null, pending: null, guest: null }
        })
      }),
      env
    );
    expect(adminResetRes.status).toBe(200);

    const ownerCheck1 = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/admin/visibility", {
          headers: { Cookie: ownerCookie }
        }),
        env
      )
    ).json()) as { sections: AdminVisibilityItem[] };
    const modsAfterAdminReset = ownerCheck1.sections.find((s) => s.section === "mods")!;
    expect(modsAfterAdminReset.messageZh).toBe(DEFAULT_VISIBILITY_MESSAGES.mods.zh);
    expect(modsAfterAdminReset.roleMessages?.approved).toBeUndefined();
    expect(modsAfterAdminReset.roleMessages?.admin?.messageZh).toBe("Owner 機密提示（給 Admin）");

    // 5. Notice-locked admin sees ONLY the notice resolved for `admin`, never other roles
    await updateVisibilityRule(
      kv as unknown as KVNamespace,
      "resourcepacks",
      {
        enabled: true,
        displayMode: "notice",
        messageZh: "預設",
        messageEn: "Default",
        allowedRoles: [],
        roleMessages: {
          admin: { messageZh: "管理員專用鎖定提示", messageEn: "Admin locked message" },
          guest: { messageZh: "訪客專用秘密", messageEn: "Guest secret" }
        }
      },
      ownerUser,
      []
    );
    const lockedAdminRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility", {
        headers: { Cookie: admin.cookie }
      }),
      env
    );
    const lockedAdminText = await lockedAdminRes.text();
    expect(lockedAdminText).toContain("管理員專用鎖定提示");
    expect(lockedAdminText).not.toContain("訪客專用秘密");

    // 6. Owner one-click Reset (roleMessages: null) clears ALL overrides including admin
    const ownerResetRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          messageZh: DEFAULT_VISIBILITY_MESSAGES.mods.zh,
          messageEn: DEFAULT_VISIBILITY_MESSAGES.mods.en,
          roleMessages: null
        })
      }),
      env
    );
    expect(ownerResetRes.status).toBe(200);
    const ownerCheck2 = (await ownerResetRes.json()) as { sections: AdminVisibilityItem[] };
    expect(ownerCheck2.sections.find((s) => s.section === "mods")!.roleMessages).toBeUndefined();

    // 7. Audit log marks admin roleMessages changes as ownerOnly
    const adminAudit = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/admin/audit-logs?limit=50", {
          headers: { Cookie: admin.cookie }
        }),
        env
      )
    ).json()) as { items: Array<{ ownerOnly?: boolean; summaryZh: string }> };
    expect(adminAudit.items.every((i) => !i.ownerOnly)).toBe(true);
    expect(JSON.stringify(adminAudit)).not.toContain("Owner 機密提示");
  });

  it("formats clear one-line summaries and cascades site_maintenance using caller role message", () => {
    const item: AdminVisibilityItem = {
      section: "mods",
      enabled: true,
      displayMode: "notice",
      messageZh: "預設",
      messageEn: "Default",
      readOnly: false,
      allowedRoles: ["admin"],
      allowUserIds: ["u1"],
      denyUserIds: ["u2"],
      roleMessages: {
        approved: { messageZh: "會員提示" }
      }
    };
    const zhSummary = buildVisibilitySummary(item, "zh", ["admin", "approved", "pending", "guest"]);
    expect(zhSummary).toContain("已遮蓋");
    expect(zhSummary).toContain("提示鎖定");
    expect(zhSummary).toContain("放行 管理員");
    expect(zhSummary).toContain("2 項成員例外");
    expect(zhSummary).toContain("1 組自訂提示詞");

    // Admin view summary must NOT leak admin role or admin overrides
    const adminViewSummary = buildVisibilitySummary(
      { ...item, allowedRoles: ["admin"], roleMessages: { admin: { messageZh: "x" } } },
      "zh",
      ["approved", "pending", "guest"]
    );
    expect(adminViewSummary).not.toContain("放行 管理員");
    expect(adminViewSummary).not.toContain("自訂提示詞");

    // Cascade site_maintenance
    const maint = createDefaultVisibilityRule("site_maintenance");
    maint.enabled = true;
    maint.displayMode = "notice";
    maint.allowedRoles = [];
    maint.roleMessages = { guest: { messageZh: "維護中訪客版", messageEn: "Guest maint" } };
    const rules = {
      site_maintenance: maint,
      server_connection: createDefaultVisibilityRule("server_connection"),
      install_sync: createDefaultVisibilityRule("install_sync"),
      install_sync_macos: createDefaultVisibilityRule("install_sync_macos"),
      install_sync_windows: createDefaultVisibilityRule("install_sync_windows"),
      install_sync_linux: createDefaultVisibilityRule("install_sync_linux"),
      mods: createDefaultVisibilityRule("mods"),
      resourcepacks: createDefaultVisibilityRule("resourcepacks"),
      suggestions: createDefaultVisibilityRule("suggestions")
    };
    const map = evaluateAllVisibility(rules, null);
    expect(map.mods).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "維護中訪客版",
      messageEn: "Guest maint"
    });

    const view = buildAdminVisibilityView(rules, adminUser, []);
    const maintView = view.find((v) => v.section === "site_maintenance")!;
    expect(maintView).toBeDefined();
    expect(maintView.readOnly).toBe(true);
    expect(maintView.lockedNotice).toBe(true);
    expect(maintView.roleMessages).toBeUndefined();
    expect(JSON.stringify(maintView)).not.toContain("維護中訪客版");
  });
});

describe("v1.4.1 Accordion UI, Merged Member Exceptions, Offline Lock, Privacy & Workflow", () => {
  it("implements default-collapsed 3-layer accordion with Expand/Collapse All, compact Member Exceptions, and zero legacy long labels", () => {
    expect(panelSource).toContain("<details");
    expect(panelSource).toContain("aria-expanded={allExpanded}");
    expect(panelSource).toContain("全部展開");
    expect(panelSource).toContain("全部收合");
    expect(panelSource).toContain("基本設定");
    expect(panelSource).toContain("按身份組覆寫提示文字");
    expect(panelSource).toContain("RoleMessageTabs");
    expect(panelSource).toContain("重設預設文字");
    expect(panelSource).toContain("成員例外");
    expect(panelSource).toContain("選擇成員…");
    expect(panelSource).toContain("vis-user-tag-allow");
    expect(panelSource).toContain("vis-user-tag-deny");
    expect(panelSource).not.toContain("個別成員白名單（優先於身份組封鎖）");
    expect(panelSource).not.toContain("個別成員黑名單（優先於身份組放行）");
    // No heading tag inside any individual <summary>...</summary>
    const summaries = panelSource.match(/<summary\b[\s\S]*?<\/summary>/gi) || [];
    expect(summaries.length).toBeGreaterThan(0);
    for (const s of summaries) {
      expect(s).not.toMatch(/<h[1-6]\b/i);
    }
  });

  it("enforces offline write-lock banner, reconnect bootstrap re-fetch, no offline queueing of visibility rules, and strict localStorage privacy", () => {
    expect(i18nSource).toContain("目前離線，寫入操作已暫停");
    expect(appSource).toContain("api.getBootstrap()");
    expect(appSource).toContain("setOnlineSyncVersion");
    expect(appSource).toContain('window.addEventListener("online", handleOnline)');
    expect(appSource).toContain('window.addEventListener("offline", handleOffline)');
    // Preserve existing offline account menu devMode & logout queueing
    expect(appSource).toContain("setPendingDevMode");
    expect(appSource).toContain("setPendingLogout");

    // Write buttons & handlers guarded offline (and during owner View As preview)
    expect(panelSource).toContain("writeDisabled || totalSectionsBundleDirty === 0 || bundleSaving");
    expect(panelSource).toContain("不會離線排隊");
    expect(draftsPanelSource).toContain("busyId === editTarget.id || isOffline");
    expect(draftsPanelSource).toContain("busyId === promoteOptTarget.id || isOffline");
    expect(suggestionsSource).toContain("Currently offline");
    expect(adminSource).toContain("onlineSyncVersion={onlineSyncVersion}");

    // Strict privacy: server address, visibility rules, and drafts NEVER written to localStorage
    for (const src of [panelSource, draftsPanelSource, adminSource, appSource]) {
      expect(src).not.toContain("localStorage.");
      expect(src).not.toContain("sessionStorage.");
      expect(src).not.toContain("indexedDB");
    }

    // Service Worker strictly caches only public /api/pack & /api/changelog
    expect(swPublicSource).toContain('new Set(["/api/pack", "/api/changelog"])');
    expect(swPublicSource).toContain('pathname.startsWith("/api/admin/")');
  });

  it("retains v1.4.1 changelog history and stays zero-CDN / zero-Google-Fonts / zero-Turnstile", () => {
    const v141 = PORTAL_CHANGELOG.find((r) => r.version === "v1.4.1");
    expect(v141).toBeDefined();
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(v141!.itemsZh.length).toBeGreaterThanOrEqual(4);
    expect(v141!.itemsEn.length).toBeGreaterThanOrEqual(4);

    // Zero external blocked CDN, zero Google Fonts, zero Turnstile
    expect(indexHtml).not.toContain("fonts.googleapis.com");
    expect(indexHtml).not.toContain("challenges.cloudflare.com");
    expect(indexHtml).not.toContain("cdn.jsdelivr.net");
  });
});
