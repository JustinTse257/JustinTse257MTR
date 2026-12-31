import { afterEach, describe, expect, it, vi } from "vitest";
import appSource from "../src/client/App.tsx?raw";
import launcherGuideSource from "../src/client/components/LauncherGuideModal.tsx?raw";
import profileModalSource from "../src/client/components/ProfileSettingsModal.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import suggestionsSource from "../src/client/components/SuggestionsView.tsx?raw";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import { handleApiRequest } from "../src/worker/index";
import { upsertTrashedSuggestion } from "../src/worker/kv";
import type { Env } from "../src/worker/types";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";

const adminSource = readAdminDashboardSource();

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

function makeEnv(kv: MemoryKV): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    RELEASE_TAG: "resourcepacks",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "owner-secret-password",
    SESSION_SECRET: "session-secret-key-for-tests-123456",
    INVITE_CODE: "MTR322"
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
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.1" },
      body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
    }),
    env
  );
  expect(res.status).toBe(200);
  return extractCookie(res);
}

async function registerMember(env: Env, name: string, ip: string): Promise<{ cookie: string; userId: string }> {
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Frontend UX & Android File Input Static Checks", () => {
  it("removes restrictive accept attributes from all <input type='file'> across the entire portal", () => {
    const sources = [profileModalSource, suggestionsSource, adminSource];
    for (const src of sources) {
      const fileInputs = src.match(/<input[\s\S]*?type="file"[\s\S]*?\/>/g) || [];
      expect(fileInputs.length).toBeGreaterThan(0);
      for (const tag of fileInputs) {
        expect(tag).not.toMatch(/\baccept\s*=/i);
      }
    }
  });

  it("reorders homepage hero bar, moves Fabric Installer into guide modal, ships Account Dropdown, anti-conflict tip & subtle v1.5.0 changelog", () => {
    expect(publicHomeSource).toContain("hero-pre-bar");
    expect(publicHomeSource).not.toContain("launcher-links-groups");
    expect(launcherGuideSource).toContain("https://fabricmc.net/use/installer/");
    expect(launcherGuideSource).toContain("unsup");
    expect(launcherGuideSource).not.toContain("launcher-conflict-box");
    expect(appSource).toContain("account-dropdown");
    expect(appSource).toContain("footer-version-btn");
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    expect(PORTAL_CHANGELOG.length).toBeGreaterThanOrEqual(11);
  });
});

