import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionToken } from "../src/worker/crypto";
import { handleApiRequest } from "../src/worker/index";
import {
  batchSetCustomDescriptions,
  createPackDraft,
  KvRateLimitError,
  kvPutWithRetry,
  savePendingQueue,
  saveSiteContent,
  setCustomDescription,
  updatePackDraft,
  updateServerConnection,
  upsertTrashedSuggestion
} from "../src/worker/kv";
import type { Env } from "../src/worker/types";

class CountingKV {
  store = new Map<string, string>();
  putCounts = new Map<string, number>();
  fail429Remaining = new Map<string, number>();
  forceError: Error | null = null;

  resetPutCounts(): void {
    this.putCounts.clear();
  }

  getPutCount(key: string): number {
    return this.putCounts.get(key) || 0;
  }

  async get(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  async put(key: string, value: string): Promise<void> {
    this.putCounts.set(key, (this.putCounts.get(key) || 0) + 1);
    if (this.forceError) {
      throw this.forceError;
    }
    const rem = this.fail429Remaining.get(key) || 0;
    if (rem > 0) {
      this.fail429Remaining.set(key, rem - 1);
      throw new Error(`KV PUT failed: 429 Too Many Requests for key ${key}`);
    }
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

const ADMIN_SECRET = "test-kv-audit-secret-32chars-min!!";

function makeEnv(kv: CountingKV, overrides: Partial<Env> = {}): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "admin-password-123",
    SESSION_SECRET: ADMIN_SECRET,
    ...overrides
  };
}

async function makeOwnerCookie(): Promise<string> {
  const token = await createSessionToken(
    {
      sub: "admin",
      role: "owner",
      status: "approved",
      displayName: "OwnerTester"
    },
    ADMIN_SECRET
  );
  return `jtmtr_session=${token}`;
}

function makeInventoryFetchMock(modCount: number) {
  const entries = Array.from({ length: modCount }, (_, i) => ({
    name: `test-mod-${i + 1}.pw.toml`,
    type: "blob",
    object: {
      text: [
        `name = "Test Mod ${i + 1}"`,
        `filename = "test-mod-${i + 1}-1.0.0.jar"`,
        `side = "both"`,
        `[download]`,
        `url = "https://example.com/test-mod-${i + 1}.jar"`,
        `hash-format = "sha512"`,
        `hash = "${"a".repeat(128)}"`
      ].join("\n")
    }
  }));

  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/graphql")) {
      return new Response(
        JSON.stringify({
          data: {
            repository: {
              mods: { entries },
              rpAuto: { entries: [] },
              rpOpt: { entries: [] }
            }
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("/releases/assets/")) {
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Cloudflare KV write audit & single-key 1-PUT/sec protection", () => {
  it("PUT /api/admin/pack-display/batch with global settings + 48 modified items writes each KV key at most once (and 0 times on no-op)", async () => {
    const kv = new CountingKV();
    const env = makeEnv(kv);
    const cookie = await makeOwnerCookie();
    vi.stubGlobal("fetch", makeInventoryFetchMock(48));

    const items = Array.from({ length: 48 }, (_, i) => ({
      path: `mods/test-mod-${i + 1}.pw.toml`,
      enabled: i % 2 === 0,
      displayMode: "notice" as const,
      messageZh: `籌備中項目 ${i + 1}`,
      messageEn: `Preparing item ${i + 1}`,
      allowedRoles: ["admin"]
    }));

    const req = new Request("http://localhost:5173/api/admin/pack-display/batch", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie
      },
      body: JSON.stringify({
        settings: {
          sortMode: "name_asc",
          mergeAdjacentLocked: true,
          mergedLockedTemplateZh: "{count} 個項目籌備中"
        },
        items
      })
    });

    const res = await handleApiRequest(req, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; changed: boolean; updatedItemCount: number };
    expect(body.ok).toBe(true);
    expect(body.changed).toBe(true);
    expect(body.updatedItemCount).toBe(48);

    // Every touched KV key must be written at most once!
    expect(kv.getPutCount("portal:pack_display:v1")).toBe(1);
    expect(kv.getPutCount("audit:logs:v1")).toBe(1);

    // Re-submitting identical payload must be a complete no-op (0 KV PUTs)
    kv.resetPutCounts();
    const reqNoop = new Request("http://localhost:5173/api/admin/pack-display/batch", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie
      },
      body: JSON.stringify({
        settings: {
          sortMode: "name_asc",
          mergeAdjacentLocked: true,
          mergedLockedTemplateZh: "{count} 個項目籌備中"
        },
        items
      })
    });
    const resNoop = await handleApiRequest(reqNoop, env);
    expect(resNoop.status).toBe(200);
    const bodyNoop = (await resNoop.json()) as { changed: boolean; skippedAudit: boolean };
    expect(bodyNoop.changed).toBe(false);
    expect(bodyNoop.skippedAudit).toBe(true);
    expect(kv.getPutCount("portal:pack_display:v1")).toBe(0);
    expect(kv.getPutCount("audit:logs:v1")).toBe(0);
  });

  it("PUT /api/admin/visibility-bundle with 4 sections + global settings + 50 items + suggestion board writes each KV key at most once", async () => {
    const kv = new CountingKV();
    const env = makeEnv(kv);
    const cookie = await makeOwnerCookie();

    const items = Array.from({ length: 50 }, (_, i) => ({
      path: `mods/test-mod-${i + 1}.pw.toml`,
      enabled: true,
      displayMode: "hidden" as const,
      allowedRoles: ["admin"]
    }));

    const req = new Request("http://localhost:5173/api/admin/visibility-bundle", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie
      },
      body: JSON.stringify({
        sections: [
          { section: "mods", enabled: true, displayMode: "notice", messageZh: "模組維護中" },
          { section: "resourcepacks", enabled: true, displayMode: "notice", messageZh: "資源包維護中" },
          { section: "server_connection", enabled: true, displayMode: "hidden" },
          { section: "suggestions", enabled: true, displayMode: "notice", messageZh: "建議板暫停" }
        ],
        packDisplay: {
          settings: { sortMode: "category", mergeAdjacentLocked: false },
          items
        },
        suggestionBoard: {
          allowSubmitRoles: ["approved"],
          anonymizeRoles: ["guest"]
        }
      })
    });

    const res = await handleApiRequest(req, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; changed: boolean; updatedSections: string[] };
    expect(body.ok).toBe(true);
    expect(body.changed).toBe(true);
    expect(body.updatedSections).toHaveLength(4);

    expect(kv.getPutCount("portal:visibility:v1")).toBe(1);
    expect(kv.getPutCount("portal:pack_display:v1")).toBe(1);
    expect(kv.getPutCount("portal:suggestions_settings:v1")).toBe(1);
    expect(kv.getPutCount("audit:logs:v1")).toBe(1);
  });

  it("POST /api/admin/descriptions/backfill-missing merges 10 AI descriptions into ONE KV PUT and ONE audit log PUT", async () => {
    const kv = new CountingKV();
    const aiMock = {
      run: vi.fn(async () => ({
        response: JSON.stringify({ zh: "自動化測試模組簡介", en: "Automated test mod description." })
      }))
    };
    const env = makeEnv(kv, { AI: aiMock as unknown as Env["AI"] });
    const cookie = await makeOwnerCookie();
    vi.stubGlobal("fetch", makeInventoryFetchMock(25));

    const req = new Request("http://localhost:5173/api/admin/descriptions/backfill-missing", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie
      },
      body: JSON.stringify({ limit: 10 })
    });

    const res = await handleApiRequest(req, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; processed: number; remaining: number };
    expect(body.ok).toBe(true);
    expect(body.processed).toBe(10);
    expect(body.remaining).toBe(15);

    expect(kv.getPutCount("pack:descriptions:v1")).toBe(1);
    expect(kv.getPutCount("audit:logs:v1")).toBe(1);
  });

  it("POST /api/admin/drafts/batch and POST /api/admin/trash/purge-expired write each KV key at most once", async () => {
    const kv = new CountingKV();
    const env = makeEnv(kv);
    const cookie = await makeOwnerCookie();
    vi.stubGlobal("fetch", makeInventoryFetchMock(1));

    // 1. Batch create 6 drafts
    const batchReq = new Request("http://localhost:5173/api/admin/drafts/batch", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie
      },
      body: JSON.stringify({
        items: Array.from({ length: 6 }, (_, i) => ({
          kind: "mod",
          name: `Draft Mod ${i + 1}`,
          sourceType: "url",
          url: `https://example.com/draft-${i + 1}.jar`
        }))
      })
    });
    const batchRes = await handleApiRequest(batchReq, env);
    expect(batchRes.status).toBe(201);
    const batchJson = (await batchRes.json()) as { ok: boolean; count: number };
    expect(batchJson.count).toBe(6);
    expect(kv.getPutCount("admin:pack_drafts:v1")).toBe(1);
    expect(kv.getPutCount("audit:logs:v1")).toBe(1);

    // 2. Purge 4 expired trash items
    const pastIso = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    for (let i = 1; i <= 4; i += 1) {
      await upsertTrashedSuggestion(kv as unknown as KVNamespace, {
        issueNumber: 100 + i,
        issueUrl: `https://github.com/JustinTse257/JustinTse257MTR/issues/${100 + i}`,
        type: "mod",
        targetName: `Expired Mod ${i}`,
        submitterName: "Tester",
        trashedBy: "Owner",
        trashedAt: pastIso,
        expiresAt: pastIso
      });
    }
    kv.resetPutCounts();

    const purgeReq = new Request("http://localhost:5173/api/admin/trash/purge-expired", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: cookie
      }
    });
    const purgeRes = await handleApiRequest(purgeReq, env);
    expect(purgeRes.status).toBe(200);
    const purgeJson = (await purgeRes.json()) as { purgedCount: number };
    expect(purgeJson.purgedCount).toBe(4);
    expect(kv.getPutCount("admin:suggestion_trash:v1")).toBe(1);
    expect(kv.getPutCount("audit:logs:v1")).toBe(1);
  });

  it("kvPutWithRetry retries 429 with exponential backoff and throws friendly KvRateLimitError when exhausted", async () => {
    const kv = new CountingKV();
    kv.fail429Remaining.set("test:key", 2);

    // Succeeds on 3rd attempt (2 retries)
    await kvPutWithRetry(kv as unknown as KVNamespace, "test:key", "hello", undefined, {
      maxRetries: 2,
      baseDelayMs: 5
    });
    expect(kv.getPutCount("test:key")).toBe(3);
    expect(kv.store.get("test:key")).toBe("hello");

    // Exhausts retries and throws KvRateLimitError with status 429
    kv.resetPutCounts();
    kv.fail429Remaining.set("test:key2", 5);
    await expect(
      kvPutWithRetry(kv as unknown as KVNamespace, "test:key2", "world", undefined, {
        maxRetries: 2,
        baseDelayMs: 5
      })
    ).rejects.toBeInstanceOf(KvRateLimitError);
    expect(kv.getPutCount("test:key2")).toBe(3);

    // Non-429 errors fail immediately without retry
    kv.resetPutCounts();
    kv.forceError = new Error("KV PUT failed: 500 Internal Error");
    await expect(
      kvPutWithRetry(kv as unknown as KVNamespace, "test:key3", "x", undefined, {
        maxRetries: 2,
        baseDelayMs: 5
      })
    ).rejects.toThrow("500 Internal Error");
    expect(kv.getPutCount("test:key3")).toBe(1);
  });

  it("skips redundant KV PUTs when read-modify-write produces no change", async () => {
    const kv = new CountingKV();
    const ns = kv as unknown as KVNamespace;

    // 1. Descriptions
    await setCustomDescription(ns, "mods/a.pw.toml", "測試", "Test", { source: "manual" });
    expect(kv.getPutCount("pack:descriptions:v1")).toBe(1);
    const descNoop = await setCustomDescription(ns, "mods/a.pw.toml", "測試", "Test", { source: "manual" });
    expect(descNoop.ok && descNoop.changed === false).toBe(true);
    expect(kv.getPutCount("pack:descriptions:v1")).toBe(1);

    const batchNoop = await batchSetCustomDescriptions(
      ns,
      [{ path: "mods/a.pw.toml", zh: "測試", en: "Test" }],
      { source: "manual" }
    );
    expect(batchNoop.written).toBe(false);
    expect(kv.getPutCount("pack:descriptions:v1")).toBe(1);

    // 2. Site content
    await saveSiteContent(ns, { announcementsEnabled: true });
    expect(kv.getPutCount("site_content:v1")).toBe(1);
    await saveSiteContent(ns, { announcementsEnabled: true });
    expect(kv.getPutCount("site_content:v1")).toBe(1);

    // 3. Server connection
    await updateServerConnection(ns, { address: "mc.example.com:25565" }, "Owner");
    expect(kv.getPutCount("server_connection")).toBe(1);
    await updateServerConnection(ns, { address: "mc.example.com:25565" }, "Owner");
    expect(kv.getPutCount("server_connection")).toBe(1);

    // 4. Pending queue
    await savePendingQueue(ns, "admin", [{ op: "remove", path: "mods/a.pw.toml", name: "A" }]);
    expect(kv.getPutCount("pending_queue:admin")).toBe(1);
    await savePendingQueue(ns, "admin", [{ op: "remove", path: "mods/a.pw.toml", name: "A" }]);
    expect(kv.getPutCount("pending_queue:admin")).toBe(1);

    // 5. Draft update
    const draft = await createPackDraft(ns, {
      kind: "mod",
      name: "Sample",
      sourceType: "url",
      url: "https://example.com/a.jar",
      ownerOnly: false,
      visibility: "private",
      createdBy: "Owner"
    });
    expect(kv.getPutCount("admin:pack_drafts:v1")).toBe(1);
    await updatePackDraft(ns, draft.id, { name: "Sample", url: "https://example.com/a.jar" });
    expect(kv.getPutCount("admin:pack_drafts:v1")).toBe(1);
  });
});
