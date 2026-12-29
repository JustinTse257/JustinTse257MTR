import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicUser, VisibilityRuleRecord, VisibilitySectionKey } from "../src/shared/types";
import { buildDraftPromotionOp } from "../src/client/components/AdminDraftsPanel";
import { getPackInventory, parsePwToml } from "../src/worker/github";
import { handleApiRequest } from "../src/worker/index";
import { applyPwOptionToToml, buildPwOptionBlock } from "../src/worker/packwizOption";
import type { Env } from "../src/worker/types";
import {
  createDefaultVisibilityRule,
  createDefaultVisibilityRules,
  evaluateAllVisibility,
  evaluateSectionVisibility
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
    SESSION_SECRET: "session-secret-key-for-v140-tests-123456",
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

describe("v1.4.0 Visibility RBAC Precedence & Owner Exemption", () => {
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
    id: "u-admin-1",
    displayName: "DelegatedAdmin",
    role: "admin",
    status: "approved",
    avatarColor: "#1d4ed8",
    initials: "DA",
    createdAt: "2026-12-01T00:00:00Z"
  };
  const approvedUser: PublicUser = {
    id: "u-member-1",
    displayName: "RailMember",
    role: "member",
    status: "approved",
    avatarColor: "#0f8a52",
    initials: "RM",
    createdAt: "2026-12-01T00:00:00Z"
  };
  const pendingUser: PublicUser = {
    id: "u-pending-1",
    displayName: "NewPlayer",
    role: "member",
    status: "pending",
    avatarColor: "#b45309",
    initials: "NP",
    createdAt: "2026-12-01T00:00:00Z"
  };

  it("enforces strict evaluation order: owner exempt -> disabled -> denyUser -> allowUser -> allowedRoles -> masked", () => {
    // 1. Disabled rule -> everyone visible
    const disabledRule = createDefaultVisibilityRule("mods");
    expect(evaluateSectionVisibility(disabledRule, null)).toEqual({ visible: true });
    expect(evaluateSectionVisibility(disabledRule, pendingUser)).toEqual({ visible: true });

    // 2. Enabled rule with denyUserIds containing owner, admin, approved; allowUserIds containing approved & pending
    const strictRule: VisibilityRuleRecord = {
      section: "mods",
      enabled: true,
      displayMode: "notice",
      messageZh: "維護籌備中",
      messageEn: "Under preparation",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [approvedUser.id, pendingUser.id],
      denyUserIds: [ownerUser.id, approvedUser.id]
    };

    // Owner is ALWAYS exempt even if explicitly placed in denyUserIds and excluded from allowedRoles
    expect(evaluateSectionVisibility(strictRule, ownerUser)).toEqual({ visible: true });

    // Approved member is in BOTH allowedRoles and allowUserIds, but ALSO in denyUserIds -> deny wins!
    expect(evaluateSectionVisibility(strictRule, approvedUser)).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "維護籌備中",
      messageEn: "Under preparation"
    });

    // Pending member is NOT in allowedRoles, but IS in allowUserIds -> allow wins over role block!
    expect(evaluateSectionVisibility(strictRule, pendingUser)).toEqual({ visible: true });

    // Admin is in allowedRoles -> visible
    expect(evaluateSectionVisibility(strictRule, adminUser)).toEqual({ visible: true });

    // Guest is not in any allow list or allowedRoles -> masked
    expect(evaluateSectionVisibility(strictRule, null)).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "維護籌備中",
      messageEn: "Under preparation"
    });

    // Hidden mode returns minimal payload without messages
    const hiddenRule: VisibilityRuleRecord = {
      ...strictRule,
      displayMode: "hidden",
      allowedRoles: []
    };
    expect(evaluateSectionVisibility(hiddenRule, adminUser)).toEqual({
      visible: false,
      displayMode: "hidden"
    });
    expect(evaluateSectionVisibility(hiddenRule, ownerUser)).toEqual({ visible: true });
  });

  it("cascades site_maintenance across all controlled sections while keeping owner exempt", () => {
    const rules = createDefaultVisibilityRules();
    rules.site_maintenance = {
      ...rules.site_maintenance,
      enabled: true,
      displayMode: "notice",
      messageZh: "全站維護",
      messageEn: "Site maintenance",
      allowedRoles: []
    };

    const guestMap = evaluateAllVisibility(rules, null);
    for (const key of Object.keys(guestMap) as VisibilitySectionKey[]) {
      expect(guestMap[key]).toEqual({
        visible: false,
        displayMode: "notice",
        messageZh: "全站維護",
        messageEn: "Site maintenance"
      });
    }

    const ownerMap = evaluateAllVisibility(rules, ownerUser);
    for (const key of Object.keys(ownerMap) as VisibilitySectionKey[]) {
      expect(ownerMap[key]).toEqual({ visible: true });
    }
  });
});

