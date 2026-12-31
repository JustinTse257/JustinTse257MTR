import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import appSource from "../src/client/App.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import type { PublicUser, VisibilityRuleRecord } from "../src/shared/types";
import {
  DEFAULT_VISIBILITY_MESSAGES,
  VISIBILITY_SECTIONS
} from "../src/shared/visibilityDefaults";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";
import { evaluateSectionVisibility, getEffectiveSectionVisibility } from "../src/worker/visibility";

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
    SESSION_SECRET: "session-secret-key-for-v151-tests-123456",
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
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.2.0.1" },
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

function makeUser(partial: Pick<PublicUser, "id" | "role" | "status" | "displayName">): PublicUser {
  return {
    ...partial,
    initials: partial.displayName.slice(0, 2).toUpperCase(),
    avatarColor: "#0b3c5d",
    createdAt: "2026-12-25T00:00:00.000Z"
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("v1.5.1 Unmasked Role Copy vs Enabled Mask Notice", () => {
  it("returns { visible: true } with zero maintenance message for all 6 sections and all roles when enabled === false", () => {
    const actors: Array<{ label: string; user: PublicUser | null }> = [
      { label: "guest", user: null },
      { label: "pending", user: makeUser({ id: "u-pending", role: "member", status: "pending", displayName: "Pending" }) },
      { label: "approved", user: makeUser({ id: "u-approved", role: "member", status: "approved", displayName: "Approved" }) },
      { label: "admin", user: makeUser({ id: "u-admin", role: "admin", status: "approved", displayName: "Admin" }) },
      { label: "owner", user: makeUser({ id: "owner", role: "owner", status: "approved", displayName: "Owner" }) }
    ];

    const rules = Object.fromEntries(
      VISIBILITY_SECTIONS.map((section) => [
        section,
        {
          section,
          enabled: false,
          displayMode: "notice" as const,
          messageZh: DEFAULT_VISIBILITY_MESSAGES[section].zh,
          messageEn: DEFAULT_VISIBILITY_MESSAGES[section].en,
          allowedRoles: [],
          allowUserIds: [],
          denyUserIds: [],
          updatedAt: "2026-12-25T00:00:00.000Z",
          updatedBy: "owner"
        } satisfies VisibilityRuleRecord
      ])
    ) as unknown as Record<(typeof VISIBILITY_SECTIONS)[number], VisibilityRuleRecord>;

    for (const section of VISIBILITY_SECTIONS) {
      for (const actor of actors) {
        const direct = evaluateSectionVisibility(rules[section], actor.user);
        expect(direct).toEqual({ visible: true });
        expect("messageZh" in direct).toBe(false);
        expect("messageEn" in direct).toBe(false);

        const eff = getEffectiveSectionVisibility(rules, section, actor.user);
        expect(eff).toEqual({ visible: true });
        expect("messageZh" in eff).toBe(false);
        expect("messageEn" in eff).toBe(false);
      }
    }
  });

  it("returns authorized: false (not masked notice) on /api/server-info for pending/guest when unmasked, and masks only when enabled", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const pending = await registerUser(env, "PendingUser", "10.2.0.2");
    const approved = await registerUser(env, "ApprovedUser", "10.2.0.3");
    await approveUser(env, ownerCookie, approved.userId);

    // Configure server address while keeping server_connection mask disabled
    const cfgRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ address: "play.example.test:25565" })
      }),
      env
    );
    expect(cfgRes.status).toBe(200);

    // Under v1.6.0 unified rules, server_connection defaults to enabled notice lock with per-role prompts
    const guestRes = await handleApiRequest(new Request("https://portal.example/api/server-info"), env);
    expect(guestRes.status).toBe(200);
    const guestJson = (await guestRes.json()) as Record<string, unknown>;
    expect(guestJson).toEqual({
      visible: false,
      displayMode: "notice",
      showAuthButtons: true,
      messageZh: "登入並通過審批後即可查看伺服器連線位址",
      messageEn: "Sign in and get approved to view the server address."
    });

    // Pending receives pending-specific approval notice (not generic maintenance copy)
    const pendingRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: pending.cookie } }),
      env
    );
    expect(pendingRes.status).toBe(200);
    const pendingJson = (await pendingRes.json()) as Record<string, unknown>;
    expect(pendingJson).toEqual({
      visible: false,
      displayMode: "notice",
      showAuthButtons: true,
      messageZh: "帳號審批通過後即可查看伺服器連線位址",
      messageEn: "Your account is pending approval. The server address will appear once approved."
    });

    // Approved receives actual server address
    const approvedRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: approved.cookie } }),
      env
    );
    expect(approvedRes.status).toBe(200);
    const approvedJson = (await approvedRes.json()) as { authorized: boolean; address?: string };
    expect(approvedJson.authorized).toBe(true);
    expect(approvedJson.address).toBe("play.example.test:25565");

    // Once mask is enabled, pending receives notice lock copy
    const maskRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/server_connection", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          messageZh: "伺服器連線維護中",
          messageEn: "Server connection under maintenance",
          roleMessages: null,
          allowedRoles: ["admin"]
        })
      }),
      env
    );
    expect(maskRes.status).toBe(200);

    const maskedPendingRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: pending.cookie } }),
      env
    );
    expect(maskedPendingRes.status).toBe(200);
    const maskedPendingJson = (await maskedPendingRes.json()) as {
      visible?: boolean;
      displayMode?: string;
      messageZh?: string;
      address?: string;
    };
    expect(maskedPendingJson.visible).toBe(false);
    expect(maskedPendingJson.displayMode).toBe("notice");
    expect(maskedPendingJson.messageZh).toBe("伺服器連線維護中");
    expect(maskedPendingJson.address).toBeUndefined();
  });
});