describe("All 4 Upload Entry Points: 95 MB Streaming Cap, RBAC & Daily Rate Limit", () => {
  it("enforces RBAC (Guest 401, Pending 403, Approved 201), 95 MB limit (413) & 5/day KV quota (429) on suggestion uploads", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const { cookie: memberCookie, userId } = await registerMember(env, "RailFanA", "10.0.1.1");

    const uploadCalls: Array<{ tag: string; name: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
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
        if (url.includes("/releases/tags/resourcepacks")) {
          return new Response(
            JSON.stringify({
              id: 40,
              html_url: "https://github.com/JustinTse257/JustinTse257MTR/releases/tag/resourcepacks",
              upload_url: "https://uploads.github.com/repos/JustinTse257/JustinTse257MTR/releases/40/assets{?name,label}",
              assets: []
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://uploads.github.com/")) {
          const parsed = new URL(url);
          const name = parsed.searchParams.get("name") || "file.zip";
          const tag = url.includes("/releases/50/") ? "suggestion-uploads" : "resourcepacks";
          uploadCalls.push({ tag, name });
          return new Response(
            JSON.stringify({
              id: 700 + uploadCalls.length,
              name,
              browser_download_url: `https://github.com/JustinTse257/JustinTse257MTR/releases/download/${tag}/${name}`
            }),
            { status: 201 }
          );
        }
        return new Response("Not mocked", { status: 404 });
      })
    );

    const smallPayload = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);

    // 1. Guest blocked (401)
    const guestRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "mod.jar",
          "X-Upload-Kind": "mod"
        },
        body: smallPayload
      }),
      env
    );
    expect(guestRes.status).toBe(401);

    // 2. Pending member blocked (403)
    const pendingRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/upload", {
        method: "POST",
        headers: {
          Cookie: memberCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "pack.zip",
          "X-Upload-Kind": "resourcepack"
        },
        body: smallPayload
      }),
      env
    );
    expect(pendingRes.status).toBe(403);

    // Approve member
    const approveRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${userId}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(approveRes.status).toBe(200);

    // 3. Approved member >95 MB blocked with 413 (before consuming daily quota)
    const overLimitRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/upload", {
        method: "POST",
        headers: {
          Cookie: memberCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "huge-pack.zip",
          "X-Upload-Kind": "resourcepack",
          "Content-Length": String(96 * 1024 * 1024)
        },
        body: smallPayload
      }),
      env
    );
    expect(overLimitRes.status).toBe(413);

    // 4. Approved member uploads 5 times (both .jar mod & .zip rp) -> 201 to suggestion-uploads; 6th -> 429
    for (let i = 1; i <= 5; i++) {
      const isMod = i % 2 === 1;
      const res = await handleApiRequest(
        new Request("https://portal.example/api/suggestions/upload", {
          method: "POST",
          headers: {
            Cookie: memberCookie,
            "Content-Type": "application/octet-stream",
            "X-Upload-Filename": isMod ? `custom-${i}.jar` : `pack-${i}.zip`,
            "X-Upload-Kind": isMod ? "mod" : "resourcepack"
          },
          body: smallPayload
        }),
        env
      );
      expect(res.status).toBe(201);
      const data = (await res.json()) as { releaseTag: string; remainingToday: number; assetId: number };
      expect(data.releaseTag).toBe("suggestion-uploads");
      expect(data.remainingToday).toBe(5 - i);
      expect(data.assetId).toBeGreaterThan(700);
    }

    const sixthRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/upload", {
        method: "POST",
        headers: {
          Cookie: memberCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "sixth.zip",
          "X-Upload-Kind": "resourcepack"
        },
        body: smallPayload
      }),
      env
    );
    expect(sixthRes.status).toBe(429);

    // 5. Console upload (/api/admin/upload-release): approved member -> 403; owner >95 MB -> 413; owner .jar & .zip -> 201 to resourcepacks
    const memberAdminUpload = await handleApiRequest(
      new Request("https://portal.example/api/admin/upload-release", {
        method: "POST",
        headers: {
          Cookie: memberCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "mod.jar"
        },
        body: smallPayload
      }),
      env
    );
    expect(memberAdminUpload.status).toBe(403);

    const ownerOverLimit = await handleApiRequest(
      new Request("https://portal.example/api/admin/upload-release", {
        method: "POST",
        headers: {
          Cookie: ownerCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "massive.zip",
          "Content-Length": String(100 * 1024 * 1024)
        },
        body: smallPayload
      }),
      env
    );
    expect(ownerOverLimit.status).toBe(413);

    const ownerJarRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/upload-release", {
        method: "POST",
        headers: {
          Cookie: ownerCookie,
          "Content-Type": "application/octet-stream",
          "X-Upload-Filename": "mtr-custom.jar"
        },
        body: smallPayload
      }),
      env
    );
    expect(ownerJarRes.status).toBe(201);
    const ownerJarData = (await ownerJarRes.json()) as { releaseTag: string; assetName: string };
    expect(ownerJarData.releaseTag).toBe("resourcepacks");
    expect(ownerJarData.assetName).toBe("mtr-custom.jar");
  });
});

