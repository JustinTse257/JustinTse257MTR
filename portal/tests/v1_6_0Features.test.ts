import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";

const adminDashboardSource = readAdminDashboardSource();
import {
  analyzeQueueCollisions,
  applyBatchDefaultsToQueue,
  type BatchUploadRow
} from "../src/client/batchUploadHelpers";
import {
  suggestModCategoryId,
  suggestResourcePackCategoryId
} from "../src/client/zipInspect";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import type { PackModItem, PackResourcePackItem, PublicUser } from "../src/shared/types";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";
import {
  buildOrderedDisplayEntries,
  createDefaultPackDisplaySettings,
  createDefaultPackItemRule,
  createDefaultVisibilityRules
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
    SESSION_SECRET: "session-secret-key-for-v160-tests-123456",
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
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.6.0.1" },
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

describe("v1.6.0 Unified Visibility Defaults & Single Source of Truth", () => {
  it("sets server_connection safe default (enabled notice, admin+approved, guest/pending roleMessages) and exposes install_sync to guests", async () => {
    const defaults = createDefaultVisibilityRules();
    expect(defaults.server_connection.enabled).toBe(true);
    expect(defaults.server_connection.displayMode).toBe("notice");
    expect(defaults.server_connection.allowedRoles).toEqual(["admin", "approved"]);
    expect(defaults.server_connection.roleMessages?.guest?.messageZh).toContain("登入並通過審批");
    expect(defaults.server_connection.roleMessages?.pending?.messageZh).toContain("帳號審批通過");
    expect(defaults.install_sync.enabled).toBe(false);

    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const pending = await registerUser(env, "PendingV160", "10.6.0.2");
    const approved = await registerUser(env, "ApprovedV160", "10.6.0.3");
    await approveUser(env, ownerCookie, approved.userId);

    // Configure server address
    const srvSet = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ address: "mtr.example.test:25565" })
      }),
      env
    );
    expect(srvSet.status).toBe(200);

    // Guest sees install commands immediately when install_sync is unmasked
    const guestBoot = await handleApiRequest(new Request("https://portal.example/api/bootstrap"), env);
    expect(guestBoot.status).toBe(200);
    const bootJson = (await guestBoot.json()) as {
      config: { macInstallCmd: string; winInstallCmd: string };
    };
    expect(bootJson.config.macInstallCmd).toContain("install-mac.sh");
    expect(bootJson.config.winInstallCmd).toContain("install-win.ps1");

    // Default server_connection blocks guest and pending with per-role prompts
    const guestSrv = (await (
      await handleApiRequest(new Request("https://portal.example/api/server-info"), env)
    ).json()) as { visible?: boolean; messageZh?: string; address?: string };
    expect(guestSrv.visible).toBe(false);
    expect(guestSrv.messageZh).toContain("登入並通過審批");
    expect(guestSrv.address).toBeUndefined();

    const pendingSrv = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/server-info", { headers: { Cookie: pending.cookie } }),
        env
      )
    ).json()) as { visible?: boolean; messageZh?: string; address?: string };
    expect(pendingSrv.visible).toBe(false);
    expect(pendingSrv.messageZh).toContain("帳號審批通過");
    expect(pendingSrv.address).toBeUndefined();

    // Approved member receives real server address
    const approvedSrv = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/server-info", { headers: { Cookie: approved.cookie } }),
        env
      )
    ).json()) as { authorized?: boolean; address?: string };
    expect(approvedSrv.authorized).toBe(true);
    expect(approvedSrv.address).toBe("mtr.example.test:25565");

    // Turning OFF server_connection masking exposes server IP directly to guests (single source of truth)
    const disableMask = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/server_connection", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ enabled: false })
      }),
      env
    );
    expect(disableMask.status).toBe(200);

    const publicGuestSrv = (await (
      await handleApiRequest(new Request("https://portal.example/api/server-info"), env)
    ).json()) as { authorized?: boolean; address?: string };
    expect(publicGuestSrv.authorized).toBe(true);
    expect(publicGuestSrv.address).toBe("mtr.example.test:25565");
  });
});

