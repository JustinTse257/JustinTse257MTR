import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import pkgJson from "../package.json";

const nodeFs = (await import(/* @vite-ignore */ ("node:" + "fs"))) as {
  readFileSync(path: URL, encoding: "utf8"): string;
};
const portalDeployNotifyYml = nodeFs.readFileSync(
  new URL("../../.github/workflows/portal-deploy-notify.yml", import.meta.url),
  "utf8"
);
const importExternalAssetYml = nodeFs.readFileSync(
  new URL("../../.github/workflows/import-external-asset.yml", import.meta.url),
  "utf8"
);
import appSource from "../src/client/App.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const adminVisibilitySource = readAdminVisibilitySource();
import profileModalSource from "../src/client/components/ProfileSettingsModal.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsSource from "../src/client/components/SuggestionsView.tsx?raw";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";
import { readPortalCss } from "./helpers/readPortalCss";

const adminDashboardSource = readAdminDashboardSource();
const stylesCss = readPortalCss();
import { computeAvatarDrawMetrics } from "../src/client/avatarCrop";
import {
  inferCategoryForPackItem,
  normalizeHighlightForDirtyCheck,
  serializePackItemComparable
} from "../src/client/components/AdminVisibilityPanel";
import { AVATAR_PALETTE, getContrastTextColor, normalizeHexColor } from "../src/client/components/Avatar";
import { generateStrongPassword } from "../src/client/components/ProfileSettingsModal";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import { DEFAULT_PACK_CATEGORIES } from "../src/shared/visibilityDefaults";
import type { AdminPackItemVisibilityEntry } from "../src/shared/types";
import {
  notifyAdminAuditLog,
  notifyAdminPasswordResetRequest,
  notifyAdminUserCreated,
  notifyPublicPackUpdate,
  notifyPublicSuggestionApproved
} from "../src/worker/discord";
import { buildAternosTodos, parsePwToml } from "../src/worker/github";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";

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

function makeEnv(kv: MemoryKV, overrides: Partial<Env> = {}): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    RELEASE_TAG: "resourcepacks",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "owner-secret-password",
    SESSION_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    ADMIN_DISCORD_WEBHOOK_URL: "https://discord.example/admin-private",
    PUBLIC_DISCORD_WEBHOOK_URL: "https://discord.example/public-players",
    ...overrides
  };
}

function makeCtx(): { ctx: ExecutionContext; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    passThroughOnException() {}
  } as unknown as ExecutionContext;
  return { ctx, pending };
}

function extractCookie(res: Response): string {
  return (res.headers.get("Set-Cookie") || "").split(";")[0];
}

async function loginAs(
  env: Env,
  ctx: ExecutionContext,
  displayName: string,
  password: string
): Promise<{ cookie: string; res: Response; body: Record<string, unknown> }> {
  const req = new Request("https://portal.example/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName, password })
  });
  const res = await handleApiRequest(req, env, ctx);
  const body = (await res.json()) as Record<string, unknown>;
  return { cookie: extractCookie(res), res, body };
}