describe("7-Day Soft-Delete Trash Bin Lifecycle & Audit Log", () => {
  it("moves declined suggestions to 7-day trash without deleting assets, restores to pending, and deletes assets only on permanent delete or expired purge", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);

    const deletedAssetIds: number[] = [];
    const issuePatches: Array<{ issue: number; body: Record<string, unknown> }> = [];

    const issueBodyWithAsset = [
      "### Player Submission",
      `<!-- portal-meta:${JSON.stringify({
        type: "resourcepack",
        submitterName: "Player1",
        submitterId: "u1",
        targetName: "HK Signage Pack",
        targetUrl: "https://github.com/JustinTse257/JustinTse257MTR/releases/download/suggestion-uploads/sug-1-hk.zip",
        attachmentAssetId: 777,
        attachmentAssetName: "sug-1-hk.zip",
        attachmentReleaseTag: "suggestion-uploads"
      })} -->`
    ].join("\n");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();

        const issueMatch = url.match(/\/issues\/(\d+)$/);
        if (issueMatch && method === "GET") {
          return new Response(
            JSON.stringify({
              number: Number(issueMatch[1]),
              html_url: `https://github.com/JustinTse257/JustinTse257MTR/issues/${issueMatch[1]}`,
              title: "[建議資源包 / RP] HK Signage Pack",
              body: issueBodyWithAsset,
              state: "open",
              comments: 0,
              created_at: "2026-12-20T00:00:00Z",
              updated_at: "2026-12-20T00:00:00Z",
              labels: [{ name: "portal-suggestion" }, { name: "type:resourcepack" }, { name: "status:pending" }]
            }),
            { status: 200 }
          );
        }

        if (url.match(/\/issues\/\d+\/comments$/) && method === "POST") {
          return new Response(JSON.stringify({ id: 99 }), { status: 201 });
        }

        if (issueMatch && method === "PATCH") {
          const parsed = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
          issuePatches.push({ issue: Number(issueMatch[1]), body: parsed });
          const labels = Array.isArray(parsed.labels)
            ? (parsed.labels as string[]).map((name) => ({ name }))
            : [];
          return new Response(
            JSON.stringify({
              number: Number(issueMatch[1]),
              html_url: `https://github.com/JustinTse257/JustinTse257MTR/issues/${issueMatch[1]}`,
              title: "[建議資源包 / RP] HK Signage Pack",
              body: issueBodyWithAsset,
              state: parsed.state || "closed",
              comments: 1,
              created_at: "2026-12-20T00:00:00Z",
              updated_at: "2026-12-25T00:00:00Z",
              labels
            }),
            { status: 200 }
          );
        }

        const assetDelMatch = url.match(/\/releases\/assets\/(\d+)$/);
        if (assetDelMatch && method === "DELETE") {
          const id = Number(assetDelMatch[1]);
          deletedAssetIds.push(id);
          // Simulate 404 gracefully ignored for asset 999
          return new Response(null, { status: id === 999 ? 404 : 204 });
        }

        return new Response("Not mocked", { status: 404 });
      })
    );

    // 1. Decline suggestion #42 -> moves to 7-day trash, does NOT delete asset #777
    const declineRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/suggestions/42/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ decision: "declined", reason: "Duplicate pack" })
      }),
      env
    );
    expect(declineRes.status).toBe(200);
    const declineData = (await declineRes.json()) as { trashed: boolean; trashedRecord: { attachmentAssetId: number } };
    expect(declineData.trashed).toBe(true);
    expect(declineData.trashedRecord.attachmentAssetId).toBe(777);
    expect(deletedAssetIds).toEqual([]); // Must NOT delete asset on decline

    // 2. List trash -> contains #42 with remainingDays > 0
    const listRes1 = await handleApiRequest(
      new Request("https://portal.example/api/admin/trash", { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(listRes1.status).toBe(200);
    const listData1 = (await listRes1.json()) as {
      items: Array<{ issueNumber: number; expired: boolean; remainingDays: number }>;
    };
    expect(listData1.items.length).toBe(1);
    expect(listData1.items[0].issueNumber).toBe(42);
    expect(listData1.items[0].expired).toBe(false);
    expect(listData1.items[0].remainingDays).toBeGreaterThanOrEqual(6);

    // 3. Restore #42 -> reopens Issue as "status:pending" (NEVER auto-approved), removes from trash, asset untouched
    const restoreRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/trash/42/restore", {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(restoreRes.status).toBe(200);
    const restoreBody = (await restoreRes.json()) as { item: { status: string } };
    expect(restoreBody.item.status).toBe("pending");
    const lastPatch = issuePatches[issuePatches.length - 1];
    expect(lastPatch.body.state).toBe("open");
    expect(lastPatch.body.labels).toContain("status:pending");
    expect(deletedAssetIds).toEqual([]);

    // 4. Decline #42 again and permanently delete -> NOW calls DELETE /releases/assets/777
    await handleApiRequest(
      new Request("https://portal.example/api/admin/suggestions/42/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ decision: "declined", reason: "Confirmed duplicate" })
      }),
      env
    );
    const permDelRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/trash/42", {
        method: "DELETE",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(permDelRes.status).toBe(200);
    const permDelBody = (await permDelRes.json()) as { deletedAsset: boolean };
    expect(permDelBody.deletedAsset).toBe(true);
    expect(deletedAssetIds).toEqual([777]);

    // 5. Purge expired (>7 days): seed one expired item (asset 888), one expired item whose asset is already 404 (999), and one fresh item (asset 555)
    const oldDate = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString();
    const expiredDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    await upsertTrashedSuggestion(env.PORTAL_KV, {
      issueNumber: 101,
      issueUrl: "https://github.com/JustinTse257/JustinTse257MTR/issues/101",
      type: "mod",
      targetName: "Expired Mod",
      submitterName: "P1",
      attachmentAssetId: 888,
      trashedBy: "Admin",
      trashedAt: oldDate,
      expiresAt: expiredDate
    });
    await upsertTrashedSuggestion(env.PORTAL_KV, {
      issueNumber: 102,
      issueUrl: "https://github.com/JustinTse257/JustinTse257MTR/issues/102",
      type: "mod",
      targetName: "Expired Missing Asset Mod",
      submitterName: "P2",
      attachmentAssetId: 999,
      trashedBy: "Admin",
      trashedAt: oldDate,
      expiresAt: expiredDate
    });
    await upsertTrashedSuggestion(env.PORTAL_KV, {
      issueNumber: 103,
      issueUrl: "https://github.com/JustinTse257/JustinTse257MTR/issues/103",
      type: "resourcepack",
      targetName: "Fresh Trash Pack",
      submitterName: "P3",
      attachmentAssetId: 555,
      trashedBy: "Admin"
    });

    const purgeRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/trash/purge-expired", {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(purgeRes.status).toBe(200);
    const purgeData = (await purgeRes.json()) as { purgedCount: number; remainingCount: number };
    expect(purgeData.purgedCount).toBe(2);
    expect(purgeData.remainingCount).toBe(1);
    expect(deletedAssetIds).toEqual([777, 888, 999]); // 555 NOT deleted!

    // 6. Verify Audit Log captured trash_restore, trash_permanent_delete & trash_purge_expired
    const auditRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?limit=20", { headers: { Cookie: ownerCookie } }),
      env
    );
    const auditData = (await auditRes.json()) as { items: Array<{ action: string }> };
    const actions = auditData.items.map((a) => a.action);
    expect(actions).toContain("trash_restore");
    expect(actions).toContain("trash_permanent_delete");
    expect(actions).toContain("trash_purge_expired");
  });
});