describe("v1.6.0 Category Auto-Detection, Custom CRUD & Category Grouping", () => {
  it("auto-suggests categories for .jar mods and .zip resource packs", () => {
    expect(suggestModCategoryId({ modId: "mtr-addon", dependsKeys: ["mtr"] })).toBe("mtr-core");
    expect(suggestModCategoryId({ modId: "fabric-api", modMenuBadges: ["library"] })).toBe("library");
    expect(suggestModCategoryId({ modId: "sodium", modrinthCategories: ["optimization"] })).toBe("performance");
    expect(suggestModCategoryId({ modId: "custom-hud", environment: "client" })).toBe("utility");

    expect(suggestResourcePackCategoryId({ mtrResourceKeys: ["vehicles"] })).toBe("mtr-vehicles");
    expect(suggestResourcePackCategoryId({ mtrResourceKeys: ["signs", "objects"] })).toBe("mtr-decor");
    expect(suggestResourcePackCategoryId({ mtrResourceKeys: ["rails"] })).toBe("mtr-decor");
    expect(suggestResourcePackCategoryId({ mtrResourceKeys: ["lifts"] })).toBe("mtr-decor");
    expect(suggestResourcePackCategoryId({ name: "Cozy Sounds" })).toBe("general-pack");
  });

  it("supports custom category CRUD/reordering and clears deleted category references", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    const saveRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          sortMode: "category",
          categories: [
            { id: "signals", nameZh: "號誌系統", nameEn: "Signaling", order: 0 },
            { id: "audio", nameZh: "報站音效", nameEn: "Audio", order: 1 }
          ],
          itemCategories: {
            "mods/sig.pw.toml": "signals",
            "mods/snd.pw.toml": "audio"
          }
        })
      }),
      env
    );
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as { settings: { sortMode: string; categories: Array<{ id: string; order: number }> } };
    expect(saved.settings.sortMode).toBe("category");
    expect(saved.settings.categories.map((c) => c.id)).toEqual(["signals", "audio"]);

    // Delete "audio" -> itemCategories entry for mods/snd.pw.toml is automatically dropped
    const delRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          categories: [{ id: "signals", nameZh: "號誌與電力", nameEn: "Signaling & Power", order: 0 }]
        })
      }),
      env
    );
    expect(delRes.status).toBe(200);
    const rawStored = JSON.parse((await kv.get("portal:pack_display:v1")) || "{}") as {
      categories: Array<{ id: string; nameZh: string }>;
      itemCategories: Record<string, string>;
    };
    expect(rawStored.categories).toEqual([
      { id: "signals", nameZh: "號誌與電力", nameEn: "Signaling & Power", order: 0 }
    ]);
    expect(rawStored.itemCategories).toEqual({ "mods/sig.pw.toml": "signals" });
  });

  it("groups visible items by category without empty headers, puts uncategorized last, and keeps locked items opaque at tail", () => {
    const mods: PackModItem[] = [
      {
        path: "mods/sodium.pw.toml",
        slug: "sodium",
        name: "Sodium",
        filename: "sodium.jar",
        side: "client",
        downloadUrl: "https://example/s.jar",
        sourceUrl: "https://example/s",
        versionLabel: "0.4.10",
        mtr3Locked: false
      },
      {
        path: "mods/secret-mtr.pw.toml",
        slug: "secret-mtr",
        name: "TopSecretMTR",
        filename: "secret.jar",
        side: "both",
        downloadUrl: "https://example/secret.jar",
        sourceUrl: "https://example/secret",
        versionLabel: "1.0.0",
        mtr3Locked: false
      },
      {
        path: "mods/misc.pw.toml",
        slug: "misc",
        name: "MiscTool",
        filename: "misc.jar",
        side: "client",
        downloadUrl: "https://example/m.jar",
        sourceUrl: "https://example/m",
        versionLabel: "1.0.0",
        mtr3Locked: false
      }
    ];

    const settings = createDefaultPackDisplaySettings();
    settings.sortMode = "category";
    settings.itemCategories = {
      "mods/sodium.pw.toml": "performance",
      "mods/secret-mtr.pw.toml": "mtr-core"
    };
    settings.items = {
      "mods/secret-mtr.pw.toml": {
        ...createDefaultPackItemRule(),
        enabled: true,
        displayMode: "notice",
        allowedRoles: ["admin"]
      }
    };

    const guestBuilt = buildOrderedDisplayEntries({
      items: mods,
      settings,
      user: makeFakeUser("u1", "member", "approved"),
      kind: "mod"
    });

    // "mtr-core" has only a locked item, so no empty header leaks its category!
    const headers = guestBuilt.displayEntries.filter((e) => e.kind === "category_header");
    expect(headers.map((h) => h.categoryId)).toEqual(["performance", "__uncategorized__"]);
    const lastEntry = guestBuilt.displayEntries[guestBuilt.displayEntries.length - 1];
    expect(lastEntry.kind).toBe("locked");
    expect(JSON.stringify(guestBuilt.displayEntries)).not.toContain("TopSecretMTR");
    expect(JSON.stringify(guestBuilt.displayEntries)).not.toContain("secret-mtr");
  });
});