describe("v1.7.0 Owner Account Management, RBAC & Password Flows", () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enforces strict Owner vs Admin permission boundary across all account management endpoints", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const { ctx, pending } = makeCtx();

    const ownerLogin = await loginAs(env, ctx, "Admin", "owner-secret-password");
    expect(ownerLogin.res.status).toBe(200);

    // Owner creates an admin account directly
    const createAdminRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          displayName: "DelegatedMod",
          password: "AdminPassword1!",
          initialRole: "admin",
          mustChangePassword: false
        })
      }),
      env,
      ctx
    );
    expect(createAdminRes.status).toBe(201);
    const createdAdmin = ((await createAdminRes.json()) as { user: { id: string; role: string; status: string } }).user;
    expect(createdAdmin.role).toBe("admin");
    expect(createdAdmin.status).toBe("approved");

    // Owner creates a pending member directly
    const createPendingRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          displayName: "PendingRider",
          password: "RiderPassword1!",
          initialRole: "pending",
          mustChangePassword: true
        })
      }),
      env,
      ctx
    );
    expect(createPendingRes.status).toBe(201);
    const pendingUser = ((await createPendingRes.json()) as {
      user: { id: string; status: string; mustChangePassword?: boolean };
    }).user;
    expect(pendingUser.status).toBe("pending");
    expect(pendingUser.mustChangePassword).toBe(true);

    // Sign in as ordinary delegated admin
    const adminLogin = await loginAs(env, ctx, "DelegatedMod", "AdminPassword1!");
    expect(adminLogin.res.status).toBe(200);

    // Ordinary admin CAN list users & approve pending users
    const listRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", {
        method: "GET",
        headers: { Cookie: adminLogin.cookie }
      }),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);

    const approveRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}/approve`, {
        method: "POST",
        headers: { Cookie: adminLogin.cookie }
      }),
      env,
      ctx
    );
    expect(approveRes.status).toBe(200);

    // Ordinary admin gets 403 on ALL Owner-only endpoints
    const forbiddenChecks = [
      new Request("https://portal.example/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
        body: JSON.stringify({ displayName: "SneakyUser", password: "Password123!" })
      }),
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
        body: JSON.stringify({ displayName: "RenamedByAdmin" })
      }),
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
        body: JSON.stringify({ role: "admin" })
      }),
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
        body: JSON.stringify({ status: "disabled" })
      }),
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
        body: JSON.stringify({ newPassword: "NewPassword123!", mustChangePassword: true })
      }),
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}`, {
        method: "DELETE",
        headers: { Cookie: adminLogin.cookie }
      })
    ];

    for (const req of forbiddenChecks) {
      const r = await handleApiRequest(req, env, ctx);
      expect(r.status).toBe(403);
    }

    // Owner CAN edit member directly (displayName, custom hex color, reset avatar, role, status, optional password)
    const ownerPatchRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          displayName: "RenamedRider",
          avatarColor: "#fde047",
          avatarDataUrl: null,
          role: "member",
          status: "approved",
          newPassword: "OwnerResetPass1!",
          mustChangePassword: true
        })
      }),
      env,
      ctx
    );
    expect(ownerPatchRes.status).toBe(200);
    const patchedUser = ((await ownerPatchRes.json()) as {
      user: { displayName: string; avatarColor: string; mustChangePassword?: boolean };
    }).user;
    expect(patchedUser.displayName).toBe("RenamedRider");
    expect(patchedUser.avatarColor).toBe("#FDE047");
    expect(patchedUser.mustChangePassword).toBe(true);

    // Owner CAN delete member
    const delRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${pendingUser.id}`, {
        method: "DELETE",
        headers: { Cookie: ownerLogin.cookie }
      }),
      env,
      ctx
    );
    expect(delRes.status).toBe(200);
    await Promise.all(pending);
  });

  it("supports self-service password change and clears mustChangePassword flag", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const { ctx } = makeCtx();

    const ownerLogin = await loginAs(env, ctx, "Admin", "owner-secret-password");
    await handleApiRequest(
      new Request("https://portal.example/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          displayName: "SelfChangeUser",
          password: "TempPassword1!",
          initialRole: "approved",
          mustChangePassword: true
        })
      }),
      env,
      ctx
    );

    const firstLogin = await loginAs(env, ctx, "SelfChangeUser", "TempPassword1!");
    expect(firstLogin.res.status).toBe(200);
    expect((firstLogin.body.user as { mustChangePassword?: boolean }).mustChangePassword).toBe(true);

    // Wrong current password rejected
    const badRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: firstLogin.cookie },
        body: JSON.stringify({ currentPassword: "WrongPassword!", newPassword: "BrandNewPass99!" })
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(401);

    // Correct current password updates password & clears mustChangePassword
    const okRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: firstLogin.cookie },
        body: JSON.stringify({ currentPassword: "TempPassword1!", newPassword: "BrandNewPass99!" })
      }),
      env,
      ctx
    );
    expect(okRes.status).toBe(200);
    const updatedUser = ((await okRes.json()) as { user: { mustChangePassword?: boolean } }).user;
    expect(updatedUser.mustChangePassword).toBeUndefined();

    // Old password fails, new password succeeds
    const oldLogin = await loginAs(env, ctx, "SelfChangeUser", "TempPassword1!");
    expect(oldLogin.res.status).toBe(401);
    const newLogin = await loginAs(env, ctx, "SelfChangeUser", "BrandNewPass99!");
    expect(newLogin.res.status).toBe(200);
    expect((newLogin.body.user as { mustChangePassword?: boolean }).mustChangePassword).toBeUndefined();
  });

  it("prevents account enumeration, enforces rate limits, and sends forgot-password alerts only to ADMIN webhook", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const { ctx, pending } = makeCtx();

    const ownerLogin = await loginAs(env, ctx, "Admin", "owner-secret-password");
    await handleApiRequest(
      new Request("https://portal.example/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          displayName: "ExistingPlayer",
          password: "KeepMyPassword1!",
          initialRole: "approved"
        })
      }),
      env,
      ctx
    );
    await Promise.all(pending);
    fetchSpy.mockClear();

    const r1 = await handleApiRequest(
      new Request("https://portal.example/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
        body: JSON.stringify({ displayName: "ExistingPlayer" })
      }),
      env,
      ctx
    );
    const r2 = await handleApiRequest(
      new Request("https://portal.example/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.5" },
        body: JSON.stringify({ displayName: "NonExistentGhost" })
      }),
      env,
      ctx
    );
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await r1.json()).toEqual(await r2.json());

    await Promise.all(pending);
    // Must only post to ADMIN_DISCORD_WEBHOOK_URL, NEVER to PUBLIC_DISCORD_WEBHOOK_URL
    const calledUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.every((u) => u === env.ADMIN_DISCORD_WEBHOOK_URL)).toBe(true);
    expect(calledUrls).not.toContain(env.PUBLIC_DISCORD_WEBHOOK_URL);

    // Password was NOT mutated automatically
    const stillValid = await loginAs(env, ctx, "ExistingPlayer", "KeepMyPassword1!");
    expect(stillValid.res.status).toBe(200);

    // Rate limit kicks in after 3 requests for same display name
    for (let i = 0; i < 2; i++) {
      const ok = await handleApiRequest(
        new Request("https://portal.example/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": `2.2.2.${i}` },
          body: JSON.stringify({ displayName: "ExistingPlayer" })
        }),
        env,
        ctx
      );
      expect(ok.status).toBe(200);
    }
    const limited = await handleApiRequest(
      new Request("https://portal.example/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "2.2.2.99" },
        body: JSON.stringify({ displayName: "ExistingPlayer" })
      }),
      env,
      ctx
    );
    expect(limited.status).toBe(429);
  });
});

describe("v1.7.0 Packwiz side='server' Three-Way Support", () => {
  it("parses side='server' .pw.toml and includes server-only mods in Aternos TODOs", () => {
    const parsed = parsePwToml(`
