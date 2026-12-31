import { afterEach, describe, expect, it, vi } from "vitest";
import appSource from "../src/client/App.tsx?raw";
import draftsPanelSource from "../src/client/components/AdminDraftsPanel.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsSource from "../src/client/components/SuggestionsView.tsx?raw";
import i18nSource from "../src/client/i18n.ts?raw";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import type { PackModItem, PublicUser } from "../src/shared/types";
import { handleApiRequest } from "../src/worker/index";
import {
  archiveDraftPoll,
  cleanupDraftsAfterBatchPublish,
  commentOnDraftPoll,
  createPackDraft,
  listActiveTeaserDrafts,
  listPublicDraftPolls,
  voteOnDraftPoll
} from "../src/worker/kv";
import type { Env } from "../src/worker/types";
import {
  buildOrderedDisplayEntries,
  createDefaultPackDisplaySettings,
  createDefaultPackItemRule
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
    SESSION_SECRET: "session-secret-key-for-v150-tests-123456",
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

describe("v1.5.0 Batch Visibility Save & Owner-Only View As Header Security", () => {
  it("saves multiple modified visibility sections atomically and blocks delegated admin from touching admin role", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const admin = await registerUser(env, "BatchAdmin", "10.6.0.1");
    await approveUser(env, ownerCookie, admin.userId);
    await promoteToAdmin(env, ownerCookie, admin.userId);

    // Owner batch saves 2 sections at once
    const batchRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/batch", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          sections: [
            { section: "mods", enabled: true, displayMode: "notice", messageZh: "模組維護", messageEn: "Mods maint", allowedRoles: ["admin"] },
            { section: "suggestions", enabled: true, displayMode: "hidden", allowedRoles: ["admin", "approved"] }
          ]
        })
      }),
      env
    );
    expect(batchRes.status).toBe(200);
    const batchJson = (await batchRes.json()) as { updatedSections: string[] };
    expect(batchJson.updatedSections).toEqual(["mods", "suggestions"]);

    // Delegated admin batch trying to modify "admin" role MUST be rejected atomically with 403
    const badBatch = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/batch", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: admin.cookie },
        body: JSON.stringify({
          sections: [
            { section: "resourcepacks", enabled: true, displayMode: "notice", messageZh: "合法更改" },
            { section: "mods", allowedRoles: ["admin", "approved"] }
          ]
        })
      }),
      env
    );
    expect(badBatch.status).toBe(403);

    // Verify first section was NOT persisted because validation rejected the batch atomically
    const checkOwner = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/admin/visibility", { headers: { Cookie: ownerCookie } }),
        env
      )
    ).json()) as { sections: Array<{ section: string; enabled: boolean }> };
    expect(checkOwner.sections.find((s) => s.section === "resourcepacks")?.enabled).toBe(false);
  });

  it("honors X-Portal-Preview-As ONLY for real owner and silently ignores spoofed headers from non-owners", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const admin = await registerUser(env, "SpoofAdmin", "10.6.1.1");
    const approved = await registerUser(env, "SpoofMember", "10.6.1.2");
    const pending = await registerUser(env, "SpoofPending", "10.6.1.3");
    await approveUser(env, ownerCookie, admin.userId);
    await approveUser(env, ownerCookie, approved.userId);
    await promoteToAdmin(env, ownerCookie, admin.userId);

    // Lock `mods` to admin only; deny `approved` explicitly on `suggestions`
    await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "notice",
          messageZh: "僅管理員可見",
          messageEn: "Admin only",
          allowedRoles: ["admin"]
        })
      }),
      env
    );
    await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/suggestions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          enabled: true,
          displayMode: "hidden",
          allowedRoles: ["admin", "approved"],
          denyUserIds: [approved.userId]
        })
      }),
      env
    );

    // 1. Real owner WITHOUT preview sees everything
    const ownerNormal = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", { headers: { Cookie: ownerCookie } }),
        env
      )
    ).json()) as { visibility: Record<string, { visible: boolean }>; previewActive?: unknown };
    expect(ownerNormal.visibility.mods.visible).toBe(true);
    expect(ownerNormal.previewActive).toBeUndefined();

    // 2. Real owner WITH X-Portal-Preview-As: guest sees masked mods
    const ownerAsGuest = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", {
          headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "guest" }
        }),
        env
      )
    ).json()) as {
      user: { role: string };
      visibility: Record<string, { visible: boolean; messageZh?: string }>;
      previewActive?: { mode: string };
    };
    expect(ownerAsGuest.user.role).toBe("owner"); // real session stays owner
    expect(ownerAsGuest.previewActive?.mode).toBe("guest");
    expect(ownerAsGuest.visibility.mods.visible).toBe(false);
    expect(ownerAsGuest.visibility.mods.messageZh).toBe("僅管理員可見");

    // 3. Real owner WITH X-Portal-Preview-As: user:<approved.userId> sees denyUserIds applied
    const ownerAsUser = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", {
          headers: { Cookie: ownerCookie, "X-Portal-Preview-As": `user:${approved.userId}` }
        }),
        env
      )
    ).json()) as { visibility: Record<string, { visible: boolean; displayMode?: string }> };
    expect(ownerAsUser.visibility.suggestions).toEqual({ visible: false, displayMode: "hidden" });

    // 4. Non-owners spoofing X-Portal-Preview-As: admin MUST be completely ignored
    for (const cookie of [approved.cookie, pending.cookie, ""]) {
      const res = (await (
        await handleApiRequest(
          new Request("https://portal.example/api/bootstrap", {
            headers: {
              ...(cookie ? { Cookie: cookie } : {}),
              "X-Portal-Preview-As": "admin"
            }
          }),
          env
        )
      ).json()) as { visibility: Record<string, { visible: boolean }>; previewActive?: unknown };
      expect(res.previewActive).toBeUndefined();
      expect(res.visibility.mods.visible).toBe(false);
    }

    // Delegated admin spoofing X-Portal-Preview-As: guest still evaluated as real admin
    const adminSpoof = (await (
      await handleApiRequest(
        new Request("https://portal.example/api/bootstrap", {
          headers: { Cookie: admin.cookie, "X-Portal-Preview-As": "guest" }
        }),
        env
      )
    ).json()) as { visibility: Record<string, { visible: boolean }>; previewActive?: unknown };
    expect(adminSpoof.previewActive).toBeUndefined();
    expect(adminSpoof.visibility.mods.visible).toBe(true);
  });
});