describe("v1.6.0 Batch Upload Helpers & Modrinth Batch SHA-512 Lookup", () => {
  it("applies type-isolated defaults while preserving manually edited rows unless forced", () => {
    const modRow: BatchUploadRow = {
      id: "r1",
      file: new File(["a"], "mod-a.jar"),
      kind: "mod",
      inspect: {
        ok: true,
        kind: "mod",
        fileName: "mod-a.jar",
        fileSize: 100,
        exceedsDirectLimit: false,
        modId: "mod_a",
        name: "Mod A",
        version: "1.0",
        description: "",
        mc1194Compat: "compatible"
      },
      sha512: "a".repeat(128),
      jarSide: "client",
      jarInstallMode: "auto",
      rpMode: "auto",
      isOptional: false,
      optDefault: true,
      optDesc: "",
      asDraft: false,
      draftOwnerOnly: false,
      categoryId: "utility",
      touchedFields: { jarSide: true },
      conflictAction: "overwrite",
      status: "ready"
    };

    const rpRow: BatchUploadRow = {
      id: "r2",
      file: new File(["b"], "pack-b.zip"),
      kind: "resourcepack",
      inspect: {
        ok: true,
        kind: "resourcepack",
        fileName: "pack-b.zip",
        fileSize: 200,
        exceedsDirectLimit: false,
        name: "Pack B",
        description: "",
        isPackFormat13: true
      },
      sha512: "b".repeat(128),
      jarSide: "client",
      jarInstallMode: "auto",
      rpMode: "auto",
      isOptional: false,
      optDefault: true,
      optDesc: "",
      asDraft: false,
      draftOwnerOnly: false,
      categoryId: "general-pack",
      touchedFields: {},
      conflictAction: "overwrite",
      status: "ready"
    };

    const defaults = {
      jarSide: "both" as const,
      jarInstallMode: "direct" as const,
      rpMode: "optional" as const,
      isOptional: true,
      optDefault: false,
      optDesc: "desc",
      asDraft: true,
      draftOwnerOnly: false,
      categoryId: "mtr-core"
    };

    // Non-forced: preserves touched jarSide on modRow, isolates rpMode from modRow and jar fields from rpRow
    const gentle = applyBatchDefaultsToQueue([modRow, rpRow], defaults, false);
    expect(gentle[0].jarSide).toBe("client"); // preserved manual edit
    expect(gentle[0].jarInstallMode).toBe("direct"); // applied
    expect(gentle[0].rpMode).toBe("auto"); // untouched (type-isolated)
    expect(gentle[0].asDraft).toBe(true); // common field applied

    expect(gentle[1].rpMode).toBe("optional"); // applied
    expect(gentle[1].jarSide).toBe("client"); // untouched (type-isolated)
    expect(gentle[1].jarInstallMode).toBe("auto"); // untouched (type-isolated)
    expect(gentle[1].asDraft).toBe(true); // common field applied

    // Forced: overrides manual jarSide on modRow
    const forced = applyBatchDefaultsToQueue([modRow, rpRow], defaults, true);
    expect(forced[0].jarSide).toBe("both");
    expect(forced[0].touchedFields.jarSide).toBeUndefined();
  });

  it("detects existing pack collisions and blocks internal duplicate Mod IDs", () => {
    const existingMods: PackModItem[] = [
      {
        path: "mods/sodium.pw.toml",
        slug: "sodium",
        name: "Sodium",
        filename: "sodium-0.4.10.jar",
        side: "client",
        downloadUrl: "https://example/s.jar",
        sourceUrl: "https://example/s",
        hash: "f".repeat(128),
        hashFormat: "sha512",
        versionLabel: "0.4.10",
        mtr3Locked: false
      }
    ];
    const existingRps: PackResourcePackItem[] = [];

    const makeModRow = (id: string, modId: string, filename: string, sha512: string): BatchUploadRow => ({
      id,
      file: new File(["x"], filename),
      kind: "mod",
      inspect: {
        ok: true,
        kind: "mod",
        fileName: filename,
        fileSize: 100,
        exceedsDirectLimit: false,
        modId,
        name: modId,
        version: "1.0",
        description: "",
        mc1194Compat: "compatible"
      },
      sha512,
      jarSide: "client",
      jarInstallMode: "auto",
      rpMode: "auto",
      isOptional: false,
      optDefault: true,
      optDesc: "",
      asDraft: false,
      draftOwnerOnly: false,
      categoryId: "",
      touchedFields: {},
      conflictAction: "overwrite",
      status: "ready"
    });

    const analyzed = analyzeQueueCollisions(
      [
        makeModRow("1", "sodium", "other.jar", "f".repeat(128)),
        makeModRow("2", "dupmod", "dup-1.jar", "1".repeat(128)),
        makeModRow("3", "dupmod", "dup-2.jar", "2".repeat(128))
      ],
      existingMods,
      existingRps,
      []
    );

    expect(analyzed.hasInternalDuplicates).toBe(true);
    expect(analyzed.rows[0].existingMatch?.reason).toBe("sha512");
    expect(analyzed.rows[1].duplicateInQueue).toBe(true);
    expect(analyzed.rows[2].duplicateInQueue).toBe(true);
  });

  it("proxies batch SHA-512 lookups through official POST https://api.modrinth.com/v2/version_files", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const testHash = "a".repeat(128);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.modrinth.com/v2/version_files") {
        return new Response(
          JSON.stringify({
            [testHash]: {
              id: "ver123",
              project_id: "proj123",
              version_number: "1.2.3",
              game_versions: ["1.19.4"],
              files: [{ url: "https://cdn.modrinth.com/test.jar", filename: "test.jar", primary: true }]
            }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.startsWith("https://api.modrinth.com/v2/projects?ids=")) {
        return new Response(
          JSON.stringify([
            { id: "proj123", title: "Demo Mod", slug: "demo-mod", categories: ["library"], project_type: "mod" }
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("unexpected", { status: 404 });
    });

    const res = await handleApiRequest(
      new Request("https://portal.example/api/admin/modrinth-lookup-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ hashes: [testHash, "invalid-hash"] })
      }),
      env
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      matches: Record<string, { projectTitle: string; versionNumber: string; categories: string[] }>;
    };
    expect(json.matches[testHash]?.projectTitle).toBe("Demo Mod");
    expect(json.matches[testHash]?.versionNumber).toBe("1.2.3");
    expect(json.matches[testHash]?.categories).toEqual(["library"]);
    expect(fetchSpy).toHaveBeenCalled();
  });
});

describe("v1.6.0 UI Consolidation & Compliance", () => {
  it("verifies 3-tab add card, Android-compatible multiple file input, unified inventory panel, IP warning, and v1.6.0 changelog", () => {
    expect(publicHomeSource).not.toContain("install-gate");
    expect(publicHomeSource).toContain("item-category-header");
    expect(publicHomeSource).toContain("isPreviewing");

    expect(panelSource).toContain("關閉遮蓋將向訪客公開伺服器 IP");
    expect(panelSource).toContain("管理類別");
    expect(panelSource).toContain('value="category"');

    expect(adminDashboardSource).toContain("add-tablist");
    expect(adminDashboardSource).toContain("本地批量上傳");
    expect(adminDashboardSource).toContain("外部連結／大檔拉取");
    expect(adminDashboardSource).toContain('id="batch-upload-files"');
    expect(adminDashboardSource).toContain('mode="items_only"');
    expect(adminDashboardSource).toContain('mode="sections_only"');
    expect(adminDashboardSource).not.toContain("連線位址維護中／暫未開放");
    expect(adminDashboardSource).not.toContain("現有資源包與模組管理");
    expect(adminDashboardSource).not.toMatch(/id="batch-upload-files"[\s\S]{0,120}\baccept=/);

    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(PORTAL_CHANGELOG.some((r) => r.version === "v1.6.0")).toBe(true);
    expect(indexHtml).not.toContain("fonts.googleapis.com");
    expect(indexHtml).not.toContain("challenges.cloudflare.com");
    expect(indexHtml).not.toContain("cdn.jsdelivr.net");
  });
});
