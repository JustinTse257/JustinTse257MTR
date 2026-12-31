import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_FALLBACK_MODEL, AI_PRIMARY_MODEL, generateBilingualDescription } from "../src/worker/ai";
import { signHmacHex, verifySessionToken } from "../src/worker/crypto";
import {
  ADMIN_INBOX_USERNAME,
  ADMIN_LOG_USERNAME,
  PORTAL_BACKUP_URL,
  PORTAL_PRIMARY_URL
} from "../src/worker/discord";
import { handleApiRequest, injectDynamicOriginMeta } from "../src/worker/index";
import { handleMirrorRequest } from "../src/worker/mirror";
import type { Env } from "../src/worker/types";
import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";

const adminDashboardSource = readAdminDashboardSource();

class MockKV {
  store = new Map<string, string | ArrayBuffer>();
  recordedTtls: Array<{ key: string; ttl: number }> = [];

  async get(key: string, options?: unknown): Promise<unknown> {
    const val = this.store.get(key);
    if (val === undefined) return null;
    const reqType = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    if (reqType === "arrayBuffer") {
      if (val instanceof ArrayBuffer) return val;
      return new TextEncoder().encode(val).buffer;
    }
    if (val instanceof ArrayBuffer) {
      return new TextDecoder().decode(val);
    }
    return val;
  }

  async put(key: string, value: string | ArrayBuffer, opts?: { expirationTtl?: number }): Promise<void> {
    if (opts?.expirationTtl !== undefined) {
      this.recordedTtls.push({ key, ttl: opts.expirationTtl });
    }
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

function makeEnv(kv: MockKV, overrides?: Partial<Env>): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    RELEASE_TAG: "resourcepacks",
    GITHUB_TOKEN: "ghp_test_token",
    ADMIN_PASSWORD: "owner-secret-password",
    SESSION_SECRET: "session-secret-key-v180",
    ADMIN_DISCORD_WEBHOOK_URL: "https://discord.example/admin-log",
    DISCORD_ADMIN_INBOX_WEBHOOK_URL: "https://discord.example/admin-inbox",
    PUBLIC_DISCORD_WEBHOOK_URL: "https://discord.example/public-channel",
    ...overrides
  };
}

function extractCookieValue(res: Response): string {
  const sc = res.headers.get("Set-Cookie") || "";
  return sc.split(";")[0];
}

async function loginOwner(env: Env, rememberMe = false): Promise<{ cookie: string; setCookie: string }> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.1" },
      body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD, rememberMe })
    }),
    env
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("Set-Cookie") || "";
  return { cookie: setCookie.split(";")[0], setCookie };
}