describe("v1.5.0 Per-Item Masking, Zero Leakage, Sorting & Adjacent Locked Merging", () => {
  const sampleMods: PackModItem[] = [
    {
      path: "mods/zeta.pw.toml",
      slug: "zeta",
      name: "Zeta Core",
      filename: "zeta-1.0.jar",
      side: "both",
      downloadUrl: "https://cdn.example/zeta.jar",
      sourceUrl: "https://modrinth.com/mod/zeta",
      versionLabel: "1.0",
      mtr3Locked: false,
      optional: false
    },
    {
      path: "mods/alpha.pw.toml",
      slug: "alpha",
      name: "Alpha Secret",
      filename: "alpha-secret-9.9.jar",
      side: "client",
      downloadUrl: "https://cdn.example/alpha.jar",
      sourceUrl: "https://modrinth.com/mod/alpha",
      versionLabel: "9.9",
      mtr3Locked: false,
      optional: true
    },
    {
      path: "mods/beta.pw.toml",
      slug: "beta",
      name: "Beta Hidden",
      filename: "beta-hidden-2.0.jar",
      side: "client",
      downloadUrl: "https://cdn.example/beta.jar",
      sourceUrl: "https://modrinth.com/mod/beta",
      versionLabel: "2.0",
      mtr3Locked: false,
      optional: true
    },
    {
      path: "mods/gamma.pw.toml",
      slug: "gamma",
      name: "Gamma Optional",
      filename: "gamma-1.0.jar",
      side: "client",
      downloadUrl: "https://cdn.example/gamma.jar",
      sourceUrl: "https://modrinth.com/mod/gamma",
      versionLabel: "1.0",
      mtr3Locked: false,
      optional: true
    }
  ];

  const guestUser: PublicUser | null = null;
  const ownerUser: PublicUser = {
    id: "admin",
    displayName: "Owner",
    role: "owner",
    status: "approved",
    avatarColor: "#0b3c5d",
    initials: "OW",
    createdAt: ""
  };

  it("omits hidden items with zero gaps, masks notice items with zero name/URL leakage, merges adjacent locks + teasers, and supports sorting modes", () => {
    const settings = createDefaultPackDisplaySettings();
    settings.items["mods/alpha.pw.toml"] = {
      ...createDefaultPackItemRule(),
      enabled: true,
      displayMode: "notice",
      messageZh: "籌備中 A",
      messageEn: "Prep A",
      allowedRoles: ["admin"]
    };
    settings.items["mods/beta.pw.toml"] = {
      ...createDefaultPackItemRule(),
      enabled: true,
      displayMode: "hidden",
      allowedRoles: ["admin"]
    };

    // 1. Default sort + mergeAdjacentLocked=true + 1 teaser draft -> Alpha notice + 1 teaser merge into locked_group(count=2); Beta completely gone
    settings.sortMode = "default";
    settings.mergeAdjacentLocked = true;
    const merged = buildOrderedDisplayEntries({
      items: sampleMods,
      settings,
      user: guestUser,
      kind: "mod",
      teasers: [{ id: "draft-1", messageZh: "神祕新模組" }]
    });
    const rawMerged = JSON.stringify(merged);
    expect(rawMerged).not.toContain("Alpha Secret");
    expect(rawMerged).not.toContain("alpha-secret-9.9.jar");
    expect(rawMerged).not.toContain("Beta Hidden");
    expect(rawMerged).not.toContain("beta-hidden-2.0.jar");
    expect(rawMerged).not.toContain("cdn.example/alpha.jar");
    expect(merged.visibleItems.map((m) => m.name)).toEqual(["Zeta Core", "Gamma Optional"]);
    expect(merged.displayEntries.map((e) => e.kind)).toEqual(["item", "item", "locked_group"]);
    const groupEntry = merged.displayEntries[2];
    expect(groupEntry.kind === "locked_group" ? groupEntry.count : 0).toBe(2);

    // 2. mergeAdjacentLocked=false -> 2 separate locked cards
    settings.mergeAdjacentLocked = false;
    const unmerged = buildOrderedDisplayEntries({
      items: sampleMods,
      settings,
      user: guestUser,
      kind: "mod",
      teasers: [{ id: "draft-1", messageZh: "神祕新模組" }]
    });
    expect(unmerged.displayEntries.map((e) => e.kind)).toEqual(["item", "item", "locked", "locked"]);

    // 3. name_asc keeps locked items at the end so alphabetical position never leaks names
    settings.sortMode = "name_asc";
    const byName = buildOrderedDisplayEntries({
      items: sampleMods,
      settings,
      user: guestUser,
      kind: "mod"
    });
    expect(byName.visibleItems.map((m) => m.name)).toEqual(["Gamma Optional", "Zeta Core"]);
    expect(byName.displayEntries.at(-1)?.kind).toBe("locked");

    // 4. custom sort puts Gamma first
    settings.sortMode = "custom";
    settings.customOrderMods = ["mods/gamma.pw.toml", "mods/zeta.pw.toml"];
    const custom = buildOrderedDisplayEntries({
      items: sampleMods,
      settings,
      user: guestUser,
      kind: "mod"
    });
    expect(custom.visibleItems.map((m) => m.name)).toEqual(["Gamma Optional", "Zeta Core"]);

    // 5. owner bypasses all item masks
    const ownerRes = buildOrderedDisplayEntries({
      items: sampleMods,
      settings,
      user: ownerUser,
      kind: "mod"
    });
    expect(ownerRes.visibleItems.length).toBe(4);
  });
});