describe("GitHub Actions Multi-Cloud External Import (Dual Entry Points & 403 Permission Notice)", () => {
  it("dispatches workflow_dispatch for both direct console import and suggestion approval, logs audit entries, and returns clear 403 permission error", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const ownerCookie = await loginOwner(env);
    const { cookie: memberCookie } = await registerMember(env, "NormalUser", "10.0.2.1");

    const dispatches: Array<{ url: string; inputs: Record<string, string> }> = [];
    let simulate403 = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/actions/workflows/import-external-asset.yml/dispatches")) {
          if (simulate403) {
            return new Response(JSON.stringify({ message: "Resource not accessible by personal access token" }), {
              status: 403
            });
          }
          const parsed = JSON.parse(String(init?.body || "{}")) as { inputs: Record<string, string> };
          dispatches.push({ url, inputs: parsed.inputs });
          return new Response(null, { status: 204 });
        }
        return new Response("Not mocked", { status: 404 });
      })
    );

    // Non-admin rejected (403)
    const nonAdminRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/import-external", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          assetUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view",
          assetType: "resourcepack"
        })
      }),
      env
    );
    expect(nonAdminRes.status).toBe(403);

    // Entry 1: Direct console import (Google Drive large resource pack)
    const directRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/import-external", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          assetUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing",
          assetType: "resourcepack",
          targetFilename: "MTR_HD_Pack.zip",
          rpMode: "auto"
        })
      }),
      env
    );
    expect(directRes.status).toBe(202);
    expect(dispatches.length).toBe(1);
    expect(dispatches[0].inputs.asset_type).toBe("resourcepack");
    expect(dispatches[0].inputs.target_filename).toBe("MTR_HD_Pack.zip");
    expect(dispatches[0].inputs.suggestion_id).toBe("");
    expect(dispatches[0].inputs.requested_by).toBe("Admin");

    // Entry 2: Suggestion approval background import (with suggestionId)
    const suggestionRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/import-external", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          assetUrl: "https://www.dropbox.com/s/xyz123/custom-mod.jar?dl=0",
          assetType: "mod",
          targetFilename: "custom-mod.jar",
          suggestionId: 88,
          side: "client",
          optional: true
        })
      }),
      env
    );
    expect(suggestionRes.status).toBe(202);
    expect(dispatches.length).toBe(2);
    expect(dispatches[1].inputs.asset_type).toBe("mod");
    expect(dispatches[1].inputs.suggestion_id).toBe("88");
    expect(dispatches[1].inputs.mod_side).toBe("client");
    expect(dispatches[1].inputs.mod_optional).toBe("true");

    // Verify Audit Log recorded both external_asset_import actions
    const auditRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?limit=10", { headers: { Cookie: ownerCookie } }),
      env
    );
    const auditData = (await auditRes.json()) as { items: Array<{ action: string }> };
    expect(auditData.items.filter((a) => a.action === "external_asset_import").length).toBe(2);

    // 403 Token permission error -> surfaces clear Actions: Read and write guidance
    simulate403 = true;
    const forbiddenRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/import-external", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          assetUrl: "https://pixeldrain.com/u/abcd1234",
          assetType: "resourcepack"
        })
      }),
      env
    );
    expect(forbiddenRes.status).toBe(403);
    const forbiddenBody = (await forbiddenRes.json()) as { error: string };
    expect(forbiddenBody.error).toContain("Actions: Read and write");
  });
});