describe("v1.8.0 Batch 1 — Core Backend, KV Schema, Security & Dual Discord Routing", () => {
  let kv: MockKV;
  let env: Env;
  let webhookCalls: Array<{ url: string; body: Record<string, unknown> }>;

  beforeEach(() => {
    kv = new MockKV();
    env = makeEnv(kv);
    webhookCalls = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

        // Discord webhooks
        if (urlStr.startsWith("https://discord.example/")) {
          const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
          webhookCalls.push({ url: urlStr, body: parsed });
          return new Response(null, { status: 204 });
        }

        // GitHub GraphQL pack inventory
        if (urlStr.includes("/graphql")) {
          return new Response(
            JSON.stringify({
              data: {
                repository: {
                  mods: {
                    entries: [
                      {
                        name: "minecraft-transit-railway.pw.toml",
                        type: "blob",
                        object: {
                          text: 'name = "MTR"\nfilename = "MTR-3.2.2.jar"\nside = "both"\n[download]\nurl = "https://cdn.modrinth.com/mtr.jar"\n'
                        }
                      },
                      {
                        name: "custom-rail-mod.pw.toml",
                        type: "blob",
                        object: {
                          text: 'name = "Custom Rail Mod"\nfilename = "custom-rail-1.0.0.jar"\nside = "both"\n[download]\nurl = "https://cdn.modrinth.com/custom-rail.jar"\n'
                        }
                      },
                      {
                        name: "another-mod.pw.toml",
                        type: "blob",
                        object: {
                          text: 'name = "Another Mod"\nfilename = "another-1.0.0.jar"\nside = "client"\n[download]\nurl = "https://cdn.modrinth.com/another.jar"\n'
                        }
                      }
                    ]
                  },
                  rpAuto: { entries: [] },
                  rpOpt: { entries: [] }
                }
              }
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        // GitHub issues list
        if (urlStr.includes("/issues?labels=portal-suggestion")) {
          return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
        }

        // GitHub batch_sync workflow dispatch
        if (urlStr.includes("/actions/workflows/packwiz.yml/dispatches")) {
          return new Response(null, { status: 204 });
        }

        // mcstatus.io
        if (urlStr.startsWith("https://api.mcstatus.io/v2/status/java/")) {
          const isBackup = urlStr.includes("backup.secret.internal");
          return new Response(
            JSON.stringify({
              online: !isBackup,
              players: { online: isBackup ? 0 : 4, max: 20 },
              version: { name_clean: "Fabric 1.19.4" }
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        // Mirror raw upstream
        if (urlStr.startsWith("https://raw.githubusercontent.com/JustinTse257/JustinTse257MTR/main/")) {
          return new Response('name = "JustinTse257MTR"\n', {
            status: 200,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
        }

        // Mirror release redirect -> allowed host
        if (urlStr.includes("/releases/download/resourcepacks/good.zip")) {
          return new Response(null, {
            status: 302,
            headers: { Location: "https://objects.githubusercontent.com/github-production-release-asset/good.zip" }
          });
        }
        if (urlStr.startsWith("https://objects.githubusercontent.com/github-production-release-asset/good.zip")) {
          return new Response("ZIPDATA", { status: 200, headers: { "Content-Type": "application/zip" } });
        }

        // Mirror release redirect -> malicious host (SSRF attempt)
        if (urlStr.includes("/releases/download/resourcepacks/evil.zip")) {
          return new Response(null, {
            status: 302,
            headers: { Location: "https://evil.example/ssrf.zip" }
          });
        }

        return new Response("Not Found", { status: 404 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("1. upgrades Workers AI to gemma-4 with llama-4-scout fallback, few-shot prompts, and safe backfill", async () => {
    const calledModels: string[] = [];
    let capturedMessages: Array<{ role: string; content: string }> = [];

    const aiEnv = makeEnv(kv, {
      AI: {
        run: vi.fn(async (model: string, payload: { messages: Array<{ role: string; content: string }> }) => {
          calledModels.push(model);
          capturedMessages = payload.messages;
          if (model === AI_PRIMARY_MODEL) {
            throw new Error("primary busy");
          }
          return {
            response: JSON.stringify({
              zh: "提供自訂鐵路訊號燈與車站裝飾",
              en: "Adds custom railway signals and station decor"
            })
          };
        })
      } as unknown as Ai
    });

    const gen = await generateBilingualDescription(aiEnv, {
      name: "Custom Rail Mod",
      kind: "mod"
    });
    expect(gen.usedAi).toBe(true);
    expect(gen.modelUsed).toBe(AI_FALLBACK_MODEL);
    expect(calledModels).toEqual([AI_PRIMARY_MODEL, AI_FALLBACK_MODEL]);
    // Few-shot messages (system + 3 pairs of user/assistant + final user = 8 messages)
    expect(capturedMessages.length).toBe(8);
    expect(capturedMessages.some((m) => m.content.includes("港鐵風格顯示屏"))).toBe(true);

    // Seed KV with 1 manual description & 1 existing ai description -> backfill MUST skip both AND skip BUILTIN (MTR)
    await kv.put(
      "pack:descriptions:v1",
      JSON.stringify({
        "mods/another-mod.pw.toml": { zh: "手動文案", en: "Manual copy", source: "manual" }
      })
    );

    const workingAiEnv = makeEnv(kv, {
      AI: {
        run: vi.fn(async (model: string) => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  zh: `AI 自動產生簡介 (${model})`,
                  en: "AI generated summary"
                })
              }
            }
          ]
        }))
      } as unknown as Ai
    });

    const { cookie: ownerCookie } = await loginOwner(workingAiEnv);
    const backfillRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/descriptions/backfill-missing", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ limit: 10 })
      }),
      workingAiEnv
    );
    expect(backfillRes.status).toBe(200);
    const bf = (await backfillRes.json()) as { processed: number; skipped: number; remaining: number };
    // Only custom-rail-mod should be generated; MTR (builtin) & another-mod (manual) must be skipped
    expect(bf.processed).toBe(1);
    expect(bf.skipped).toBe(2);
    expect(bf.remaining).toBe(0);

    // Running backfill again must NOT overwrite existing AI entry either
    const backfillRes2 = await handleApiRequest(
      new Request("https://portal.example/api/admin/descriptions/backfill-missing", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ limit: 10 })
      }),
      workingAiEnv
    );
    const bf2 = (await backfillRes2.json()) as { processed: number; skipped: number };
    expect(bf2.processed).toBe(0);
    expect(bf2.skipped).toBe(3);

    // Single-item regenerate overwrites `ai` item but NEVER overwrites `manual` item
    const regenManual = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/another-mod.pw.toml",
          name: "Another Mod",
          kind: "mod",
          regenerate: true
        })
      }),
      workingAiEnv
    );
    const rmData = (await regenManual.json()) as { saved: boolean; skippedManual: boolean };
    expect(rmData.saved).toBe(false);
    expect(rmData.skippedManual).toBe(true);

    const regenAi = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/custom-rail-mod.pw.toml",
          name: "Custom Rail Mod",
          kind: "mod",
          regenerate: true
        })
      }),
      workingAiEnv
    );
    const raData = (await regenAi.json()) as { saved: boolean; source: string; modelUsed: string };
    expect(raData.saved).toBe(true);
    expect(raData.source).toBe("ai");
    expect(raData.modelUsed).toBe(AI_PRIMARY_MODEL);
  });

  it("2. fixes all 3 both+optional bugs in AdminDashboard.tsx and isolates per-admin pending_queue:<userId>", async () => {
    expect(adminDashboardSource).toContain('const isOpt = mrFormSide !== "server" && mrFormOptional;');
    expect(adminDashboardSource).toContain('row.jarSide !== "server" && row.isOptional');
    expect(adminDashboardSource).toContain('const isOpt = jarSide !== "server" && jarOptional;');

    const { cookie: ownerCookie } = await loginOwner(env);

    // Save pending queue with both + optional mod
    const putRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pending-queue", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "url_add_mod",
              url: "https://example.com/opt-both.jar",
              name: "Opt Both Mod",
              side: "both",
              optional: true,
              optional_default: false
            }
          ]
        })
      }),
      env
    );
    expect(putRes.status).toBe(200);
    expect(kv.store.has("pending_queue:admin")).toBe(true);
    expect(kv.store.has("admin:pack_drafts:v1")).toBe(false);

    // Read back from another device
    const getRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pending-queue", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    const getData = (await getRes.json()) as { operations: Array<{ name?: string; optional?: boolean }> };
    expect(getData.operations.length).toBe(1);
    expect(getData.operations[0].optional).toBe(true);

    // Delete queue
    const delRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/pending-queue", {
        method: "DELETE",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(delRes.status).toBe(200);
    expect(kv.store.has("pending_queue:admin")).toBe(false);
  });

  it("3. supports optional registration fields, email login, admin-only adminNote, [白名單] webhook, and 400d Remember-Me sliding renewal", async () => {
    // Register with minecraftId, email, adminNote, rememberMe=true
    const regRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.2" },
        body: JSON.stringify({
          displayName: "RailFanHK",
          password: "password123",
          minecraftId: "RailFan_HK",
          email: "RailFan@Example.COM",
          adminNote: "細佬朋友阿明",
          rememberMe: true
        })
      }),
      env
    );
    expect(regRes.status).toBe(201);
    const regSetCookie = regRes.headers.get("Set-Cookie") || "";
    expect(regSetCookie).toContain("Max-Age=34560000"); // 400 days
    const regData = (await regRes.json()) as { user: Record<string, unknown> };
    expect(regData.user.minecraftId).toBe("RailFan_HK");
    expect(regData.user.email).toBe("RailFan@Example.COM");
    // adminNote MUST NEVER be returned on public/member endpoints
    expect(regData.user.adminNote).toBeUndefined();

    // Admin Inbox received [會員申請] with adminNote
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe(env.DISCORD_ADMIN_INBOX_WEBHOOK_URL);
    expect(webhookCalls[0].body.username).toBe(ADMIN_INBOX_USERNAME);
    expect(JSON.stringify(webhookCalls[0].body)).toContain("[會員申請]");
    expect(JSON.stringify(webhookCalls[0].body)).toContain("細佬朋友阿明");

    const memberCookie = extractCookieValue(regRes);

    // Sliding renewal on GET /api/auth/me when rememberMe=true
    const meRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/me", { headers: { Cookie: memberCookie } }),
      env
    );
    expect(meRes.headers.get("Set-Cookie")).toContain("Max-Age=34560000");
    const meData = (await meRes.json()) as { user: Record<string, unknown> };
    expect(meData.user.adminNote).toBeUndefined();

    // Member updates minecraftId & tries to overwrite adminNote -> minecraftId updates + sends [白名單], adminNote stays untouched
    webhookCalls = [];
    const profRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ minecraftId: "RailFan_New", adminNote: "hacked-note" })
      }),
      env
    );
    expect(profRes.status).toBe(200);
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe(env.DISCORD_ADMIN_INBOX_WEBHOOK_URL);
    expect(JSON.stringify(webhookCalls[0].body)).toContain("[白名單]");
    expect(JSON.stringify(webhookCalls[0].body)).toContain("RailFan_New");

    // Admin sees original adminNote untouched
    const { cookie: ownerCookie } = await loginOwner(env);
    const adminUsersRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: ownerCookie } }),
      env
    );
    const adminUsers = (await adminUsersRes.json()) as { users: Array<Record<string, unknown>> };
    expect(adminUsers.users[0].adminNote).toBe("細佬朋友阿明");

    // Login using Email with rememberMe=false -> session cookie (no Max-Age) and 24h token exp
    const emailLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.3" },
        body: JSON.stringify({ identifier: "railfan@example.com", password: "password123", rememberMe: false })
      }),
      env
    );
    expect(emailLogin.status).toBe(200);
    const shortSetCookie = emailLogin.headers.get("Set-Cookie") || "";
    expect(shortSetCookie).not.toContain("Max-Age=");
    const shortToken = decodeURIComponent(shortSetCookie.split(";")[0].split("=")[1]);
    const decodedShort = await verifySessionToken(shortToken, env.SESSION_SECRET);
    expect(decodedShort?.rm).toBe(false);
    expect((decodedShort!.exp - decodedShort!.iat)).toBe(60 * 60 * 24);
  });

  it("4. supports Suggestions Tab 4 (6 subtypes, admin_request default private, strict KV isolation & binary attachments)", async () => {
    const { cookie: ownerCookie } = await loginOwner(env);

    // Create two approved members: Alice (submitter) and Bob (other member)
    const mkMember = async (name: string) => {
      const r = await handleApiRequest(
        new Request("https://portal.example/api/admin/users", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: ownerCookie },
          body: JSON.stringify({ displayName: name, password: "password123", initialRole: "approved" })
        }),
        env
      );
      expect(r.status).toBe(201);
      const login = await handleApiRequest(
        new Request("https://portal.example/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.9" },
          body: JSON.stringify({ displayName: name, password: "password123" })
        }),
        env
      );
      return extractCookieValue(login);
    };

    const aliceCookie = await mkMember("Alice");
    const bobCookie = await mkMember("Bob");

    // Upload valid WebP attachment to KV
    const webpBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
    const attRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/attachments", {
        method: "POST",
        headers: {
          Cookie: aliceCookie,
          "X-Upload-Filename": "evidence.webp"
        },
        body: webpBytes
      }),
      env
    );
    expect(attRes.status).toBe(201);
    const attData = (await attRes.json()) as { attachment: { id: string } };
    const attId = attData.attachment.id;

    // Reject disallowed file type (.html)
    const badExtRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions/attachments", {
        method: "POST",
        headers: { Cookie: aliceCookie, "X-Upload-Filename": "xss.html" },
        body: "<script>alert(1)</script>"
      }),
      env
    );
    expect(badExtRes.status).toBe(400);

    // Alice submits admin_request (omitting privateToAdmins -> defaults to true)
    webhookCalls = [];
    const subRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: aliceCookie },
        body: JSON.stringify({
          type: "feedback",
          subType: "admin_request",
          adminTarget: "server_op",
          targetName: "申請成為伺服器 OP",
          notes: "每晚都在線協助新玩家",
          attachmentIds: [attId]
        })
      }),
      env
    );
    expect(subRes.status).toBe(201);
    const subData = (await subRes.json()) as { id: string; item: { privateToAdmins: boolean; adminTarget: string } };
    expect(subData.item.privateToAdmins).toBe(true);
    expect(subData.item.adminTarget).toBe("server_op");

    // Admin Inbox received [管理員申請]
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe(env.DISCORD_ADMIN_INBOX_WEBHOOK_URL);
    expect(JSON.stringify(webhookCalls[0].body)).toContain("[管理員申請]");

    // Visibility check: Guest & Bob CANNOT see Alice's private request or attachment
    const guestList = await (await handleApiRequest(new Request("https://portal.example/api/suggestions"), env)).json() as {
      items: Array<{ id?: string }>;
    };
    expect(guestList.items.some((i) => i.id === subData.id)).toBe(false);

    const bobList = await (
      await handleApiRequest(new Request("https://portal.example/api/suggestions", { headers: { Cookie: bobCookie } }), env)
    ).json() as { items: Array<{ id?: string }> };
    expect(bobList.items.some((i) => i.id === subData.id)).toBe(false);

    const bobAtt = await handleApiRequest(
      new Request(`https://portal.example/api/suggestions/attachments/${attId}`, { headers: { Cookie: bobCookie } }),
      env
    );
    expect(bobAtt.status).toBe(404);

    // Owner View-As Guest also hides private item
    const ownerAsGuest = await (
      await handleApiRequest(
        new Request("https://portal.example/api/suggestions", {
          headers: { Cookie: ownerCookie, "X-Portal-Preview-As": "guest" }
        }),
        env
      )
    ).json() as { items: Array<{ id?: string }> };
    expect(ownerAsGuest.items.some((i) => i.id === subData.id)).toBe(false);

    // Alice (submitter) & Owner CAN see the private item & download attachment with sandboxed CSP
    const aliceList = await (
      await handleApiRequest(new Request("https://portal.example/api/suggestions", { headers: { Cookie: aliceCookie } }), env)
    ).json() as { items: Array<{ id?: string }> };
    expect(aliceList.items.some((i) => i.id === subData.id)).toBe(true);

    const ownerAtt = await handleApiRequest(
      new Request(`https://portal.example/api/suggestions/attachments/${attId}`, { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(ownerAtt.status).toBe(200);
    expect(ownerAtt.headers.get("Content-Security-Policy")).toContain("sandbox");

    // Resolving private feedback item MUST NOT push to PUBLIC_DISCORD_WEBHOOK_URL
    webhookCalls = [];
    const resolveRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/suggestions/${subData.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ decision: "approved", reason: "歡迎加入管理團隊" })
      }),
      env
    );
    expect(resolveRes.status).toBe(200);
    expect(webhookCalls.some((w) => w.url === env.PUBLIC_DISCORD_WEBHOOK_URL)).toBe(false);
    expect(webhookCalls.some((w) => w.url === env.ADMIN_DISCORD_WEBHOOK_URL && w.body.username === ADMIN_LOG_USERNAME)).toBe(
      true
    );
  });

  it("5. routes installer-report with sanitization + rate limit, merges visibility-bundle & supports silent/no-op", async () => {
    // Installer report sanitizes @everyone and local user paths
    const repRes = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/installer-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5" },
        body: JSON.stringify({
          os: "macOS 15",
          step: "download_unsup",
          errorCode: "CURL_28",
          message: "Timeout at /Users/justin/Library/Application Support @everyone"
        })
      }),
      env
    );
    expect(repRes.status).toBe(202);
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe(env.DISCORD_ADMIN_INBOX_WEBHOOK_URL);
    const payloadStr = JSON.stringify(webhookCalls[0].body);
    expect(payloadStr).toContain("[安裝錯誤]");
    expect(payloadStr).toContain("/Users/[user]/Library");
    expect(payloadStr).not.toContain("@everyone");

    // Immediate second call from same IP is rate limited (min interval 15s)
    const repRes2 = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/installer-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5" },
        body: JSON.stringify({ os: "macOS", step: "retry", message: "again" })
      }),
      env
    );
    expect(repRes2.status).toBe(429);

    // Visibility bundle: merge into 1 audit log, skip no-op, support silent: true
    const { cookie: ownerCookie } = await loginOwner(env);
    webhookCalls = [];

    // First bundle save with actual changes + silent: false -> exactly 1 audit log & 1 admin-log Discord call
    const b1 = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility-bundle", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          sections: [{ section: "mods", enabled: true }],
          suggestionBoard: { blockedShowAuthButtons: false }
        })
      }),
      env
    );
    expect(b1.status).toBe(200);
    const b1Data = (await b1.json()) as { changed: boolean; totalChanges: number };
    expect(b1Data.changed).toBe(true);
    expect(b1Data.totalChanges).toBe(2);
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe(env.ADMIN_DISCORD_WEBHOOK_URL);
    expect(webhookCalls[0].body.username).toBe(ADMIN_LOG_USERNAME);
    expect(ADMIN_LOG_USERNAME).toBe("JustinTse257MTR 審計日誌");
    expect(ADMIN_INBOX_USERNAME).toBe("JustinTse257MTR 待辦審批");
    expect(ADMIN_LOG_USERNAME).not.toContain("JT257");
    expect(ADMIN_INBOX_USERNAME).not.toContain("JT257");

    // Re-saving exact same state -> no-op, skips audit & Discord completely
    webhookCalls = [];
    const bNoop = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility-bundle", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          sections: [{ section: "mods", enabled: true }],
          suggestionBoard: { blockedShowAuthButtons: false }
        })
      }),
      env
    );
    const bNoopData = (await bNoop.json()) as { changed: boolean; skippedAudit: boolean };
    expect(bNoopData.changed).toBe(false);
    expect(bNoopData.skippedAudit).toBe(true);
    expect(webhookCalls.length).toBe(0);

    // Silent save (`silent: true`) -> writes KV audit (with silent: true) but sends ZERO Discord webhooks
    webhookCalls = [];
    const bSilent = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility-bundle", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          silent: true,
          sections: [{ section: "mods", enabled: false }]
        })
      }),
      env
    );
    expect(bSilent.status).toBe(200);
    expect(webhookCalls.length).toBe(0);

    const logs = (await (
      await handleApiRequest(new Request("https://portal.example/api/admin/audit-logs", { headers: { Cookie: ownerCookie } }), env)
    ).json()) as { items: Array<{ silent?: boolean }> };
    expect(logs.items[0].silent).toBe(true);
  });

  it("6. defers changelog until packwiz.yml HMAC callback, enforces one-way hiddenUntilUnlocked, dual public URLs & owner delete", async () => {
    const cbEnv = makeEnv(kv, { PACKWIZ_CALLBACK_SECRET: "super-secret-callback-key-32bytes" });
    const { cookie: ownerCookie } = await loginOwner(cbEnv);

    // Verify packwiz.yml checks PACKWIZ_CALLBACK_SECRET before calling callback
    const fsModName = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsModName)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const packwizWorkflowSource = fsMod.readFileSync(
      new URL("../../.github/workflows/packwiz.yml", import.meta.url),
      "utf-8"
    );
    expect(packwizWorkflowSource).toContain("PACKWIZ_CALLBACK_SECRET");
    expect(packwizWorkflowSource).toContain("/api/internal/packwiz-callback");
    expect(packwizWorkflowSource).toContain("exit 0");

    // 6a. Normal publish (unmasked): deferred until callback, then posts dual public URLs without Mainland/Overseas labels
    webhookCalls = [];
    const syncRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [{ op: "url_add_mod", url: "https://example.com/a.jar", name: "Mod A", side: "both" }]
        })
      }),
      cbEnv
    );
    expect(syncRes.status).toBe(200);
    const syncData = (await syncRes.json()) as { publishId: string; deferredChangelog: boolean };
    expect(syncData.deferredChangelog).toBe(true);
    // Changelog is STILL empty before callback, and NO public Discord sent yet
    const clBefore = (await (await handleApiRequest(new Request("https://portal.example/api/changelog"), cbEnv)).json()) as {
      total: number;
    };
    expect(clBefore.total).toBe(0);
    expect(webhookCalls.some((w) => w.url === cbEnv.PUBLIC_DISCORD_WEBHOOK_URL)).toBe(false);

    // Invalid signature -> 401
    const badCb = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/internal/packwiz-callback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Packwiz-Signature": "sha256=" + "0".repeat(64) },
        body: JSON.stringify({ publishId: syncData.publishId })
      }),
      cbEnv
    );
    expect(badCb.status).toBe(401);

    // Valid HMAC signature -> writes changelog & sends public Discord with both primary & backup URLs
    const cbBody = JSON.stringify({ publishId: syncData.publishId, commitSha: "abc1234" });
    const sig = await signHmacHex(cbBody, cbEnv.PACKWIZ_CALLBACK_SECRET!);
    const okCb = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/internal/packwiz-callback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Packwiz-Signature": `sha256=${sig}` },
        body: cbBody
      }),
      cbEnv
    );
    expect(okCb.status).toBe(200);
    const okCbData = (await okCb.json()) as { changelogEntryId: string };
    expect(okCbData.changelogEntryId).toBeTruthy();

    // Replay same callback -> 404 (single-use)
    const replayCb = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/internal/packwiz-callback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Packwiz-Signature": `sha256=${sig}` },
        body: cbBody
      }),
      cbEnv
    );
    expect(replayCb.status).toBe(404);

    // Public Discord embed has both URLs and NO Mainland/Overseas labels
    const pubCalls = webhookCalls.filter((w) => w.url === cbEnv.PUBLIC_DISCORD_WEBHOOK_URL);
    expect(pubCalls.length).toBe(1);
    const pubStr = JSON.stringify(pubCalls[0].body);
    expect(pubStr).toContain(PORTAL_PRIMARY_URL);
    expect(pubStr).toContain(PORTAL_BACKUP_URL);
    expect(pubStr).not.toContain("中港");
    expect(pubStr).not.toContain("海外");

    // 6b. Masked publish -> hiddenUntilUnlocked=true, no public Discord -> unlock is permanent even after re-masking
    await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ enabled: true, silent: true })
      }),
      cbEnv
    );

    webhookCalls = [];
    const maskedSync = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [{ op: "url_add_mod", url: "https://example.com/secret.jar", name: "Secret Mod", side: "both" }]
        })
      }),
      cbEnv
    );
    const msData = (await maskedSync.json()) as { publishId: string; hiddenUntilUnlocked: boolean };
    expect(msData.hiddenUntilUnlocked).toBe(true);

    const msBody = JSON.stringify({ publishId: msData.publishId });
    const msSig = await signHmacHex(msBody, cbEnv.PACKWIZ_CALLBACK_SECRET!);
    await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/internal/packwiz-callback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Packwiz-Signature": `sha256=${msSig}` },
        body: msBody
      }),
      cbEnv
    );
    // No public Discord notification for masked publish
    expect(webhookCalls.some((w) => w.url === cbEnv.PUBLIC_DISCORD_WEBHOOK_URL)).toBe(false);

    // Public changelog hides Secret Mod while mods is locked
    const clLocked = (await (await handleApiRequest(new Request("https://portal.example/api/changelog"), cbEnv)).json()) as {
      items: Array<{ summaryZh: string }>;
    };
    expect(clLocked.items.some((e) => e.summaryZh.includes("Secret Mod"))).toBe(false);

    // Close mods mask -> permanently unlocks Secret Mod
    await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ enabled: false, silent: true })
      }),
      cbEnv
    );
    const clUnlocked = (await (await handleApiRequest(new Request("https://portal.example/api/changelog"), cbEnv)).json()) as {
      items: Array<{ id: string; summaryZh: string }>;
    };
    expect(clUnlocked.items.some((e) => e.summaryZh.includes("Secret Mod"))).toBe(true);

    // Re-enable mods mask -> previously unlocked entry stays permanently visible (one-way unlock!)
    await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility/mods", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ enabled: true, silent: true })
      }),
      cbEnv
    );
    const clRelocked = (await (await handleApiRequest(new Request("https://portal.example/api/changelog"), cbEnv)).json()) as {
      items: Array<{ id: string; summaryZh: string }>;
    };
    expect(clRelocked.items.some((e) => e.summaryZh.includes("Secret Mod"))).toBe(true);

    // Owner deletes single changelog entry
    const delCl = await handleApiRequest(
      new Request(`https://portal.example/api/admin/changelog/${okCbData.changelogEntryId}`, {
        method: "DELETE",
        headers: { Cookie: ownerCookie }
      }),
      cbEnv
    );
    expect(delCl.status).toBe(200);
  });

  it("7. manages launcher_verified_status KV with exact zh/en audit wording, security headers & Origin allowlist", async () => {
    const { cookie: ownerCookie } = await loginOwner(env);

    // Update launcher verified statuses
    const upRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/launcher-status", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          statuses: { prism: "verified", tlauncher: "issue" }
        })
      }),
      env
    );
    expect(upRes.status).toBe(200);

    // Public /api/config returns launcherVerifiedStatus + security headers
    const cfgRes = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    expect(cfgRes.headers.get("X-Frame-Options")).toBe("DENY");
    expect(cfgRes.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    const cfg = (await cfgRes.json()) as { launcherVerifiedStatus: Record<string, string> };
    expect(cfg.launcherVerifiedStatus.prism).toBe("verified");
    expect(cfg.launcherVerifiedStatus.tlauncher).toBe("issue");
    expect(cfg.launcherVerifiedStatus.official).toBe("untested");

    // Audit log wording uses exact Chinese ("已實測 / 待實測 / 異常待修") and English ("Verified / Untested / Degraded")
    const logs = (await (
      await handleApiRequest(new Request("https://portal.example/api/admin/audit-logs", { headers: { Cookie: ownerCookie } }), env)
    ).json()) as { items: Array<{ summaryZh: string; summaryEn: string }> };
    expect(logs.items[0].summaryZh).toContain("已實測");
    expect(logs.items[0].summaryZh).toContain("異常待修");
    expect(logs.items[0].summaryEn).toContain("Verified");
    expect(logs.items[0].summaryEn).toContain("Degraded");

    // HTML response via injectDynamicOriginMeta carries X-Frame-Options & CSP frame-ancestors 'none'
    const htmlRes = await injectDynamicOriginMeta(
      new Response('<html><head><meta property="og:url" content="/" /></head></html>', {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      }),
      PORTAL_PRIMARY_URL
    );
    expect(htmlRes.headers.get("X-Frame-Options")).toBe("DENY");
    expect(htmlRes.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");

    // Origin allowlist blocks evil Origin and blocks missing Origin on production host
    const evilOrigin = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/auth/logout", {
        method: "POST",
        headers: { Origin: "https://evil.example" }
      }),
      env
    );
    expect(evilOrigin.status).toBe(403);

    const missingProdOrigin = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/auth/logout", {
        method: "POST"
      }),
      env
    );
    expect(missingProdOrigin.status).toBe(403);

    const allowedProdOrigin = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/auth/logout", {
        method: "POST",
        headers: { Origin: PORTAL_PRIMARY_URL.replace(/\/$/, "") }
      }),
      env
    );
    expect(allowedProdOrigin.status).toBe(200);
  });

  it("8. serves cached mcstatus.io server-status without leaking IP, supports 30s one-time cross-domain login relay & strict Mirror proxy", async () => {
    const { cookie: ownerCookie } = await loginOwner(env, true);

    // Seed secret primary & backup server addresses
    await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          address: "primary.secret.internal:25565",
          backupAddress: "backup.secret.internal:25565"
        })
      }),
      env
    );

    const st1Res = await handleApiRequest(new Request("https://portal.example/api/server-status"), env);
    expect(st1Res.status).toBe(200);
    const st1Text = await st1Res.text();
    // MUST NOT leak secret addresses
    expect(st1Text).not.toContain("secret.internal");
    const st1 = JSON.parse(st1Text) as {
      visible: boolean;
      cached: boolean;
      primary: { online: boolean; playersOnline: number; version?: string };
      backup: { online: boolean };
    };
    expect(st1.visible).toBe(true);
    expect(st1.cached).toBe(false);
    expect(st1.primary.online).toBe(true);
    expect(st1.primary.playersOnline).toBe(4);
    expect(st1.backup.online).toBe(false);

    // Second call hits 45-60s KV cache
    const st2 = (await (await handleApiRequest(new Request("https://portal.example/api/server-status"), env)).json()) as {
      cached: boolean;
    };
    expect(st2.cached).toBe(true);

    // Cross-domain login relay (.jt257.is-a.dev -> .pages.dev)
    const createRelay = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.jt257.is-a.dev/api/auth/relay/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: PORTAL_PRIMARY_URL.replace(/\/$/, ""),
          Cookie: ownerCookie
        },
        body: JSON.stringify({ targetOrigin: PORTAL_BACKUP_URL.replace(/\/$/, "") })
      }),
      env
    );
    expect(createRelay.status).toBe(200);
    const relayData = (await createRelay.json()) as { code: string; expiresIn: number };
    expect(relayData.expiresIn).toBe(30);

    // Redeem once on backup domain -> gets 400d Remember-Me cookie
    const redeem1 = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.pages.dev/api/auth/relay/redeem", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: PORTAL_BACKUP_URL.replace(/\/$/, "")
        },
        body: JSON.stringify({ code: relayData.code })
      }),
      env
    );
    expect(redeem1.status).toBe(200);
    expect(redeem1.headers.get("Set-Cookie")).toContain("Max-Age=34560000");

    // Replaying same relay code fails (401)
    const redeem2 = await handleApiRequest(
      new Request("https://justintse257mtr-server-web.pages.dev/api/auth/relay/redeem", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: PORTAL_BACKUP_URL.replace(/\/$/, "")
        },
        body: JSON.stringify({ code: relayData.code })
      }),
      env
    );
    expect(redeem2.status).toBe(401);

    // Mirror proxy allowlist & anti-SSRF
    const rawOk = await handleMirrorRequest(new Request("https://portal.example/mirror/raw/pack.toml"), env);
    expect(rawOk.status).toBe(200);
    expect(rawOk.headers.get("X-Frame-Options")).toBe("DENY");

    const rawBlockedPortal = await handleMirrorRequest(
      new Request("https://portal.example/mirror/raw/portal/package.json"),
      env
    );
    expect(rawBlockedPortal.status).toBe(403);

    const rawBlockedDot = await handleMirrorRequest(
      new Request("https://portal.example/mirror/raw/.github/workflows/packwiz.yml"),
      env
    );
    expect(rawBlockedDot.status).toBe(403);

    const relOk = await handleMirrorRequest(
      new Request("https://portal.example/mirror/release/resourcepacks/good.zip"),
      env
    );
    expect(relOk.status).toBe(200);
    expect(await relOk.text()).toBe("ZIPDATA");

    const relBlockedSsrf = await handleMirrorRequest(
      new Request("https://portal.example/mirror/release/resourcepacks/evil.zip"),
      env
    );
    expect(relBlockedSsrf.status).toBe(502);
  });
});