describe("v1.4.0 Owner vs Admin Stealth Isolation, Audit Log & Discord Anti-Leak", () => {
  it("hides hidden-masked sections from admin, locks notice-masked sections read-only, filters ownerOnly audit logs, and generalizes Discord webhook notices", async () => {
    const kv = new MemoryKV();
    const webhookBodies: string[] = [];
    const env = makeEnv(kv, {
      ADMIN_DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/123456/secret-token"
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://discord.com/api/webhooks/")) {
          webhookBodies.push(String(init?.body || ""));
          return new Response(null, { status: 204 });
        }
        return new Response("Not mocked", { status: 404 });
      })
    );

    const ownerCookie = await loginOwner(env);
    const adminA = await registerUser(env, "AdminAlpha", "10.2.0.1");
    const adminB = await registerUser(env, "AdminBeta", "10.2.0.2");
    const member1 = await registerUser(env, "RegularMember", "10.2.0.3");
    await approveUser(env, ownerCookie, adminA.userId);
    await approveUser(env, ownerCookie, adminB.userId);
    await approveUser(env, ownerCookie, member1.userId);
    await promoteToAdmin(env, ownerCookie, adminA.userId);
    await promoteToAdmin(env, ownerCookie, adminB.userId);

    // Owner masks `mods` as `hidden` for admins (not in allowedRoles)
    const hideModsRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "hidden",
          allowedRoles: [],
          denyUserIds: [adminB.userId]
        })
      }),
      env
    );
    expect(hideModsRes.status).toBe(200);

    // Owner masks `resourcepacks` as `notice` for admins
    const lockRpRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/resourcepacks", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          messageZh: "資源包整理中",
          messageEn: "Resource packs updating",
          allowedRoles: [],
          allowUserIds: [member1.userId]
        })
      }),
      env
    );
    expect(lockRpRes.status).toBe(200);

    // Owner configures `suggestions` visible to adminA, denies adminB, allows member1
    const sugVisRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/suggestions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          allowedRoles: ["admin"],
          allowUserIds: [member1.userId],
          denyUserIds: [adminB.userId]
        })
      }),
      env
    );
    expect(sugVisRes.status).toBe(200);

    // 1. AdminA inspects GET /api/admin/visibility
    const adminVisRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility", {
        headers: { Cookie: adminA.cookie }
      }),
      env
    );
    expect(adminVisRes.status).toBe(200);
    const adminVisData = (await adminVisRes.json()) as {
      sections: Array<Record<string, unknown>>;
    };
    const sectionMap = new Map(adminVisData.sections.map((s) => [s.section as string, s]));

    // `mods` (hidden for adminA) MUST be completely invisible
    expect(sectionMap.has("mods")).toBe(false);

    // `resourcepacks` (notice-locked for adminA) MUST be readOnly with ZERO roles/allow/deny leaked
    const rpItem = sectionMap.get("resourcepacks")!;
    expect(rpItem).toBeDefined();
    expect(rpItem.readOnly).toBe(true);
    expect(rpItem.lockedNotice).toBe(true);
    expect(rpItem.allowedRoles).toBeUndefined();
    expect(rpItem.allowUserIds).toBeUndefined();
    expect(rpItem.denyUserIds).toBeUndefined();

    // `suggestions` (visible to adminA) MUST strip "admin" role & adminB userId, keeping only regular member1
    const sugItem = sectionMap.get("suggestions")!;
    expect(sugItem.readOnly).toBe(false);
    expect(sugItem.allowedRoles).not.toContain("admin");
    expect(sugItem.allowUserIds).toEqual([member1.userId]);
    expect(sugItem.denyUserIds).toEqual([]);

    // 2. AdminA cannot probe or modify hidden `mods` (stealth 404)
    const adminEditHidden = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: adminA.cookie },
        body: JSON.stringify({ enabled: false })
      }),
      env
    );
    expect(adminEditHidden.status).toBe(404);

    // 3. AdminA cannot unlock notice-locked `resourcepacks` (403)
    const adminUnlockNotice = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/resourcepacks", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: adminA.cookie },
        body: JSON.stringify({ enabled: false })
      }),
      env
    );
    expect(adminUnlockNotice.status).toBe(403);

    // 4. AdminA cannot touch "admin" role or add adminB/owner to allow/deny lists (403)
    const adminTouchRole = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/suggestions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: adminA.cookie },
        body: JSON.stringify({ allowedRoles: ["admin", "approved"] })
      }),
      env
    );
    expect(adminTouchRole.status).toBe(403);

    const adminTargetStaff = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/suggestions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: adminA.cookie },
        body: JSON.stringify({ denyUserIds: [adminB.userId] })
      }),
      env
    );
    expect(adminTargetStaff.status).toBe(403);

    // 5. AdminA edits regular roles on `suggestions` -> succeeds while preserving Owner's admin role & adminB deny entry
    const adminLegitEdit = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/suggestions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: adminA.cookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          allowedRoles: ["approved"],
          allowUserIds: [member1.userId],
          denyUserIds: []
        })
      }),
      env
    );
    expect(adminLegitEdit.status).toBe(200);

    // Verify Owner still sees "admin" role and adminB in denyUserIds intact!
    const ownerVisRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    const ownerVisData = (await ownerVisRes.json()) as {
      sections: Array<{ section: string; allowedRoles: string[]; denyUserIds: string[] }>;
    };
    const ownerSug = ownerVisData.sections.find((s) => s.section === "suggestions")!;
    expect(ownerSug.allowedRoles).toContain("admin");
    expect(ownerSug.allowedRoles).toContain("approved");
    expect(ownerSug.denyUserIds).toContain(adminB.userId);

    // 6. Audit Log: ownerOnly records visible to Owner, strictly hidden from AdminA
    const ownerAuditRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?limit=50", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    const ownerAudit = (await ownerAuditRes.json()) as {
      items: Array<{ action: string; ownerOnly?: boolean }>;
    };
    const ownerVisLogs = ownerAudit.items.filter((i) => i.action === "visibility_update");
    expect(ownerVisLogs.length).toBeGreaterThanOrEqual(3);
    expect(ownerVisLogs.some((i) => i.ownerOnly === true)).toBe(true);

    const adminAuditRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?limit=50", {
        headers: { Cookie: adminA.cookie }
      }),
      env
    );
    const adminAudit = (await adminAuditRes.json()) as {
      items: Array<{ action: string; ownerOnly?: boolean }>;
    };
    expect(adminAudit.items.every((i) => !i.ownerOnly)).toBe(true);

    // 7. Discord Webhook anti-leak: visibility_update notices MUST be generalized summaries only, NEVER containing targeted userIds or member names
    const visWebhooks = webhookBodies.filter((b) => b.includes("visibility_update"));
    expect(visWebhooks.length).toBeGreaterThanOrEqual(3);
    const combinedVisWebhookText = visWebhooks.join("\n");
    expect(combinedVisWebhookText).toContain("更新了頁面可見度設定");
    expect(combinedVisWebhookText).not.toContain(adminB.userId);
    expect(combinedVisWebhookText).not.toContain(member1.userId);
    expect(combinedVisWebhookText).not.toContain("AdminBeta");
    expect(combinedVisWebhookText).not.toContain("RegularMember");
    expect(combinedVisWebhookText).not.toContain("denyUserIds");
    expect(combinedVisWebhookText).not.toContain("allowUserIds");
  });
});