describe("v1.5.1 Full View As effectiveUser Simulation on /api/bootstrap", () => {
  it("returns matching effectiveUser for real owner across guest/pending/approved/admin while preserving real owner user", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    // guest
    const guestBoot = await handleApiRequest(
      new Request("https://portal.example/api/bootstrap", {
        headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "guest" }
      }),
      env
    );
    expect(guestBoot.status).toBe(200);
    const guestJson = (await guestBoot.json()) as {
      user: PublicUser;
      previewActive?: { mode: string; label: string };
      effectiveUser?: PublicUser | null;
    };
    expect(guestJson.user.role).toBe("owner");
    expect(guestJson.previewActive?.mode).toBe("guest");
    expect(guestJson.effectiveUser).toBeNull();

    // pending
    const pendingBoot = await handleApiRequest(
      new Request("https://portal.example/api/bootstrap", {
        headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "pending" }
      }),
      env
    );
    const pendingJson = (await pendingBoot.json()) as {
      user: PublicUser;
      previewActive?: { mode: string };
      effectiveUser?: PublicUser | null;
    };
    expect(pendingJson.user.role).toBe("owner");
    expect(pendingJson.previewActive?.mode).toBe("pending");
    expect(pendingJson.effectiveUser?.role).toBe("member");
    expect(pendingJson.effectiveUser?.status).toBe("pending");

    // approved
    const approvedBoot = await handleApiRequest(
      new Request("https://portal.example/api/bootstrap", {
        headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "approved" }
      }),
      env
    );
    const approvedJson = (await approvedBoot.json()) as {
      user: PublicUser;
      previewActive?: { mode: string };
      effectiveUser?: PublicUser | null;
    };
    expect(approvedJson.user.role).toBe("owner");
    expect(approvedJson.previewActive?.mode).toBe("approved");
    expect(approvedJson.effectiveUser?.role).toBe("member");
    expect(approvedJson.effectiveUser?.status).toBe("approved");

    // admin
    const adminBoot = await handleApiRequest(
      new Request("https://portal.example/api/bootstrap", {
        headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "admin" }
      }),
      env
    );
    const adminJson = (await adminBoot.json()) as {
      user: PublicUser;
      previewActive?: { mode: string };
      effectiveUser?: PublicUser | null;
    };
    expect(adminJson.user.role).toBe("owner");
    expect(adminJson.previewActive?.mode).toBe("admin");
    expect(adminJson.effectiveUser?.role).toBe("admin");
    expect(adminJson.effectiveUser?.status).toBe("approved");
  });

  it("ignores spoofed X-Portal-Preview-As header for admin, approved, pending, and guest", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    const pending = await registerUser(env, "SpoofPending", "10.2.0.10");
    const approved = await registerUser(env, "SpoofApproved", "10.2.0.11");
    const admin = await registerUser(env, "SpoofAdmin", "10.2.0.12");
    await approveUser(env, ownerCookie, approved.userId);
    await approveUser(env, ownerCookie, admin.userId);
    await promoteToAdmin(env, ownerCookie, admin.userId);

    for (const cookie of [undefined, pending.cookie, approved.cookie, admin.cookie]) {
      const headers: Record<string, string> = { "X-Portal-Preview-As": "guest" };
      if (cookie) headers.Cookie = cookie;
      const res = await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", { headers }),
        env
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as { previewActive?: unknown; effectiveUser?: unknown };
      expect(json.previewActive).toBeUndefined();
      expect(json.effectiveUser).toBeUndefined();
    }
  });
});