name = "Server TPS Booster"
filename = "server-tps-1.0.0.jar"
side = "server"

[download]
url = "https://cdn.modrinth.com/data/abc/versions/v1/server-tps-1.0.0.jar"
hash-format = "sha512"
hash = "abcdef"
`);
    expect(parsed.side).toBe("server");
    expect(parsed.name).toBe("Server TPS Booster");

    const todos = buildAternosTodos([
      { op: "modrinth_add", url: "https://modrinth.com/mod/spark", name: "spark", side: "server" },
      { op: "modrinth_add", url: "https://modrinth.com/mod/sodium", name: "Sodium", side: "client" },
      { op: "modrinth_update", path: "mods/spark.pw.toml", name: "spark", url: "https://modrinth.com/mod/spark/version/2", side: "server", currentVersion: "1.0", newVersion: "2.0" }
    ]);
    expect(todos.map((t) => `${t.action}:${t.name}`)).toEqual(["add:spark", "update:spark"]);
  });

  it("blocks optional=true on side='server' mods while allowing side='server' in batch-sync", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const { ctx } = makeCtx();
    const ownerLogin = await loginAs(env, ctx, "Admin", "owner-secret-password");

    const badRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({
          operations: [
            {
              op: "modrinth_add",
              url: "https://modrinth.com/mod/spark",
              name: "spark",
              side: "server",
              optional: true
            }
          ]
        })
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(400);
  });

  it("exposes side='server' options and badges across client components and workflows", () => {
    expect(publicHomeSource).toContain("badge-server");
    expect(publicHomeSource).toContain("t.sideServerShort");
    expect(suggestionsSource).toContain('value="server"');
    expect(suggestionsSource).toContain('hit.clientSide === "unsupported"');
    expect(adminDashboardSource).toContain('value="server"');
    expect(adminDashboardSource).toContain('value="mod_server"');
    expect(importExternalAssetYml).toContain("- server");
  });
});

describe("v1.7.0 Avatar Palette, Hex Validation, WCAG Contrast & Canvas Cropper", () => {
  it("provides 10 distinct valid hex swatches and computes WCAG contrast text colors accurately", () => {
    expect(AVATAR_PALETTE).toHaveLength(10);
    expect(new Set(AVATAR_PALETTE.map((c) => c.toUpperCase())).size).toBe(10);
    for (const c of AVATAR_PALETTE) {
      expect(normalizeHexColor(c)).toBe(c.toUpperCase());
    }
    expect(normalizeHexColor("#abc")).toBeNull();
    expect(normalizeHexColor("blue")).toBeNull();

    // Light backgrounds -> dark text; dark backgrounds -> white text
    expect(getContrastTextColor("#FFFFFF")).toBe("#0F172A");
    expect(getContrastTextColor("#FDE047")).toBe("#0F172A");
    expect(getContrastTextColor("#C8102E")).toBe("#FFFFFF");
    expect(getContrastTextColor("#1D4ED8")).toBe("#FFFFFF");
    expect(getContrastTextColor("#000000")).toBe("#FFFFFF");
  });

  it("validates custom #RRGGBB colors on /api/auth/profile and clamps Canvas crop metrics", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const { ctx } = makeCtx();
    const ownerLogin = await loginAs(env, ctx, "Admin", "owner-secret-password");

    const okRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({ avatarColor: "#a3e635" })
      }),
      env,
      ctx
    );
    expect(okRes.status).toBe(200);
    expect(((await okRes.json()) as { user: { avatarColor: string } }).user.avatarColor).toBe("#A3E635");

    const badRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerLogin.cookie },
        body: JSON.stringify({ avatarColor: "not-a-hex" })
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(400);

    // Canvas crop metrics: zoom clamped to [1, 3], 90° rotation swaps effective dimensions, offset clamped
    const m1 = computeAvatarDrawMetrics(800, 400, 240, { zoom: 5, offsetX: 9999, offsetY: -9999, rotationDeg: 90 });
    expect(m1.zoom).toBe(3);
    expect(m1.rotationDeg).toBe(90);
    expect(m1.clampedX).toBeGreaterThan(0);
    expect(m1.clampedX).toBeLessThan(9999);
    expect(m1.clampedY).toBeLessThan(0);
    expect(m1.clampedY).toBeGreaterThan(-9999);

    const pwd = generateStrongPassword(14);
    expect(pwd.length).toBe(14);
  });

  it("hides Sign Out button in ProfileSettingsModal when mode='owner-edit'", () => {
    expect(profileModalSource).toContain('mode === "self" && onLogout');
    expect(adminDashboardSource).toContain('mode="owner-edit"');
    expect(appSource).toContain('mode="self"');
  });
});

describe("v1.7.0 Auto-Infer Category, Dirty-State Normalization & MTRBBS Fix", () => {
  it("normalizes disabled highlight so toggling highlight on then off never triggers Unsaved", () => {
    expect(normalizeHighlightForDirtyCheck(undefined)).toBeNull();
    expect(normalizeHighlightForDirtyCheck(null)).toBeNull();
    expect(
      normalizeHighlightForDirtyCheck({
        enabled: false,
        tone: "featured",
        labelZh: "新模組",
        labelEn: "New",
        expireDays: 7
      })
    ).toBeNull();

    const baseItem: AdminPackItemVisibilityEntry = {
      path: "mods/mtr.pw.toml",
      name: "MTR",
      kind: "mod",
      side: "both",
      enabled: false,
      displayMode: "notice",
      messageZh: "",
      messageEn: "",
      readOnly: false,
      allowedRoles: ["approved"],
      allowUserIds: [],
      denyUserIds: []
    };
    const toggledOffItem: AdminPackItemVisibilityEntry = {
      ...baseItem,
      highlight: { enabled: false, tone: "info", labelZh: "", labelEn: "", expireDays: 0 }
    };
    expect(serializePackItemComparable(baseItem, ["approved", "pending", "guest"])).toBe(
      serializePackItemComparable(toggledOffItem, ["approved", "pending", "guest"])
    );
  });

  it("infers valid categories for existing mods and resource packs", () => {
    const mtrCat = inferCategoryForPackItem(
      { path: "mods/mtr-fabric.pw.toml", name: "Minecraft Transit Railway", kind: "mod", side: "both" },
      { slug: "mtr", filename: "MTR-fabric-1.19.4-3.2.2.jar" },
      DEFAULT_PACK_CATEGORIES
    );
    expect(mtrCat).toBe("mtr-core");

    const perfCat = inferCategoryForPackItem(
      { path: "mods/sodium.pw.toml", name: "Sodium", kind: "mod", side: "client" },
      { slug: "sodium", filename: "sodium-fabric.jar" },
      DEFAULT_PACK_CATEGORIES
    );
    expect(perfCat).toBe("performance");

    const rpCat = inferCategoryForPackItem(
      { path: "config/paxi/resourcepacks/hk-mtr-trains.zip", name: "港鐵列車資源包", kind: "resourcepack" },
      { filename: "hk-mtr-trains.zip" },
      DEFAULT_PACK_CATEGORIES
    );
    expect(rpCat).toBe("mtr-vehicles");
  });

  it("unifies Unsaved badges across admin cards and removes MTRBBS ellipsis truncation", () => {
    expect(adminVisibilitySource).toContain("isTerminalMergeDirty");
    expect(adminVisibilitySource).toContain("isSugSettingsDirty");
    expect(adminVisibilitySource).toContain("isDisplaySettingsDirty");
    expect(adminVisibilitySource).toContain("handleAutoInferCategories");
    expect(adminDashboardSource).toContain("isServerInfoDirty");

    const startIdx = stylesCss.indexOf(".safe-site-sublinks");
    expect(startIdx).toBeGreaterThan(-1);
    const sublinkBlock = stylesCss.slice(startIdx, stylesCss.indexOf(".compat-tip", startIdx));
    expect(sublinkBlock).toContain("flex-wrap: wrap");
    expect(sublinkBlock).not.toContain("text-overflow: ellipsis");
  });
});

describe("v1.7.0 Public Discord Webhook Isolation & Version Sync", () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("strictly isolates PUBLIC_DISCORD_WEBHOOK_URL from admin audits, password resets, and account creation", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);

    await notifyAdminAuditLog(env, {
      actorName: "Owner",
      actorRole: "owner",
      action: "visibility_update",
      hkTime: "2026-12-26 10:00 (HKT)",
      summaryZh: "敏感資訊",
      summaryEn: "sensitive"
    });
    await notifyAdminPasswordResetRequest(env, {
      displayName: "PlayerA",
      accountFound: true,
      requestedAt: new Date().toISOString(),
      adminPortalUrl: "https://portal.example/?tab=admin&sub=users"
    });
    await notifyAdminUserCreated(env, {
      actorName: "Owner",
      displayName: "PlayerB",
      role: "member",
      status: "approved",
      mustChangePassword: true,
      createdAt: new Date().toISOString()
    });

    const adminUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(adminUrls).toHaveLength(3);
    expect(adminUrls.every((u) => u === env.ADMIN_DISCORD_WEBHOOK_URL)).toBe(true);
    expect(adminUrls).not.toContain(env.PUBLIC_DISCORD_WEBHOOK_URL);

    fetchSpy.mockClear();
    const pub1 = await notifyPublicPackUpdate(env, {
      summaryZh: "新增 1 個模組",
      summaryEn: "Added 1 mod",
      changesZh: ["新增 spark"],
      changesEn: ["Added spark"],
      portalUrl: "https://portal.example"
    });
    const pub2 = await notifyPublicSuggestionApproved(env, {
      issueNumber: 42,
      targetName: "spark",
      decision: "approved",
      portalUrl: "https://portal.example/?tab=suggestions"
    });
    expect(pub1).toBe(true);
    expect(pub2).toBe(true);
    const publicUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(publicUrls).toEqual([env.PUBLIC_DISCORD_WEBHOOK_URL, env.PUBLIC_DISCORD_WEBHOOK_URL]);

    // Gracefully skips when PUBLIC_DISCORD_WEBHOOK_URL is unset
    const noPubEnv = makeEnv(kv, { PUBLIC_DISCORD_WEBHOOK_URL: undefined });
    expect(
      await notifyPublicPackUpdate(noPubEnv, {
        summaryZh: "a",
        summaryEn: "b",
        changesZh: [],
        changesEn: []
      })
    ).toBe(false);
  });

  it("updates portal-deploy-notify.yml, bumps to v1.7.0, and obeys Mainland China zero-VPN rules", () => {
    expect(portalDeployNotifyYml).toContain("PUBLIC_DISCORD_WEBHOOK_URL");
    expect(portalDeployNotifyYml).toContain("itemsZh");
    expect(portalDeployNotifyYml).toContain("itemsEn");

    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(pkgJson.version).toBe(CURRENT_PORTAL_VERSION.replace(/^v/, ""));
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);

    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
    expect(appSource).not.toMatch(/\.workers\.dev/i);
    expect(profileModalSource).not.toMatch(/\.workers\.dev|\.pages\.dev|fonts\.googleapis\.com|turnstile/i);
  });
});