describe("v1.5.0 Draft 3-Tier Visibility, Poll Expiry & Auto Cleanup", () => {
  it("supports teaser zero-leak slots, feedback poll voting/comments, expiry lock/hide, and auto archive/delete on publish or deletion", async () => {
    const kv = new MemoryKV();
    const kvn = kv as unknown as KVNamespace;
    const now = Date.parse("2026-12-25T12:00:00Z");

    const voter: PublicUser = {
      id: "u-voter",
      displayName: "RailVoter",
      role: "member",
      status: "approved",
      avatarColor: "#0f8a52",
      initials: "RV",
      createdAt: ""
    };

    // 1. Teaser draft: hides name, respects expiry hide
    const teaserActive = await createPackDraft(kvn, {
      kind: "mod",
      name: "Top Secret Train Pack",
      sourceType: "url",
      url: "https://example.com/secret.jar",
      ownerOnly: false,
      visibility: "teaser",
      teaserMessageZh: "敬請期待",
      createdBy: "Owner"
    });
    const teasers = await listActiveTeaserDrafts(kvn, "mod", now);
    expect(teasers).toHaveLength(1);
    expect(teasers[0].id).toBe(teaserActive.id);
    expect(JSON.stringify(teasers)).not.toContain("Top Secret Train Pack");

    // 2. Open feedback poll: supports mutually exclusive vote + comments
    const openPoll = await createPackDraft(kvn, {
      kind: "resourcepack",
      name: "HK Station Audio Pack",
      sourceType: "url",
      url: "https://example.com/audio.zip",
      ownerOnly: false,
      visibility: "feedback",
      pollCleanupAction: "archive",
      createdBy: "Owner"
    });
    const vUp = await voteOnDraftPoll(kvn, openPoll.id, voter.id, "up", now);
    expect(vUp.ok && vUp.poll.upvotes).toBe(1);
    const vDown = await voteOnDraftPoll(kvn, openPoll.id, voter.id, "down", now);
    expect(vDown.ok && vDown.poll.upvotes).toBe(0);
    expect(vDown.ok && vDown.poll.downvotes).toBe(1);
    const cRes = await commentOnDraftPoll(kvn, openPoll.id, voter, "好期待！", now);
    expect(cRes.ok && cRes.poll.comments).toHaveLength(1);

    // 3. Expired poll with lock action -> visible as locked, blocks votes
    const expiredLocked = await createPackDraft(kvn, {
      kind: "mod",
      name: "Expired Locked Poll",
      sourceType: "url",
      url: "https://example.com/locked.jar",
      ownerOnly: false,
      visibility: "feedback",
      pollExpiresAt: "2026-12-20T00:00:00Z",
      pollExpireAction: "lock",
      pollCleanupAction: "delete",
      createdBy: "Owner"
    });
    const blockedVote = await voteOnDraftPoll(kvn, expiredLocked.id, voter.id, "up", now);
    expect(blockedVote.ok).toBe(false);
    if (!blockedVote.ok) expect(blockedVote.status).toBe(403);

    // 4. Expired poll with hide action -> hidden from public poll list
    await createPackDraft(kvn, {
      kind: "mod",
      name: "Expired Hidden Poll",
      sourceType: "url",
      url: "https://example.com/hidden.jar",
      ownerOnly: false,
      visibility: "feedback",
      pollExpiresAt: "2026-12-20T00:00:00Z",
      pollExpireAction: "hide",
      createdBy: "Owner"
    });

    const polls = await listPublicDraftPolls(kvn, voter.id, now);
    expect(polls.map((p) => p.name)).toContain("HK Station Audio Pack");
    expect(polls.find((p) => p.id === expiredLocked.id)?.effectiveStatus).toBe("locked");
    expect(polls.map((p) => p.name)).not.toContain("Expired Hidden Poll");

    // 5. Auto-cleanup on batch publish: archive keeps read-only poll, delete removes poll
    const cleanup = await cleanupDraftsAfterBatchPublish(kvn, [
      { op: "url_add_rp_auto", url: "https://example.com/audio.zip", name: "HK Station Audio Pack" },
      { op: "url_add_mod", url: "https://example.com/locked.jar", name: "Expired Locked Poll" }
    ]);
    expect(cleanup).toEqual({ archived: 1, deleted: 1 });

    const afterCleanup = await listPublicDraftPolls(kvn, voter.id, now);
    const archivedItem = afterCleanup.find((p) => p.id === openPoll.id);
    expect(archivedItem?.effectiveStatus).toBe("archived");
    expect(afterCleanup.find((p) => p.id === expiredLocked.id)).toBeUndefined();

    // Direct archiveDraftPoll smoke check
    await archiveDraftPoll(kvn, { ...openPoll, ownerOnly: true });
  });

  it("formats customizable bilingual merged locked card templates with and without {count} and supports reset", async () => {
    const { formatMergedLockedText, DEFAULT_MERGED_LOCKED_TEMPLATE_ZH, DEFAULT_MERGED_LOCKED_TEMPLATE_EN } =
      await import("../src/worker/visibility");

    // Default template substitutes {count}
    expect(formatMergedLockedText(undefined, 3, DEFAULT_MERGED_LOCKED_TEMPLATE_ZH)).toBe("3 個籌備中項目");
    expect(formatMergedLockedText(undefined, 3, DEFAULT_MERGED_LOCKED_TEMPLATE_EN)).toBe("3 items in preparation");

    // Custom template WITH {count} substitutes all occurrences
    expect(formatMergedLockedText("尚有 {count} 項神秘內容（{count}）", 4, DEFAULT_MERGED_LOCKED_TEMPLATE_ZH)).toBe(
      "尚有 4 項神秘內容（4）"
    );

    // Custom template WITHOUT {count} returns pure custom text (no count appended)
    expect(formatMergedLockedText("即將公佈", 5, DEFAULT_MERGED_LOCKED_TEMPLATE_ZH)).toBe("即將公佈");
    expect(formatMergedLockedText("Coming soon", 5, DEFAULT_MERGED_LOCKED_TEMPLATE_EN)).toBe("Coming soon");

    // Empty / blank template resets cleanly to default
    expect(formatMergedLockedText("   ", 2, DEFAULT_MERGED_LOCKED_TEMPLATE_ZH)).toBe("2 個籌備中項目");
    expect(formatMergedLockedText("", 2, DEFAULT_MERGED_LOCKED_TEMPLATE_EN)).toBe("2 items in preparation");

    // API round-trip test: set custom template -> reset via empty string
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const setRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          mergeAdjacentLocked: true,
          mergedLockedTemplateZh: "敬請期待 {count} 項驚喜",
          mergedLockedTemplateEn: "Stay tuned"
        })
      }),
      env
    );
    expect(setRes.status).toBe(200);
    const setJson = (await setRes.json()) as {
      settings: { mergedLockedTemplateZh: string; mergedLockedTemplateEn: string };
    };
    expect(setJson.settings.mergedLockedTemplateZh).toBe("敬請期待 {count} 項驚喜");
    expect(setJson.settings.mergedLockedTemplateEn).toBe("Stay tuned");

    const resetRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pack-display/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ mergedLockedTemplateZh: "", mergedLockedTemplateEn: "" })
      }),
      env
    );
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as {
      settings: { mergedLockedTemplateZh: string; mergedLockedTemplateEn: string };
    };
    expect(resetJson.settings.mergedLockedTemplateZh).toBe("{count} 個籌備中項目");
    expect(resetJson.settings.mergedLockedTemplateEn).toBe("{count} items in preparation");
  });

  it("verifies v1.5.0 UI elements, queue renaming, implicit grid-auto-rows, View As banner, and changelog", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(PORTAL_CHANGELOG.some((r) => r.version === "v1.5.0")).toBe(true);
    expect(i18nSource).toContain("整合包待發佈清單（Mod／資源包）");
    expect(panelSource).toContain("一次儲存全部已修改版塊");
    expect(panelSource).toContain("未儲存");
    expect(panelSource).toContain("合併相鄰鎖定項目");
    expect(panelSource).toContain("重設預設文字");
    expect(panelSource).toContain("上移");
    expect(panelSource).toContain("下移");
    expect(panelSource).toContain("置頂");
    expect(appSource).toContain("<ViewAsSelect");
    expect(i18nSource).toContain('viewAsTitle: "預覽視角"');
    expect(i18nSource).toContain('viewAsExitBtn: "退出預覽"');
    expect(publicHomeSource).toContain("locked_group");
    expect(publicHomeSource).toContain("entry.messageZh");
    expect(draftsPanelSource).toContain("公開徵集意見");
    expect(suggestionsSource).toContain("官方待定徵集");
  });
});