describe("v1.5.1 UI Precision, Drag Handle Sorting & Compliance", () => {
  it("removes misleading maintenance copy from PublicHome empty address state and drives navigation/views via effectiveUser", () => {
    expect(publicHomeSource).not.toContain("連線位址維護中／暫未開放");
    expect(publicHomeSource).toContain("管理員尚未設定主連線位址");

    // App.tsx routes Console visibility and child views through effectiveIsStaff / effectiveUser
    expect(appSource).toContain("const effectiveUser: PublicUser | null = isPreviewing ? previewEffectiveUser : user;");
    expect(appSource).toContain("if (isPreviewing && !effectiveIsStaff && page === \"admin\")");
    expect(appSource).toContain("user={effectiveUser}");
    expect(appSource).toContain("page === \"admin\" && effectiveIsStaff && user");
    expect(appSource).toContain("{effectiveIsStaff && (");
  });

  it("includes dedicated ≡ drag handle with pointer events, Escape cancel, live announcements, and fallback order buttons", () => {
    expect(panelSource).toContain("vis-drag-handle");
    expect(panelSource).toContain("vis-item-sortable-row");
    expect(panelSource).toContain("handleDragHandlePointerDown");
    expect(panelSource).toContain("handleDragHandlePointerMove");
    expect(panelSource).toContain("handleDragHandlePointerUp");
    expect(panelSource).toContain('event.key === "Escape"');
    expect(panelSource).toContain('aria-live="polite"');
    expect(panelSource).toContain("≡");
    expect(panelSource).toContain("置頂");
    expect(panelSource).toContain("上移");
    expect(panelSource).toContain("下移");
  });

  it("updates changelog to v1.6.0 while retaining v1.5.1 and stays zero-CDN / zero-Google-Fonts / zero-Turnstile", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    const v151 = PORTAL_CHANGELOG.find((r) => r.version === "v1.5.1");
    expect(v151).toBeDefined();
    expect(v151!.itemsZh.length).toBeGreaterThanOrEqual(3);
    expect(v151!.itemsEn.length).toBeGreaterThanOrEqual(3);

    expect(indexHtml).not.toContain("fonts.googleapis.com");
    expect(indexHtml).not.toContain("challenges.cloudflare.com");
    expect(indexHtml).not.toContain("cdn.jsdelivr.net");
    expect(indexHtml).not.toContain("unpkg.com");
  });
});