describe("v1.4.0 Masked API Zero Data & Zero Rule Leakage", () => {
  it("strips real data and never exposes rule internals across /api/config, /api/bootstrap, /api/server-info, /api/pack, /api/suggestions, and /api/changelog", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const member = await registerUser(env, "MaskedMember", "10.3.0.1");
    const otherDenied = await registerUser(env, "OtherHiddenTarget", "10.3.0.2");
    await approveUser(env, ownerCookie, member.userId);
    await approveUser(env, ownerCookie, otherDenied.userId);

    // Seed real server connection info so we can assert it NEVER leaks when masked
    await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          address: "secret-mtr.internal.example:25565",
          backupAddress: "backup-mtr.internal.example:25566"
        })
      }),
      env
    );

    // Mask server_connection (notice), install_sync (hidden), mods (notice), resourcepacks (hidden), suggestions (notice)
    for (const [section, body] of [
      [
        "server_connection",
        {
          enabled: true,
          displayMode: "notice",
          messageZh: "伺服器搬遷中",
          messageEn: "Server migrating",
          allowedRoles: ["admin"],
          denyUserIds: [member.userId, otherDenied.userId]
        }
      ],
      [
        "install_sync",
        { enabled: true, displayMode: "hidden", allowedRoles: ["admin"] }
      ],
      [
        "mods",
        {
          enabled: true,
          displayMode: "notice",
          messageZh: "模組維護中",
          messageEn: "Mods locked",
          allowedRoles: ["admin"]
        }
      ],
      [
        "resourcepacks",
        { enabled: true, displayMode: "hidden", allowedRoles: ["admin"] }
      ],
      [
        "suggestions",
        {
          enabled: true,
          displayMode: "notice",
          messageZh: "建議板暫停",
          messageEn: "Suggestions paused",
          allowedRoles: ["admin"]
        }
      ]
    ] as const) {
      const r = await handleApiRequest(
        new Request(`https://portal.example/api/admin/visibility/${section}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Cookie: ownerCookie },
          body: JSON.stringify(body)
        }),
        env
      );
      expect(r.status).toBe(200);
    }

    const assertNoRuleLeak = (raw: string, allowSelfUserId = false) => {
      expect(raw).not.toContain("allowedRoles");
      expect(raw).not.toContain("allowUserIds");
      expect(raw).not.toContain("denyUserIds");
      expect(raw).not.toContain(otherDenied.userId);
      if (!allowSelfUserId) {
        expect(raw).not.toContain(member.userId);
      }
    };

    // 1a. /api/config: install_sync hidden -> empty install commands; zero rule internals
    const cfgRes = await handleApiRequest(
      new Request("https://portal.example/api/config", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(cfgRes.status).toBe(200);
    const cfgText = await cfgRes.text();
    assertNoRuleLeak(cfgText, false);
    const cfgData = JSON.parse(cfgText) as {
      macInstallCmd: string;
      winInstallCmd: string;
      visibility: Record<string, { visible: boolean; displayMode?: string }>;
    };
    expect(cfgData.macInstallCmd).toBe("");
    expect(cfgData.winInstallCmd).toBe("");
    expect(cfgData.visibility.install_sync).toEqual({ visible: false, displayMode: "hidden" });
    expect(cfgData.visibility.mods).toEqual({
      visible: false,
      displayMode: "notice",
      messageZh: "模組維護中",
      messageEn: "Mods locked"
    });

    // 1b. /api/bootstrap: config.macInstallCmd/winInstallCmd empty; visibility zero rule internals
    const bootRes = await handleApiRequest(
      new Request("https://portal.example/api/bootstrap", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(bootRes.status).toBe(200);
    const bootText = await bootRes.text();
    assertNoRuleLeak(bootText, true);
    const bootData = JSON.parse(bootText) as {
      config: { macInstallCmd: string; winInstallCmd: string };
      visibility: Record<string, { visible: boolean; displayMode?: string }>;
    };
    expect(bootData.config.macInstallCmd).toBe("");
    expect(bootData.config.winInstallCmd).toBe("");
    expect(JSON.stringify(bootData.visibility)).not.toContain(member.userId);
    expect(bootData.visibility.install_sync).toEqual({ visible: false, displayMode: "hidden" });

    // 2. /api/server-info: masked -> strict minimal notice payload & ZERO real IP/address
    const srvRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(srvRes.status).toBe(200);
    const srvText = await srvRes.text();
    assertNoRuleLeak(srvText, false);
    expect(srvText).not.toContain("secret-mtr.internal.example");
    expect(srvText).not.toContain("backup-mtr.internal.example");
    const srvData = JSON.parse(srvText) as Record<string, unknown>;
    expect(srvData).toEqual({
      visible: false,
      displayMode: "notice",
      showAuthButtons: true,
      messageZh: "伺服器搬遷中",
      messageEn: "Server migrating"
    });

    // 3. /api/pack: both mods & resourcepacks masked -> returns empty arrays without hitting GitHub
    const packRes = await handleApiRequest(
      new Request("https://portal.example/api/pack", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(packRes.status).toBe(200);
    const packText = await packRes.text();
    assertNoRuleLeak(packText, false);
    const packData = JSON.parse(packText) as {
      mods: unknown[];
      resourcePacks: unknown[];
      visibility: { mods: { visible: boolean }; resourcepacks: { visible: boolean; displayMode: string } };
    };
    expect(packData.mods).toEqual([]);
    expect(packData.resourcePacks).toEqual([]);
    expect(packData.visibility.mods.visible).toBe(false);
    expect(packData.visibility.resourcepacks).toEqual({ visible: false, displayMode: "hidden" });

    // 4. GET & POST /api/suggestions: masked -> GET returns empty items + visibility; POST returns 403
    const sugGetRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(sugGetRes.status).toBe(200);
    const sugGetText = await sugGetRes.text();
    assertNoRuleLeak(sugGetText, false);
    const sugGetData = JSON.parse(sugGetText) as {
      visible: boolean;
      displayMode: string;
      items: unknown[];
    };
    expect(sugGetData.items).toEqual([]);
    expect(sugGetData.visible).toBe(false);
    expect(sugGetData.displayMode).toBe("notice");

    const sugPostRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: member.cookie },
        body: JSON.stringify({ type: "mod", name: "Sodium", url: "https://modrinth.com/mod/sodium" })
      }),
      env
    );
    expect(sugPostRes.status).toBe(403);

    // 5. /api/changelog: when both mods & resourcepacks are masked -> returns empty items
    const chgRes = await handleApiRequest(
      new Request("https://portal.example/api/changelog", { headers: { Cookie: member.cookie } }),
      env
    );
    expect(chgRes.status).toBe(200);
    const chgData = (await chgRes.json()) as { items: unknown[]; visible?: boolean };
    expect(chgData.items).toEqual([]);
    expect(chgData.visible).toBe(false);
  });
});

describe("v1.4.0 Packwiz [option] TOML Generation, Round-Trip & Resource Pack Parsing", () => {
  it("generates standard [option] blocks, escapes quotes/newlines, strips cleanly when required, and round-trips through parsePwToml", () => {
    const baseToml = [
      'name = "Sodium"',
      'filename = "sodium-fabric-mc1.19.4-0.4.10.jar"',
      'side = "client"',
      "",
      "[download]",
      'url = "https://cdn.modrinth.com/data/AANobbMI/versions/abc/sodium.jar"',
      'hash-format = "sha512"',
      'hash = "deadbeef"'
    ].join("\n");

    const block = buildPwOptionBlock({
      default: false,
      description: 'FPS "優化" 模組\n低配推薦'
    });
    expect(block).toContain("[option]");
    expect(block).toContain("optional = true");
    expect(block).toContain("default = false");
    expect(block).toContain('description = "FPS \\"優化\\" 模組 低配推薦"');

    // Apply optional = true
    const withOpt = applyPwOptionToToml(baseToml, {
      optional: true,
      default: false,
      description: 'FPS "優化" 模組\n低配推薦'
    });
    const parsedOpt = parsePwToml(withOpt);
    expect(parsedOpt.optional).toBe(true);
    expect(parsedOpt.optionalDefault).toBe(false);
    expect(parsedOpt.optionalDescription).toBe('FPS "優化" 模組 低配推薦');

    // Re-applying with different settings replaces existing [option] block cleanly (no duplicates)
    const updatedOpt = applyPwOptionToToml(withOpt, {
      optional: true,
      default: true,
      description: "效能提升"
    });
    expect((updatedOpt.match(/\[option\]/g) || []).length).toBe(1);
    const parsedUpdated = parsePwToml(updatedOpt);
    expect(parsedUpdated.optional).toBe(true);
    expect(parsedUpdated.optionalDefault).toBe(true);
    expect(parsedUpdated.optionalDescription).toBe("效能提升");

    // Switching back to required strips [option] completely
    const backToReq = applyPwOptionToToml(updatedOpt, { optional: false });
    expect(backToReq).not.toContain("[option]");
    const parsedReq = parsePwToml(backToReq);
    expect(parsedReq.optional).toBe(false);
    expect(parsedReq.optionalDefault).toBeUndefined();
    expect(parsedReq.optionalDescription).toBeUndefined();
  });

  it("parses resource pack .pw.toml [option] fields in getPackInventory", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);

    const rpPwToml = [
      'name = "HK MTR HD Signage"',
      'filename = "hk-mtr-hd-signage.zip"',
      'side = "client"',
      "",
      "[download]",
      'url = "https://github.com/JustinTse257/JustinTse257MTR/releases/download/resourcepacks/hk-mtr-hd-signage.zip"',
      'hash-format = "sha256"',
      'hash = "abcdef123456"',
      "",
      "[option]",
      "optional = true",
      "default = true",
      'description = "高畫質港鐵車站指示牌材質"'
    ].join("\n");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/git/trees/")) {
          return new Response(
            JSON.stringify({
              tree: [
                { path: "config/paxi/resourcepacks/hk-mtr-hd-signage.pw.toml", type: "blob", sha: "sha1" }
              ]
            }),
            { status: 200 }
          );
        }
        if (url.includes("/contents/config/paxi/resourcepacks/hk-mtr-hd-signage.pw.toml")) {
          return new Response(rpPwToml, { status: 200 });
        }
        return new Response("Not mocked", { status: 404 });
      })
    );

    const inv = await getPackInventory(env, true);
    expect(inv.resourcePacks.length).toBe(1);
    const rp = inv.resourcePacks[0];
    expect(rp.name).toBe("HK MTR HD Signage");
    expect(rp.optional).toBe(true);
    expect(rp.optionalDefault).toBe(true);
    expect(rp.optionalDescription).toBe("高畫質港鐵車站指示牌材質");
  });
});

describe("v1.4.0 Undecided Drafts Isolation, Owner-Only Privacy & Batch Publish Separation", () => {
  it("isolates KV drafts from batch-sync, enforces ownerOnly hiding, cleans staging assets on delete, and promotes cleanly", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const delegatedAdmin = await registerUser(env, "DraftAdmin", "10.4.0.1");
    await approveUser(env, ownerCookie, delegatedAdmin.userId);
    await promoteToAdmin(env, ownerCookie, delegatedAdmin.userId);

    const deletedAssetIds: number[] = [];
    const dispatchedBatchOps: unknown[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();

        if (url.includes("/releases/tags/suggestion-uploads")) {
          return new Response(
            JSON.stringify({
              id: 50,
              html_url: "https://github.com/JustinTse257/JustinTse257MTR/releases/tag/suggestion-uploads",
              upload_url: "https://uploads.github.com/repos/JustinTse257/JustinTse257MTR/releases/50/assets{?name,label}",
              assets: []
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://uploads.github.com/")) {
          const parsed = new URL(url);
          const name = parsed.searchParams.get("name") || "draft.jar";
          return new Response(
            JSON.stringify({
              id: 910,
              name,
              browser_download_url: `https://github.com/JustinTse257/JustinTse257MTR/releases/download/suggestion-uploads/${name}`
            }),
            { status: 201 }
          );
        }
        const assetDel = url.match(/\/releases\/assets\/(\d+)$/);
        if (assetDel && method === "DELETE") {
          deletedAssetIds.push(Number(assetDel[1]));
          return new Response(null, { status: 204 });
        }
        if (url.includes("/actions/workflows/packwiz.yml/dispatches") && method === "POST") {
          const parsed = JSON.parse(String(init?.body || "{}")) as { inputs?: { batch_payload?: string } };
          const payload = JSON.parse(parsed.inputs?.batch_payload || "{}") as { operations?: unknown[] };
          dispatchedBatchOps.push(payload.operations || []);
          return new Response(null, { status: 204 });
        }
        return new Response("Not mocked", { status: 404 });
      })
    );

    // 1. Upload local file to draft staging (suggestion-uploads release)
    const uploadRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/drafts/upload", {
        method: "POST",
        headers: {
          Cookie: ownerCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "experimental-train.jar"
        },
        body: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00])
      }),
      env
    );
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as {
      releaseTag: string;
      assetId: number;
      assetName: string;
      downloadUrl: string;
    };
    expect(uploaded.releaseTag).toBe("suggestion-uploads");
    expect(uploaded.assetId).toBe(910);

    // 2. Owner creates a shared draft AND an ownerOnly draft
    const createSharedRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          kind: "resourcepack",
          sourceType: "modrinth",
          name: "Shared Draft RP",
          url: "https://modrinth.com/resourcepack/shared-draft-rp",
          rpMode: "auto",
          optionDefault: true,
          optionDescription: "高畫質材質測試",
          ownerOnly: false
        })
      }),
      env
    );
    expect(createSharedRes.status).toBe(201);
    const sharedDraft = ((await createSharedRes.json()) as { item: { id: string } }).item;

    const createSecretRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          kind: "mod",
          sourceType: "upload",
          name: "Secret Experimental Train Mod",
          url: uploaded.downloadUrl,
          side: "client",
          attachmentAssetId: uploaded.assetId,
          attachmentAssetName: uploaded.assetName,
          attachmentReleaseTag: uploaded.releaseTag,
          ownerOnly: true
        })
      }),
      env
    );
    expect(createSecretRes.status).toBe(201);
    const secretDraft = ((await createSecretRes.json()) as { item: { id: string; ownerOnly: boolean } }).item;
    expect(secretDraft.ownerOnly).toBe(true);

    // 3. Owner sees both drafts; Delegated Admin ONLY sees the shared draft (ownerOnly filtered out)
    const ownerListRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/drafts", { headers: { Cookie: ownerCookie } }),
      env
    );
    const ownerList = (await ownerListRes.json()) as { items: Array<{ id: string }> };
    expect(ownerList.items.length).toBe(2);

    const adminListRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/drafts", { headers: { Cookie: delegatedAdmin.cookie } }),
      env
    );
    const adminList = (await adminListRes.json()) as { items: Array<{ id: string }> };
    expect(adminList.items.map((d) => d.id)).toEqual([sharedDraft.id]);

    // 4. Delegated Admin cannot PATCH or DELETE Owner's secret draft (stealth 404)
    const adminPatchSecret = await handleApiRequest(
      new Request(`https://portal.example/api/admin/drafts/${secretDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: delegatedAdmin.cookie },
        body: JSON.stringify({ ownerOnly: false })
      }),
      env
    );
    expect(adminPatchSecret.status).toBe(404);

    const adminDelSecret = await handleApiRequest(
      new Request(`https://portal.example/api/admin/drafts/${secretDraft.id}`, {
        method: "DELETE",
        headers: { Cookie: delegatedAdmin.cookie }
      }),
      env
    );
    expect(adminDelSecret.status).toBe(404);

    // 5. Batch publish ("Publish All Changes") MUST be completely isolated from KV drafts!
    const batchRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "url_add_rp_auto",
              url: "https://example.com/official-pack.zip",
              name: "Official Pack",
              optional: true,
              optional_default: false,
              optional_description: "可選高畫質包"
            },
            {
              op: "set_optional",
              path: "config/paxi/resourcepacks/existing.pw.toml",
              optional: true,
              default: true,
              description: "既有資源包可選"
            }
          ]
        })
      }),
      env
    );
    expect(batchRes.status).toBe(200);
    expect(dispatchedBatchOps.length).toBe(1);
    const sentOps = dispatchedBatchOps[0] as Array<Record<string, unknown>>;
    expect(sentOps.length).toBe(2);
    // Neither draft was included in batch-sync dispatch!
    expect(JSON.stringify(sentOps)).not.toContain("Shared Draft RP");
    expect(JSON.stringify(sentOps)).not.toContain("Secret Experimental Train Mod");
    expect(sentOps[0].optional).toBe(true);
    expect(sentOps[0].optional_default).toBe(false);
    expect(sentOps[1].op).toBe("set_optional");

    // Drafts still intact in KV after batch-sync
    const afterBatchList = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/admin/drafts", { headers: { Cookie: ownerCookie } }),
        env
      )
    ).json()) as { items: Array<{ id: string }> };
    expect(afterBatchList.items.length).toBe(2);

    // 6. Verify buildDraftPromotionOp builds proper required & optional ops
    const promotedOptOp = buildDraftPromotionOp(
      {
        id: sharedDraft.id,
        kind: "resourcepack",
        sourceType: "modrinth",
        name: "Shared Draft RP",
        url: "https://modrinth.com/resourcepack/shared-draft-rp",
        rpMode: "auto",
        optionDefault: true,
        optionDescription: "高畫質材質測試",
        ownerOnly: false,
        createdBy: "Admin",
        createdAt: "2026-12-25T00:00:00Z",
        updatedAt: "2026-12-25T00:00:00Z"
      },
      "optional",
      { optionDefault: false, optionDescription: "進階畫質" }
    );
    expect(promotedOptOp).toEqual({
      op: "modrinth_add",
      url: "https://modrinth.com/resourcepack/shared-draft-rp",
      name: "Shared Draft RP",
      meta_folder: "config/paxi/resourcepacks",
      optional: true,
      optional_default: false,
      optional_description: "進階畫質"
    });

    // 7. Deleting shared draft with ?keepAsset=1 does NOT delete any asset; deleting secret draft normally DOES clean staging asset #910
    const keepDelRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/drafts/${sharedDraft.id}?keepAsset=1`, {
        method: "DELETE",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(keepDelRes.status).toBe(200);
    expect(deletedAssetIds).toEqual([]);

    const realDelRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/drafts/${secretDraft.id}`, {
        method: "DELETE",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(realDelRes.status).toBe(200);
    const realDelData = (await realDelRes.json()) as { deletedAsset: boolean };
    expect(realDelData.deletedAsset).toBe(true);
    expect(deletedAssetIds).toEqual([910]);
  });
});
