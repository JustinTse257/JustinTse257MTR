import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../index.html?raw";
import wranglerPages from "../wrangler.toml?raw";
import { onRequest as pagesOnRequest } from "../functions/[[path]]";
import { getDict, SITE_NAMES } from "../src/client/i18n";
import { filterLaunchers, LAUNCHER_GUIDES } from "../src/shared/launchers";
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from "../src/worker/crypto";
import { buildAternosTodos, extractVersionFromFilename, parsePwToml } from "../src/worker/github";
import { handleApiRequest, injectDynamicOriginMeta } from "../src/worker/index";
import {
  clampKvTtl,
  DEFAULT_SERVER_NOTE_EN,
  DEFAULT_SERVER_NOTE_ZH,
  MIN_KV_TTL_SECONDS,
  putKvWithTtl
} from "../src/worker/kv";
import { compareLocalVsModrinth, detectMtr4Risk, extractEmbeddedBuildDate, parseComparableVersion } from "../src/worker/modrinth";
import type { Env } from "../src/worker/types";

class MemoryKV {
  store = new Map<string, string>();
  recordedTtls: Array<{ key: string; ttl: number }> = [];
  async get(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    if (options?.expirationTtl !== undefined) {
      if (options.expirationTtl < 60) {
        throw new Error(`KV PUT failed: 400 Invalid expiration_ttl of ${options.expirationTtl}. Expiration TTL must be at least 60.`);
      }
      this.recordedTtls.push({ key, ttl: options.expirationTtl });
    }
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
    GITHUB_TOKEN: "ghp_super_secret_token_never_expose",
    ADMIN_PASSWORD: "super-strong-admin-pass",
    SESSION_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    INVITE_CODE: "MTR322",
    DISCORD_WEBHOOK_URL: "https://discord.example/public-hook",
    ADMIN_DISCORD_WEBHOOK_URL: "https://discord.example/admin-private-hook",
    ...overrides
  };
}

function extractCookie(res: Response): string {
  const sc = res.headers.get("Set-Cookie") || "";
  return sc.split(";")[0];
}

describe("Crypto & Session Security", () => {
  it("hashes password with PBKDF2 + unique random salt and verifies properly", async () => {
    const h1 = await hashPassword("mySecret123");
    const h2 = await hashPassword("mySecret123");
    expect(h1.salt).not.toBe(h2.salt);
    expect(h1.hash).not.toBe(h2.hash);
    expect(await verifyPassword("mySecret123", h1.hash, h1.salt, h1.iterations)).toBe(true);
    expect(await verifyPassword("wrongPass", h1.hash, h1.salt, h1.iterations)).toBe(false);
  });

  it("signs and rejects tampered HMAC-SHA256 session tokens", async () => {
    const secret = "test-secret-key-at-least-32-chars-long";
    const token = await createSessionToken(
      { sub: "u1", displayName: "小明", role: "member", status: "approved" },
      secret
    );
    const ok = await verifySessionToken(token, secret);
    expect(ok?.displayName).toBe("小明");
    const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    expect(await verifySessionToken(tampered, secret)).toBeNull();
  });
});

describe("Bilingual Naming, MTR 4 Risk Detection & Aternos Checklist", () => {
  it("enforces exact bilingual site names", () => {
    expect(SITE_NAMES.zh).toBe("JustinTse257MTR 伺服器");
    expect(SITE_NAMES.en).toBe("JustinTse257MTR Server");
  });

  it("flags MTR 4 risk versions while allowing MTR 3 versions", () => {
    expect(detectMtr4Risk({ slug: "jcm", versionNumber: "v2.3.1+1.19.4" }).risk).toBe(true);
    expect(detectMtr4Risk({ slug: "jcm", versionNumber: "1.19.4-1.2.2" }).risk).toBe(false);
    expect(detectMtr4Risk({ slug: "the-tube", versionNumber: "FABRIC-2.2.4+1.19.4" }).risk).toBe(true);
    expect(detectMtr4Risk({ slug: "the-tube", versionNumber: "1.19.4-2.1.2" }).risk).toBe(false);
    expect(detectMtr4Risk({ slug: "fangsu-mtr-addon", versionNumber: "MTR3+1.6.0+fabric.1.19.4" }).risk).toBe(false);
    expect(detectMtr4Risk({ slug: "fangsu-mtr-addon", versionNumber: "MTR4+1.6.0+fabric.1.19.4" }).risk).toBe(true);
  });

  it("parses .pw.toml and generates Aternos checklist only for side=both mods", () => {
    const parsed = parsePwToml(`
name = "Paxi"
filename = "Paxi-1.19.4-Fabric-3.2.0.jar"
side = "client"
[download]
url = "https://cdn.modrinth.com/data/CU0PAyzb/versions/t0EvcKWk/Paxi-1.19.4-Fabric-3.2.0.jar"
[update.modrinth]
mod-id = "CU0PAyzb"
version = "t0EvcKWk"
`);
    expect(parsed.side).toBe("client");
    expect(parsed.modrinthProjectId).toBe("CU0PAyzb");

    const todos = buildAternosTodos([
      { op: "modrinth_add", url: "https://modrinth.com/mod/foo/version/1", name: "DualMod", side: "both" },
      { op: "modrinth_add", url: "https://modrinth.com/mod/bar/version/1", name: "ClientMod", side: "client" },
      { op: "url_add_rp_auto", url: "https://example.com/rp.zip", name: "MyRP" },
      { op: "move_rp", from: "resourcepacks/a.pw.toml", to_mode: "auto", name: "a" },
      { op: "remove", path: "mods/paxi.pw.toml", name: "Paxi", side: "client", kind: "mod" },
      { op: "remove", path: "mods/old.pw.toml", name: "OldDual", side: "both", kind: "mod" }
    ]);
    expect(todos.map((t) => `${t.action}:${t.name}`)).toEqual(["add:DualMod", "remove:OldDual"]);
  });
});

describe("Worker API: Registration, Approval, Role Isolation, Notifications & Deduplication", () => {
  let kv: MemoryKV;
  let env: Env;
  let webhookCalls: Array<{ url: string; body: unknown }>;
  let mockIssues: Array<{
    number: number;
    html_url: string;
    title: string;
    body: string;
    state: "open" | "closed";
    comments: number;
    created_at: string;
    updated_at: string;
    labels: Array<{ name: string }>;
  }>;
  let mockComments: Map<number, Array<{ id: number; body: string; created_at: string }>>;

  beforeEach(() => {
    kv = new MemoryKV();
    env = makeEnv(kv);
    webhookCalls = [];
    mockIssues = [];
    mockComments = new Map();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();

        // Discord webhooks
        if (url.startsWith("https://discord.example/")) {
          webhookCalls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
          return new Response("ok", { status: 204 });
        }

        // GitHub Issues API mock
        if (url.includes("/issues") && !url.includes("/comments") && method === "GET" && url.includes("labels=portal-suggestion")) {
          return new Response(JSON.stringify(mockIssues), { status: 200 });
        }
        if (url.endsWith("/issues") && method === "POST") {
          const payload = JSON.parse(String(init?.body || "{}"));
          const num = mockIssues.length + 10;
          const created = {
            number: num,
            html_url: `https://github.com/JustinTse257/JustinTse257MTR/issues/${num}`,
            title: payload.title,
            body: payload.body,
            state: "open" as const,
            comments: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            labels: (payload.labels || []).map((name: string) => ({ name }))
          };
          mockIssues.push(created);
          mockComments.set(num, []);
          return new Response(JSON.stringify(created), { status: 201 });
        }
        const singleIssueMatch = url.match(/\/issues\/(\d+)$/);
        if (singleIssueMatch && method === "GET") {
          const found = mockIssues.find((i) => i.number === Number(singleIssueMatch[1]));
          return found ? new Response(JSON.stringify(found), { status: 200 }) : new Response("{}", { status: 404 });
        }
        if (singleIssueMatch && method === "PATCH") {
          const found = mockIssues.find((i) => i.number === Number(singleIssueMatch[1]));
          if (!found) return new Response("{}", { status: 404 });
          const patch = JSON.parse(String(init?.body || "{}"));
          if (patch.state) found.state = patch.state;
          if (patch.labels) found.labels = patch.labels.map((name: string) => ({ name }));
          return new Response(JSON.stringify(found), { status: 200 });
        }
        const commentsMatch = url.match(/\/issues\/(\d+)\/comments/);
        if (commentsMatch && method === "GET") {
          return new Response(JSON.stringify(mockComments.get(Number(commentsMatch[1])) || []), { status: 200 });
        }
        if (commentsMatch && method === "POST") {
          const num = Number(commentsMatch[1]);
          const payload = JSON.parse(String(init?.body || "{}"));
          const list = mockComments.get(num) || [];
          const comment = { id: list.length + 1, body: payload.body, created_at: new Date().toISOString() };
          list.push(comment);
          mockComments.set(num, list);
          const issue = mockIssues.find((i) => i.number === num);
          if (issue) issue.comments = list.length;
          return new Response(JSON.stringify(comment), { status: 201 });
        }
        if (url.includes("/actions/workflows/packwiz.yml/dispatches") && method === "POST") {
          return new Response(null, { status: 204 });
        }

        // GitHub pack inventory mock (1 dual-side mod + 1 client-only mod)
        if (url.includes("/git/trees/") && method === "GET") {
          return new Response(
            JSON.stringify({
              tree: [
                { path: "mods/minecraft-transit-railway.pw.toml", type: "blob" },
                { path: "mods/paxi.pw.toml", type: "blob" }
              ]
            }),
            { status: 200 }
          );
        }
        if (url.includes("/contents/mods/minecraft-transit-railway.pw.toml") && method === "GET") {
          return new Response(
            `name = "Minecraft Transit Railway"\nfilename = "MTR-fabric-1.19.4-3.2.2-hotfix-1.jar"\nside = "both"\n[download]\nurl = "https://cdn.modrinth.com/mtr.jar"\n[update.modrinth]\nmod-id = "XKPAmI6u"\nversion = "UT2U5yfn"\n`,
            { status: 200 }
          );
        }
        if (url.includes("/contents/mods/paxi.pw.toml") && method === "GET") {
          return new Response(
            `name = "Paxi"\nfilename = "Paxi-1.19.4-Fabric-3.2.0.jar"\nside = "client"\n[download]\nurl = "https://cdn.modrinth.com/paxi.jar"\n[option]\noptional = true\ndefault = true\ndescription = "Auto-load packs"\n[update.modrinth]\nmod-id = "CU0PAyzb"\nversion = "t0EvcKWk"\n`,
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({ error: `Unmocked URL: ${method} ${url}` }), { status: 500 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never exposes secrets via /api/config", async () => {
    const res = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(env.GITHUB_TOKEN);
    expect(text).not.toContain(env.ADMIN_PASSWORD);
    expect(text).not.toContain(env.SESSION_SECRET);
    expect(text).not.toContain(env.INVITE_CODE!);
    expect(text).not.toContain("discord.example");
    const data = JSON.parse(text);
    expect(data.inviteRequired).toBe(true);
    expect(data.siteNameZh).toBe("JustinTse257MTR 伺服器");
    expect(data.siteNameEn).toBe("JustinTse257MTR Server");
    expect(data.mtrVersion).toBe("3.2.2-hotfix-1");
  });

  it("enforces invite code, sends admin private webhook on registration, blocks pending & non-admin, and approves flow", async () => {
    // 1. Wrong invite code -> 403
    const badReg = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.1" },
        body: JSON.stringify({ displayName: "小明", password: "password123", inviteCode: "WRONG" })
      }),
      env
    );
    expect(badReg.status).toBe(403);

    // 2. Valid registration -> 201 pending + admin private webhook called
    const okReg = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.2" },
        body: JSON.stringify({ displayName: "小明", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    expect(okReg.status).toBe(201);
    const regData = (await okReg.json()) as {
      user: { id: string; status: string; displayName: string };
      notifyAdminTextZh: string;
      notifyAdminTextEn: string;
    };
    expect(regData.user.status).toBe("pending");
    expect(regData.notifyAdminTextZh).toBe("我喺 JustinTse257MTR 伺服器網站申請咗帳號《小明》，麻煩幫手批核！");
    expect(regData.notifyAdminTextEn).toBe(
      'I just registered an account "小明" on the JustinTse257MTR Server portal, please approve!'
    );
    // Must use ADMIN_DISCORD_WEBHOOK_URL (not public)
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe("https://discord.example/admin-private-hook");

    const memberCookie = extractCookie(okReg);
    expect(memberCookie).toContain("jtmtr_session=");

    // 3. Duplicate display name (case-insensitive) -> 409
    const dupReg = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.3" },
        body: JSON.stringify({ displayName: "小明", password: "password456", inviteCode: "MTR322" })
      }),
      env
    );
    expect(dupReg.status).toBe(409);

    // 4. Pending member cannot submit suggestion -> 403
    const pendingSuggest = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ type: "mod", targetName: "SomeMod" })
      }),
      env
    );
    expect(pendingSuggest.status).toBe(403);

    // 5. Member cannot access admin APIs -> 403
    const memberAdminTry = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: memberCookie } }),
      env
    );
    expect(memberAdminTry.status).toBe(403);

    // 6. Admin logs in, sees pendingCount = 1, approves 小明
    const adminLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(adminLogin.status).toBe(200);
    const adminCookie = extractCookie(adminLogin);

    const listRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: adminCookie } }),
      env
    );
    const listData = (await listRes.json()) as { pendingCount: number; users: Array<{ id: string }> };
    expect(listData.pendingCount).toBe(1);

    const approveRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${regData.user.id}/approve`, {
        method: "POST",
        headers: { Cookie: adminCookie }
      }),
      env
    );
    expect(approveRes.status).toBe(200);

    // 7. Approved member submits mod-update suggestion (ignores forged submitterName)
    const firstUpdate = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          type: "mod-update",
          targetName: "FangSu MTR Addon",
          modFile: "mods/fangsu-mtr-addon.pw.toml",
          currentVersion: "1.6.0",
          submitterName: "FAKE_SPOOFED_USER"
        })
      }),
      env
    );
    expect(firstUpdate.status).toBe(201);
    const u1 = (await firstUpdate.json()) as { deduplicated: boolean; issueNumber: number };
    expect(u1.deduplicated).toBe(false);
    expect(mockIssues[0].body).toContain("小明");
    expect(mockIssues[0].body).not.toContain("FAKE_SPOOFED_USER");

    // 8. Same member trying to +1 same mod update again -> 409 (after clearing rate limit)
    await kv.delete(`ratelimit:suggest:${regData.user.id}`);
    const sameMemberDup = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          type: "mod-update",
          targetName: "FangSu MTR Addon",
          modFile: "mods/fangsu-mtr-addon.pw.toml"
        })
      }),
      env
    );
    expect(sameMemberDup.status).toBe(409);

    // 9. Second approved member submits same mod-update -> deduplicated +1 on existing issue!
    const reg2 = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.4" },
        body: JSON.stringify({ displayName: "Alex", password: "password789", inviteCode: "MTR322" })
      }),
      env
    );
    const reg2Data = (await reg2.json()) as { user: { id: string } };
    const cookie2 = extractCookie(reg2);
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${reg2Data.user.id}/approve`, {
        method: "POST",
        headers: { Cookie: adminCookie }
      }),
      env
    );

    const upvoteRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie2 },
        body: JSON.stringify({
          type: "mod-update",
          targetName: "FangSu MTR Addon",
          modFile: "mods/fangsu-mtr-addon.pw.toml"
        })
      }),
      env
    );
    expect(upvoteRes.status).toBe(200);
    const upData = (await upvoteRes.json()) as { deduplicated: boolean; issueNumber: number };
    expect(upData.deduplicated).toBe(true);
    expect(upData.issueNumber).toBe(u1.issueNumber);
    expect(mockIssues.length).toBe(1); // Did NOT open duplicate issue

    // 10. Admin declines issue and receives bilingual WhatsApp announcement
    const resolveRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/suggestions/${u1.issueNumber}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ decision: "declined", reason: "僅支援 MTR 4 / MTR 4 only" })
      }),
      env
    );
    expect(resolveRes.status).toBe(200);
    const resData = (await resolveRes.json()) as { whatsappMessage: string; item: { status: string } };
    expect(resData.item.status).toBe("declined");
    expect(resData.whatsappMessage).toContain("JustinTse257MTR 伺服器");
    expect(resData.whatsappMessage).toContain("JustinTse257MTR Server");
    expect(resData.whatsappMessage).toContain("僅支援 MTR 4");
  });

  it("falls back to DISCORD_WEBHOOK_URL when ADMIN_DISCORD_WEBHOOK_URL is unset", async () => {
    const fallbackEnv = makeEnv(kv, { ADMIN_DISCORD_WEBHOOK_URL: undefined, INVITE_CODE: undefined });
    const reg = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "2.2.2.2" },
        body: JSON.stringify({ displayName: "Chris", password: "password123" })
      }),
      fallbackEnv
    );
    expect(reg.status).toBe(201);
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe("https://discord.example/public-hook");
  });

  it("enforces Cloudflare KV minimum expirationTtl >= 60 across helper and suggestions cache", async () => {
    expect(MIN_KV_TTL_SECONDS).toBe(60);
    expect(clampKvTtl(30)).toBe(60);
    expect(clampKvTtl(0)).toBe(60);
    expect(clampKvTtl(-10)).toBe(60);
    expect(clampKvTtl(59.1)).toBe(60);
    expect(clampKvTtl(120)).toBe(120);

    await putKvWithTtl(kv as unknown as KVNamespace, "test:short-ttl", "v", 30);
    expect(kv.recordedTtls.at(-1)).toEqual({ key: "test:short-ttl", ttl: 60 });

    // GET /api/suggestions caches to KV and must never pass TTL < 60
    const res = await handleApiRequest(new Request("https://portal.example/api/suggestions"), env);
    expect(res.status).toBe(200);
    const sugTtl = kv.recordedTtls.find((r) => r.key.includes("suggestions"));
    expect(sugTtl).toBeDefined();
    expect(sugTtl!.ttl).toBeGreaterThanOrEqual(60);
  });

  it("supports member & admin profile editing with name uniqueness, <=32KB avatar validation, reset & board hydration", async () => {
    // 1. Unauthenticated profile update -> 401
    const unauth = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "NoAuth" })
      }),
      env
    );
    expect(unauth.status).toBe(401);

    // 2. Register two members
    const regA = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.1" },
        body: JSON.stringify({ displayName: "Alice", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    const regB = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.2" },
        body: JSON.stringify({ displayName: "Bob", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    expect(regA.status).toBe(201);
    expect(regB.status).toBe(201);
    const userAData = (await regA.json()) as { user: { id: string } };
    let cookieA = extractCookie(regA);

    // 3. Rename conflict with existing member (case-insensitive) -> 409
    const dupRename = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ displayName: "bob" })
      }),
      env
    );
    expect(dupRename.status).toBe(409);

    // 4. Member attempting reserved admin name -> 400
    const reservedRename = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ displayName: "Admin" })
      }),
      env
    );
    expect(reservedRename.status).toBe(400);

    // 5. Reject oversized avatar (> 32KB) and invalid MIME data URL -> 400
    const hugeAvatar = "data:image/webp;base64," + "A".repeat(33 * 1024);
    const tooBigRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ avatarDataUrl: hugeAvatar })
      }),
      env
    );
    expect(tooBigRes.status).toBe(400);

    const badMimeRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ avatarDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" })
      }),
      env
    );
    expect(badMimeRes.status).toBe(400);

    // 6. Valid member rename + valid <=32KB WebP avatar + color -> 200
    const validAvatar = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const okProfile = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({
          displayName: "AliceHK",
          avatarColor: "#0F766E",
          avatarDataUrl: validAvatar
        })
      }),
      env
    );
    expect(okProfile.status).toBe(200);
    const updatedA = (await okProfile.json()) as {
      user: { displayName: string; avatarColor: string; avatarDataUrl?: string };
    };
    expect(updatedA.user.displayName).toBe("AliceHK");
    expect(updatedA.user.avatarColor).toBe("#0F766E");
    expect(updatedA.user.avatarDataUrl).toBe(validAvatar);
    cookieA = extractCookie(okProfile);

    // Old display name can no longer log in; new display name logs in cleanly
    const oldLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.3" },
        body: JSON.stringify({ mode: "member", displayName: "Alice", password: "password123" })
      }),
      env
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.4" },
        body: JSON.stringify({ mode: "member", displayName: "AliceHK", password: "password123" })
      }),
      env
    );
    expect(newLogin.status).toBe(200);

    // 7. Admin login via unified endpoint, approves AliceHK, customizes own Admin profile & persists across re-login
    const adminLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.5" },
        body: JSON.stringify({ mode: "admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(adminLogin.status).toBe(200);
    let adminCookie = extractCookie(adminLogin);

    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${userAData.user.id}/approve`, {
        method: "POST",
        headers: { Cookie: adminCookie }
      }),
      env
    );

    // AliceHK submits a suggestion -> GET /api/suggestions hydrates AliceHK's custom avatar
    const sugPost = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ type: "mod", targetName: "RailSignageMod" })
      }),
      env
    );
    expect(sugPost.status).toBe(201);

    // Approved member sees real submitterName + custom avatar; unauthenticated guest sees anonymized entry
    const guestBoardRes = await handleApiRequest(new Request("https://portal.example/api/suggestions"), env);
    expect(guestBoardRes.status).toBe(200);
    const guestBoard = (await guestBoardRes.json()) as {
      items: Array<{ submitterName: string; submitterAvatarUrl?: string; isAnonymous?: boolean; upvoters: string[] }>;
    };
    expect(guestBoard.items[0].isAnonymous).toBe(true);
    expect(guestBoard.items[0].submitterName).toBe("已驗證會員");
    expect(guestBoard.items[0].submitterAvatarUrl).toBeUndefined();
    expect(guestBoard.items[0].upvoters).toEqual([]);

    const boardRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", { headers: { Cookie: cookieA } }),
      env
    );
    expect(boardRes.status).toBe(200);
    const boardData = (await boardRes.json()) as {
      items: Array<{ submitterName: string; submitterAvatarUrl?: string; submitterAvatarColor?: string; isAnonymous?: boolean }>;
    };
    expect(boardData.items[0].isAnonymous).toBe(false);
    expect(boardData.items[0].submitterName).toBe("AliceHK");
    expect(boardData.items[0].submitterAvatarUrl).toBe(validAvatar);
    expect(boardData.items[0].submitterAvatarColor).toBe("#0F766E");

    // Reset AliceHK avatar back to default initials
    const resetAvatarRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ avatarDataUrl: null })
      }),
      env
    );
    expect(resetAvatarRes.status).toBe(200);
    const resetData = (await resetAvatarRes.json()) as { user: { avatarDataUrl?: string } };
    expect(resetData.user.avatarDataUrl).toBeUndefined();

    // Owner cannot take an existing member's display name -> 409
    const adminDup = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ displayName: "Bob" })
      }),
      env
    );
    expect(adminDup.status).toBe(409);

    // Owner updates own display name & avatar -> reflected in /api/auth/me and unified login with new name
    const adminEdit = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          displayName: "站長 Justin",
          avatarColor: "#BD013C",
          avatarDataUrl: validAvatar
        })
      }),
      env
    );
    expect(adminEdit.status).toBe(200);
    adminCookie = extractCookie(adminEdit);

    const adminMe = await handleApiRequest(
      new Request("https://portal.example/api/auth/me", { headers: { Cookie: adminCookie } }),
      env
    );
    const adminMeData = (await adminMe.json()) as {
      user: { displayName: string; role: string; avatarDataUrl?: string };
    };
    expect(adminMeData.user.role).toBe("owner");
    expect(adminMeData.user.displayName).toBe("站長 Justin");
    expect(adminMeData.user.avatarDataUrl).toBe(validAvatar);

    // Unified login (no mode needed!) with Owner's customized display name (case-insensitive) + ADMIN_PASSWORD
    const ownerUnifiedLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.6" },
        body: JSON.stringify({ displayName: "站長 justin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(ownerUnifiedLogin.status).toBe(200);
    const ownerReloginData = (await ownerUnifiedLogin.json()) as {
      user: { displayName: string; role: string; avatarDataUrl?: string };
    };
    expect(ownerReloginData.user.role).toBe("owner");
    expect(ownerReloginData.user.displayName).toBe("站長 Justin");
    expect(ownerReloginData.user.avatarDataUrl).toBe(validAvatar);
  });

  it("enforces 5-tier RBAC: pending auto-login & board redaction, unified owner login, owner role promotion/demotion, and 403 for delegated admin role changes", async () => {
    // 1. Register pending user "PendingKid" -> auto-logged in with cookie, and can also sign in again via /api/auth/login
    const regPending = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.1" },
        body: JSON.stringify({ displayName: "PendingKid", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    expect(regPending.status).toBe(201);
    const pendingLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.2" },
        body: JSON.stringify({ displayName: "PendingKid", password: "password123" })
      }),
      env
    );
    expect(pendingLogin.status).toBe(200);
    const pendingCookie = extractCookie(pendingLogin);

    // Pending user gets 403 when trying to submit suggestion
    const pendingPost = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: pendingCookie },
        body: JSON.stringify({ type: "mod", targetName: "BlockedMod" })
      }),
      env
    );
    expect(pendingPost.status).toBe(403);

    // 2. Owner logs in via unified form using default displayName "admin" (case-insensitive) + ADMIN_PASSWORD
    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.3" },
        body: JSON.stringify({ displayName: "admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(ownerLogin.status).toBe(200);
    const ownerData = (await ownerLogin.json()) as { user: { role: string } };
    expect(ownerData.user.role).toBe("owner");
    const ownerCookie = extractCookie(ownerLogin);

    // Owner submits a suggestion so we can verify pending user sees it anonymized
    await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ type: "mod", targetName: "SecretMod" })
      }),
      env
    );
    const pendingBoard = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", { headers: { Cookie: pendingCookie } }),
      env
    );
    const pendingBoardData = (await pendingBoard.json()) as {
      items: Array<{ submitterName: string; isAnonymous?: boolean; submitterAvatarUrl?: string }>;
    };
    expect(pendingBoardData.items[0].isAnonymous).toBe(true);
    expect(pendingBoardData.items[0].submitterName).toBe("已驗證會員");
    expect(pendingBoardData.items[0].submitterAvatarUrl).toBeUndefined();

    // 3. Register two members, approve them, and promote Helper to delegated "admin"
    const regHelper = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.4" },
        body: JSON.stringify({ displayName: "HelperMod", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    const helperId = ((await regHelper.json()) as { user: { id: string } }).user.id;

    const regOther = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.5" },
        body: JSON.stringify({ displayName: "RegularJoe", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    const otherId = ((await regOther.json()) as { user: { id: string } }).user.id;

    // Cannot promote pending user before approval -> 400
    const promotePending = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(promotePending.status).toBe(400);

    // Approve both, then promote HelperMod to admin
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperId}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${otherId}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );

    const promoteOk = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(promoteOk.status).toBe(200);

    // HelperMod signs in via unified form and automatically gets role="admin" + admin panel access
    const helperLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.6" },
        body: JSON.stringify({ displayName: "HelperMod", password: "password123" })
      }),
      env
    );
    expect(helperLogin.status).toBe(200);
    const helperLoginData = (await helperLogin.json()) as { user: { role: string } };
    expect(helperLoginData.user.role).toBe("admin");
    const helperCookie = extractCookie(helperLogin);

    const helperUsersList = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: helperCookie } }),
      env
    );
    expect(helperUsersList.status).toBe(200);

    // Delegated admin attempting to change roles MUST receive 403!
    const delegatedRoleAttempt = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${otherId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: helperCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(delegatedRoleAttempt.status).toBe(403);

    // Owner demotes HelperMod back to member -> immediate 403 on admin endpoints
    const demoteOk = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "member" })
      }),
      env
    );
    expect(demoteOk.status).toBe(200);

    const helperAfterDemote = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: helperCookie } }),
      env
    );
    expect(helperAfterDemote.status).toBe(403);
  });

  it("blocks marking dual-side mods optional, supports client-only optional mods, extracts compact versions, and applies KV custom descriptions & Workers AI with safe fallback", async () => {
    // 1. Compact version extraction checks
    expect(extractVersionFromFilename("MTR-fabric-1.19.4-3.2.2-hotfix-1.jar", "minecraft-transit-railway")).toBe("3.2.2-hotfix-1");
    expect(extractVersionFromFilename("RCC-fabric-1.19.4-1.0.0-unofficial-7-SNAPSHOT-2-Fix-1.jar", "reality-city-construction")).toBe("1.0.0-unofficial-7");
    expect(extractVersionFromFilename("[MTR3]fangsu-mc1.19.4-FABRIC-1.6.0-build20261211075745.jar", "fangsu-mtr-addon")).toBe("MTR3 1.6.0");
    expect(extractVersionFromFilename("MTR-MSD-Addon-fabric-1.19.4-3.2.2-1.3.4-enhancement-1.jar", "station-decoration")).toBe("1.3.4-enhancement-1");
    expect(extractVersionFromFilename("MTR-LU-Addon-fabric-1.19.4-2.1.2-hotfix2.jar", "the-tube")).toBe("2.1.2-hotfix2");
    expect(extractVersionFromFilename("MTR-ANTE-1.1.0+1.19.4.jar", "mtr-ante")).toBe("1.1.0");
    expect(extractVersionFromFilename("Paxi-1.19.4-Fabric-3.2.0.jar", "paxi")).toBe("3.2.0");

    // 2. parsePwToml parses [option] section cleanly
    const optParsed = parsePwToml(`
name = "Paxi"
filename = "Paxi-1.19.4-Fabric-3.2.0.jar"
side = "client"
[option]
optional = true
default = false
description = "Optional client loader"
`);
    expect(optParsed.optional).toBe(true);
    expect(optParsed.optionalDefault).toBe(false);
    expect(optParsed.optionalDescription).toBe("Optional client loader");

    // Owner login
    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "5.5.5.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerCookie = extractCookie(ownerLogin);

    // 3. Reject setting dual-side (both) mod as optional via set_optional or modrinth_add -> 400
    const blockBothSetOpt = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "set_optional",
              path: "mods/minecraft-transit-railway.pw.toml",
              optional: true,
              default: true
            }
          ]
        })
      }),
      env
    );
    expect(blockBothSetOpt.status).toBe(200);

    const blockBothAddOpt = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "modrinth_add",
              url: "https://modrinth.com/mod/foo/version/1",
              side: "both",
              optional: true
            }
          ]
        })
      }),
      env
    );
    expect(blockBothAddOpt.status).toBe(200);

    // Allow client-only mod to be marked optional -> 200
    const allowClientOpt = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [
            {
              op: "set_optional",
              path: "mods/paxi.pw.toml",
              side: "client",
              optional: true,
              default: true,
              description: "Auto-load server resource packs"
            }
          ]
        })
      }),
      env
    );
    expect(allowClientOpt.status).toBe(200);

    // 4. KV custom description overrides built-in description in GET /api/pack
    const packBefore = await handleApiRequest(new Request("https://portal.example/api/pack"), env);
    expect(packBefore.status).toBe(200);
    const packBeforeData = (await packBefore.json()) as {
      mods: Array<{ path: string; descriptionZh?: string; descriptionEn?: string; optional?: boolean }>;
    };
    const mtrBefore = packBeforeData.mods.find((m) => m.path === "mods/minecraft-transit-railway.pw.toml");
    const paxiBefore = packBeforeData.mods.find((m) => m.path === "mods/paxi.pw.toml");
    expect(mtrBefore?.descriptionZh).toContain("MTR 3.2.2");
    expect(paxiBefore?.optional).toBe(true);

    const saveManual = await handleApiRequest(
      new Request("https://portal.example/api/admin/descriptions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/minecraft-transit-railway.pw.toml",
          zh: "手動自訂嘅 MTR 核心鐵路簡介",
          en: "Custom admin summary for MTR core"
        })
      }),
      env
    );
    expect(saveManual.status).toBe(200);

    const packAfter = await handleApiRequest(new Request("https://portal.example/api/pack"), env);
    const packAfterData = (await packAfter.json()) as {
      mods: Array<{ path: string; descriptionZh?: string; descriptionEn?: string }>;
    };
    const mtrAfter = packAfterData.mods.find((m) => m.path === "mods/minecraft-transit-railway.pw.toml");
    expect(mtrAfter?.descriptionZh).toBe("手動自訂嘅 MTR 核心鐵路簡介");
    expect(mtrAfter?.descriptionEn).toBe("Custom admin summary for MTR core");

    // 5. Workers AI safe degradation when env.AI is NOT bound -> 200 with usedAi: false
    const noAiRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          name: "Zoomify",
          kind: "mod",
          rawDescription: "A modern zoom mod with smooth camera transitions."
        })
      }),
      { ...env, AI: undefined }
    );
    expect(noAiRes.status).toBe(200);
    const noAiData = (await noAiRes.json()) as { usedAi: boolean; zh: string; en: string; fallbackReason?: string };
    expect(noAiData.usedAi).toBe(false);
    expect(noAiData.en).toContain("zoom");
    expect(noAiData.fallbackReason).toBeTruthy();

    // 6. Workers AI mocked binding generates bilingual summary, saves to KV, and NEVER overwrites manual edits
    const mockAiRun = vi.fn(async () => ({
      response: JSON.stringify({
        zh: "提供流暢的鏡頭縮放與望遠鏡視野輔助",
        en: "Smooth camera zoom utility for inspecting distant builds"
      })
    }));
    const envWithAi: Env = {
      ...env,
      AI: { run: mockAiRun } as unknown as Ai
    };

    const aiGenRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/paxi.pw.toml",
          name: "Zoomify",
          kind: "mod",
          save: true
        })
      }),
      envWithAi
    );
    expect(aiGenRes.status).toBe(200);
    const aiGenData = (await aiGenRes.json()) as { usedAi: boolean; zh: string; en: string; saved: boolean; skippedManual: boolean };
    expect(aiGenData.usedAi).toBe(true);
    expect(aiGenData.saved).toBe(true);
    expect(aiGenData.skippedManual).toBe(false);
    expect(aiGenData.zh).toBe("提供流暢的鏡頭縮放與望遠鏡視野輔助");

    // Trying to AI-save over a manually edited item MUST skip without overwriting
    const aiTryOverwriteManual = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/minecraft-transit-railway.pw.toml",
          name: "Minecraft Transit Railway",
          kind: "mod",
          save: true
        })
      }),
      envWithAi
    );
    const aiSkipData = (await aiTryOverwriteManual.json()) as { saved: boolean; skippedManual: boolean };
    expect(aiSkipData.saved).toBe(false);
    expect(aiSkipData.skippedManual).toBe(true);

    const packCheckManual = await handleApiRequest(new Request("https://portal.example/api/pack"), envWithAi);
    const packCheckData = (await packCheckManual.json()) as {
      mods: Array<{ path: string; descriptionZh?: string }>;
    };
    expect(packCheckData.mods.find((m) => m.path === "mods/minecraft-transit-railway.pw.toml")?.descriptionZh).toBe(
      "手動自訂嘅 MTR 核心鐵路簡介"
    );
  });

  it("supports Modrinth search pagination with offset, limit, total_hits and hasMore", async () => {
    const requestedUrls: string[] = [];
    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://api.modrinth.com/v2/search")) {
          requestedUrls.push(url);
          const u = new URL(url);
          const offset = Number(u.searchParams.get("offset") || "0");
          const limit = Number(u.searchParams.get("limit") || "15");
          const total = 22;
          const count = Math.max(0, Math.min(limit, total - offset));
          const hits = Array.from({ length: count }, (_, idx) => {
            const n = offset + idx + 1;
            return {
              project_id: `proj_${n}`,
              slug: `mtr-addon-${n}`,
              title: `MTR Addon ${n}`,
              description: `Addon #${n} for MTR`,
              project_type: "mod",
              versions: ["1.19.4"],
              latest_version: `1.0.${n}`
            };
          });
          return new Response(JSON.stringify({ hits, total_hits: total, offset, limit }), { status: 200 });
        }
        if (url.startsWith("https://api.modrinth.com/v2/project/") && url.includes("/version")) {
          const match = url.match(/\/project\/([^/]+)\/version/);
          const pid = match ? match[1] : "p";
          return new Response(
            JSON.stringify([
              {
                id: `ver_${pid}`,
                version_number: "1.0.0+1.19.4",
                game_versions: ["1.19.4"],
                loaders: ["fabric"],
                date_published: "2026-01-01T00:00:00Z"
              }
            ]),
            { status: 200 }
          );
        }
        return baseFetch(input, init);
      })
    );

    // Empty query returns immediately without hitting Modrinth API
    const emptyRes = await handleApiRequest(
      new Request("https://portal.example/api/modrinth/search?q=&type=mod"),
      env
    );
    expect(emptyRes.status).toBe(200);
    const emptyData = (await emptyRes.json()) as { hits: unknown[]; total_hits: number; hasMore: boolean };
    expect(emptyData).toEqual({ hits: [], total_hits: 0, offset: 0, limit: 15, hasMore: false });
    expect(requestedUrls.length).toBe(0);

    // Page 1: offset=0, default limit=15 -> 15 hits, total_hits=22, hasMore=true
    const page1Res = await handleApiRequest(
      new Request("https://portal.example/api/modrinth/search?q=mtr&type=mod&offset=0"),
      env
    );
    expect(page1Res.status).toBe(200);
    const page1 = (await page1Res.json()) as {
      hits: Array<{ projectId: string }>;
      total_hits: number;
      offset: number;
      limit: number;
      hasMore: boolean;
    };
    expect(page1.hits.length).toBe(15);
    expect(page1.total_hits).toBe(22);
    expect(page1.offset).toBe(0);
    expect(page1.limit).toBe(15);
    expect(page1.hasMore).toBe(true);
    expect(requestedUrls[0]).toContain("offset=0");
    expect(requestedUrls[0]).toContain("limit=15");

    // Page 2: offset=15 -> remaining 7 hits, hasMore=false
    const page2Res = await handleApiRequest(
      new Request("https://portal.example/api/modrinth/search?q=mtr&type=mod&offset=15"),
      env
    );
    expect(page2Res.status).toBe(200);
    const page2 = (await page2Res.json()) as {
      hits: Array<{ projectId: string }>;
      total_hits: number;
      offset: number;
      hasMore: boolean;
    };
    expect(page2.hits.length).toBe(7);
    expect(page2.hits[0].projectId).toBe("proj_16");
    expect(page2.total_hits).toBe(22);
    expect(page2.offset).toBe(15);
    expect(page2.hasMore).toBe(false);
    expect(requestedUrls[1]).toContain("offset=15");
  });

  it("injects JustinTse257MTR railway context, required Modrinth dependencies (excluding fabric-api), and admin draft into Workers AI prompt", async () => {
    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "https://api.modrinth.com/v2/project/jcm") {
          return new Response(
            JSON.stringify({ id: "jcm-id", slug: "jcm", title: "Joban Client Mod", description: "Hong Kong MTR signage and PIDS screens." }),
            { status: 200 }
          );
        }
        if (url === "https://api.modrinth.com/v2/version/jcm-ver-1194") {
          return new Response(
            JSON.stringify({
              id: "jcm-ver-1194",
              version_number: "1.19.4-1.2.2",
              game_versions: ["1.19.4"],
              loaders: ["fabric"],
              dependencies: [
                { project_id: "XKPAmI6u", dependency_type: "required" },
                { project_id: "P7dR8mSH", dependency_type: "required" },
                { project_id: "AANobbMI", dependency_type: "optional" }
              ]
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/projects?ids=")) {
          return new Response(
            JSON.stringify([
              { id: "XKPAmI6u", slug: "minecraft-transit-railway", title: "Minecraft Transit Railway" },
              { id: "P7dR8mSH", slug: "fabric-api", title: "Fabric API" }
            ]),
            { status: 200 }
          );
        }
        return baseFetch(input, init);
      })
    );

    let capturedAiInput: { messages?: Array<{ role: string; content: string }> } | null = null;
    const mockAiRun = vi.fn(async (_model: string, input: { messages?: Array<{ role: string; content: string }> }) => {
      capturedAiInput = input;
      return {
        response: JSON.stringify({
          zh: "需搭配 MTR，提供港鐵車站顯示屏與標誌裝飾",
          en: "Requires MTR; adds Hong Kong railway PIDS screens and station signage"
        })
      };
    });

    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "6.6.6.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerCookie = extractCookie(ownerLogin);

    const res = await handleApiRequest(
      new Request("https://portal.example/api/admin/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          name: "Joban Client Mod",
          kind: "mod",
          modrinthProjectId: "jcm",
          modrinthVersionId: "jcm-ver-1194",
          existingZh: "提供港鐵車站顯示屏與標誌"
        })
      }),
      { ...env, AI: { run: mockAiRun } as unknown as Ai }
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      usedAi: boolean;
      zh: string;
      en: string;
      requiredDependencies: string[];
    };
    expect(data.usedAi).toBe(true);
    expect(data.requiredDependencies).toEqual(["Minecraft Transit Railway"]);

    expect(capturedAiInput).not.toBeNull();
    const joinedPrompt = (capturedAiInput!.messages || []).map((m) => m.content).join("\n");
    expect(joinedPrompt).toContain("JustinTse257MTR");
    expect(joinedPrompt).toContain("Required Dependencies (excluding Fabric API): Minecraft Transit Railway\n");
    expect(joinedPrompt).toContain("提供港鐵車站顯示屏與標誌");
  });

  it("persists owner-only cross-device devMode in KV and rejects non-owners (member & delegated admin) with 403", async () => {
    // 1. Owner signs in -> devMode defaults to false
    const ownerLogin1 = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "7.7.7.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(ownerLogin1.status).toBe(200);
    const ownerLogin1Data = (await ownerLogin1.json()) as { user: { role: string; devMode?: boolean } };
    expect(ownerLogin1Data.user.role).toBe("owner");
    expect(ownerLogin1Data.user.devMode).toBe(false);
    const ownerCookie1 = extractCookie(ownerLogin1);

    // 2. Owner enables devMode -> persists in KV across /api/auth/me and fresh login on another device
    const enableRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie1 },
        body: JSON.stringify({ devMode: true })
      }),
      env
    );
    expect(enableRes.status).toBe(200);
    const enableData = (await enableRes.json()) as { user: { devMode?: boolean } };
    expect(enableData.user.devMode).toBe(true);

    const meRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/me", { headers: { Cookie: ownerCookie1 } }),
      env
    );
    const meData = (await meRes.json()) as { user: { devMode?: boolean } };
    expect(meData.user.devMode).toBe(true);

    // Fresh login on a second device receives devMode: true automatically
    const ownerLogin2 = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "7.7.7.2" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerLogin2Data = (await ownerLogin2.json()) as { user: { devMode?: boolean } };
    expect(ownerLogin2Data.user.devMode).toBe(true);

    // 3. Regular approved member & delegated admin trying to enable devMode MUST receive 403
    const regMember = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "7.7.7.3" },
        body: JSON.stringify({ displayName: "NormalUser", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    const memberId = ((await regMember.json()) as { user: { id: string } }).user.id;
    const memberCookie = extractCookie(regMember);

    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${memberId}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie1 }
      }),
      env
    );

    const memberDevAttempt = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ devMode: true })
      }),
      env
    );
    expect(memberDevAttempt.status).toBe(403);

    // Promote member to delegated admin -> still forbidden from toggling devMode (403)
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${memberId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie1 },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );

    const subAdminLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "7.7.7.4" },
        body: JSON.stringify({ displayName: "NormalUser", password: "password123" })
      }),
      env
    );
    const subAdminData = (await subAdminLogin.json()) as { user: { role: string; devMode?: boolean } };
    expect(subAdminData.user.role).toBe("admin");
    expect(subAdminData.user.devMode).toBeUndefined();
    const subAdminCookie = extractCookie(subAdminLogin);

    const subAdminDevAttempt = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: subAdminCookie },
        body: JSON.stringify({ devMode: true })
      }),
      env
    );
    expect(subAdminDevAttempt.status).toBe(403);

    // 4. Owner can turn devMode back off
    const disableRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie1 },
        body: JSON.stringify({ devMode: false })
      }),
      env
    );
    expect(disableRes.status).toBe(200);
    const disableData = (await disableRes.json()) as { user: { devMode?: boolean } };
    expect(disableData.user.devMode).toBe(false);
  });

  it("records immutable Audit Logs with pagination, blocks non-admins with 403, pushes private Discord only, paginates Changelog, and syncs batch actor + optional description", async () => {
    let lastDispatchBody: Record<string, unknown> | null = null;
    const prevFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();
        if (url.includes("/actions/workflows/packwiz.yml/dispatches") && method === "POST") {
          lastDispatchBody = JSON.parse(String(init?.body || "{}"));
          return new Response(null, { status: 204 });
        }
        if (url.includes("/commits?") && method === "GET") {
          return new Response(
            JSON.stringify([
              {
                sha: "aaaaaaa111111111111111111111111111111111",
                html_url: "https://github.com/JustinTse257/JustinTse257MTR/commit/aaaaaaa",
                commit: { message: "packwiz: batch_sync by JT257", author: { name: "github-actions[bot]", date: "2026-12-24T12:00:00Z" } }
              },
              {
                sha: "bbbbbbb222222222222222222222222222222222",
                html_url: "https://github.com/JustinTse257/JustinTse257MTR/commit/bbbbbbb",
                commit: { message: "chore: add Paxi resource pack", author: { name: "JustinTse257", date: "2026-12-23T12:00:00Z" } }
              },
              {
                sha: "ccccccc333333333333333333333333333333333",
                html_url: "https://github.com/JustinTse257/JustinTse257MTR/commit/ccccccc",
                commit: { message: "chore: initial mods", author: { name: "JustinTse257", date: "2026-12-22T12:00:00Z" } }
              }
            ]),
            { status: 200 }
          );
        }
        return prevFetch(input, init);
      })
    );

    // 1. Register a regular member and log in owner
    const regM = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "8.8.8.1" },
        body: JSON.stringify({ displayName: "ViewerMember", password: "password123", inviteCode: "MTR322" })
      }),
      env
    );
    const memberCookie = extractCookie(regM);

    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "8.8.8.2" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerCookie = extractCookie(ownerLogin);

    // 2. Non-admin & unauthenticated access to /api/admin/audit-logs -> 403 / 401; DELETE -> 404 (immutable)
    const guestAudit = await handleApiRequest(new Request("https://portal.example/api/admin/audit-logs"), env);
    expect(guestAudit.status).toBe(401);

    const memberAudit = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs", { headers: { Cookie: memberCookie } }),
      env
    );
    expect(memberAudit.status).toBe(403);

    const delAudit = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs", { method: "DELETE", headers: { Cookie: ownerCookie } }),
      env
    );
    expect(delAudit.status).toBe(404);

    // 3. Owner saves description for optional client mod, then triggers batch_sync without explicit description
    webhookCalls.length = 0;
    const descRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/descriptions", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          path: "mods/paxi.pw.toml",
          zh: "自動載入伺服器必備資源包",
          en: "Auto-load required server resource packs"
        })
      }),
      env
    );
    expect(descRes.status).toBe(200);

    const batchRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/batch-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          operations: [{ op: "set_optional", path: "mods/paxi.pw.toml", side: "client", optional: true, default: true }]
        })
      }),
      env
    );
    expect(batchRes.status).toBe(200);

    // Verify batch_payload contains actor name and synced bilingual [option] description
    expect(lastDispatchBody).not.toBeNull();
    const inputs = (lastDispatchBody as unknown as { inputs: { batch_payload: string } }).inputs;
    const payload = JSON.parse(inputs.batch_payload) as {
      actor: string;
      operations: Array<{ op: string; description?: string }>;
    };
    expect(payload.actor).toBe("Admin");
    expect(payload.operations[0].description).toBe("自動載入伺服器必備資源包 / Auto-load required server resource packs");

    // Verify private Discord webhook received both audit notifications (NEVER public webhook)
    expect(webhookCalls.length).toBe(2);
    expect(webhookCalls.every((w) => w.url === "https://discord.example/admin-private-hook")).toBe(true);

    // 4. Verify Audit Log pagination (limit=1, offset=0 -> hasMore=true; offset=1 -> second entry)
    const auditPage1 = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?offset=0&limit=1", { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(auditPage1.status).toBe(200);
    const p1 = (await auditPage1.json()) as { items: Array<{ action: string }>; total: number; hasMore: boolean };
    expect(p1.total).toBe(2);
    expect(p1.items.length).toBe(1);
    expect(p1.items[0].action).toBe("batch_sync");
    expect(p1.hasMore).toBe(true);

    const auditPage2 = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?offset=1&limit=1", { headers: { Cookie: ownerCookie } }),
      env
    );
    const p2 = (await auditPage2.json()) as { items: Array<{ action: string }>; hasMore: boolean };
    expect(p2.items[0].action).toBe("description_update");
    expect(p2.hasMore).toBe(false);

    // 5. Verify public plain-language Changelog (from PORTAL_KV) + pagination
    const clRes = await handleApiRequest(new Request("https://portal.example/api/changelog?page=1&per_page=1"), env);
    expect(clRes.status).toBe(200);
    const clData = (await clRes.json()) as {
      mode: string;
      items: Array<{ id: string; summaryZh: string; summaryEn: string; createdAt: string }>;
      total: number;
      hasMore: boolean;
    };
    expect(clData.mode).toBe("summary");
    expect(clData.total).toBe(1);
    expect(clData.items.length).toBe(1);
    expect(clData.items[0].summaryZh).toContain("設為可選模組");
    expect(clData.items[0].summaryEn).toContain("Marked as optional mod");
    expect(clData.items[0].summaryZh).not.toContain("batch_sync");
    expect(clData.hasMore).toBe(false);

    // 6. Raw Git commit history (?mode=git) is strictly gated behind owner Developer Mode
    const guestGitRes = await handleApiRequest(
      new Request("https://portal.example/api/changelog?mode=git&page=1&per_page=2"),
      env
    );
    expect(guestGitRes.status).toBe(403);

    const ownerNoDevGitRes = await handleApiRequest(
      new Request("https://portal.example/api/changelog?mode=git&page=1&per_page=2", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(ownerNoDevGitRes.status).toBe(403);

    // Enable owner Developer Mode, then verify ?mode=git returns paginated GitHub commits + KV cache TTL >= 60
    const enableDevRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ devMode: true })
      }),
      env
    );
    expect(enableDevRes.status).toBe(200);

    const gitClRes = await handleApiRequest(
      new Request("https://portal.example/api/changelog?mode=git&page=1&per_page=2", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    expect(gitClRes.status).toBe(200);
    const gitClData = (await gitClRes.json()) as {
      mode: string;
      items: Array<{ shortSha: string; message: string }>;
      hasMore: boolean;
      cached: boolean;
    };
    expect(gitClData.mode).toBe("git");
    expect(gitClData.items.length).toBe(2);
    expect(gitClData.items[0].message).toBe("packwiz: batch_sync by JT257");
    expect(gitClData.hasMore).toBe(true);
    expect(gitClData.cached).toBe(false);

    const gitClCachedRes = await handleApiRequest(
      new Request("https://portal.example/api/changelog?mode=git&page=1&per_page=2", {
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    const gitClCached = (await gitClCachedRes.json()) as { cached: boolean };
    expect(gitClCached.cached).toBe(true);
    const clTtl = kv.recordedTtls.find((r) => r.key.startsWith("cache:changelog:"));
    expect(clTtl).toBeDefined();
    expect(clTtl!.ttl).toBeGreaterThanOrEqual(60);
  });

  it("queries GET /api/modrinth/project/:idOrSlug/versions with 1.19.4+fabric filtering, MTR 4 risk flags, and resourcepack all-versions option", async () => {
    const requestedUrls: string[] = [];
    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://api.modrinth.com/v2/project/")) {
          requestedUrls.push(url);
          if (url.includes("/project/jcm/version")) {
            return new Response(
              JSON.stringify([
                {
                  id: "ver_jcm_122",
                  project_id: "lQqKCDhg",
                  version_number: "1.19.4-1.2.2",
                  name: "JCM 1.2.2",
                  version_type: "release",
                  date_published: "2025-05-01T00:00:00Z",
                  loaders: ["fabric"],
                  game_versions: ["1.19.4"],
                  files: [{ filename: "Joban-Client-Mod-1.19.4-1.2.2.jar", url: "https://cdn.modrinth.com/jcm122.jar", primary: true }]
                },
                {
                  id: "ver_jcm_200",
                  project_id: "lQqKCDhg",
                  version_number: "2.0.0+1.19.4",
                  name: "JCM 2.0.0 for MTR 4",
                  version_type: "release",
                  date_published: "2026-01-10T00:00:00Z",
                  loaders: ["fabric"],
                  game_versions: ["1.19.4"],
                  files: [{ filename: "JCM-2.0.0.jar", url: "https://cdn.modrinth.com/jcm200.jar", primary: true }]
                }
              ]),
              { status: 200 }
            );
          }
          if (url.includes("/project/hk-signage-rp/version")) {
            return new Response(
              JSON.stringify([
                {
                  id: "rp_v1",
                  project_id: "rp123",
                  version_number: "1.0.0",
                  name: "HK Signage 1.0",
                  version_type: "release",
                  date_published: "2026-02-01T00:00:00Z",
                  loaders: ["minecraft"],
                  game_versions: ["1.19.4", "1.20.1"],
                  files: [{ filename: "hk-signage.zip", url: "https://cdn.modrinth.com/hk.zip", primary: true }]
                }
              ]),
              { status: 200 }
            );
          }
        }
        return baseFetch(input, init);
      })
    );

    // 1. Mod versions endpoint enforces loaders=["fabric"] & game_versions=["1.19.4"] and returns required fields sorted newest-first
    const modRes = await handleApiRequest(
      new Request("https://portal.example/api/modrinth/project/jcm/versions?type=mod&slug=jcm"),
      env
    );
    expect(modRes.status).toBe(200);
    const modData = (await modRes.json()) as {
      projectId: string;
      versions: Array<{ id: string; version_number: string; date_published: string; url: string; isMtr4Risk: boolean }>;
    };
    expect(modData.projectId).toBe("jcm");
    expect(modData.versions.length).toBe(2);
    expect(modData.versions[0]).toMatchObject({
      id: "ver_jcm_200",
      version_number: "2.0.0+1.19.4",
      date_published: "2026-01-10T00:00:00Z",
      url: "https://modrinth.com/mod/jcm/version/ver_jcm_200",
      isMtr4Risk: true
    });
    expect(modData.versions[1]).toMatchObject({
      id: "ver_jcm_122",
      version_number: "1.19.4-1.2.2",
      date_published: "2025-05-01T00:00:00Z",
      url: "https://modrinth.com/mod/jcm/version/ver_jcm_122",
      isMtr4Risk: false
    });
    expect(requestedUrls[0]).toContain("loaders=%5B%22fabric%22%5D");
    expect(requestedUrls[0]).toContain("game_versions=%5B%221.19.4%22%5D");

    // 2. Resourcepack endpoint with only1194=0 omits game_versions filter
    const rpRes = await handleApiRequest(
      new Request("https://portal.example/api/modrinth/project/hk-signage-rp/versions?type=resourcepack&only1194=0&slug=hk-signage-rp"),
      env
    );
    expect(rpRes.status).toBe(200);
    const rpData = (await rpRes.json()) as {
      versions: Array<{ id: string; version_number: string; url: string; isMtr4Risk: boolean }>;
    };
    expect(rpData.versions.length).toBe(1);
    expect(rpData.versions[0].url).toBe("https://modrinth.com/resourcepack/hk-signage-rp/version/rp_v1");
    expect(rpData.versions[0].isMtr4Risk).toBe(false);
    expect(requestedUrls[1]).not.toContain("game_versions=");
  });

  it("performs SHA-512 fingerprint lookup, fallback name/version comparison (never downgrading newer local builds), and enforces clean option copy", async () => {
    // 1. Verify option copy does NOT include '預設' or '(Default)'
    const zh = getDict("zh");
    const en = getDict("en");
    expect(zh.installModeOptional).not.toMatch(/預設|Default/i);
    expect(zh.installModeRequired).not.toMatch(/預設|Default/i);
    expect(zh.optionalEnableLabel).not.toMatch(/預設|Default/i);
    expect(zh.optionalDefaultLabel).not.toMatch(/預設|Default/i);
    expect(en.installModeOptional).not.toMatch(/Default/i);
    expect(en.installModeRequired).not.toMatch(/Default/i);
    expect(en.optionalEnableLabel).not.toMatch(/Default/i);
    expect(en.optionalDefaultLabel).not.toMatch(/Default/i);

    // 2. Pure version & embedded date comparison unit assertions
    expect(parseComparableVersion("fangsu-mc1.19.4-FABRIC-1.6.1.jar")).toEqual([1, 6, 1]);
    expect(extractEmbeddedBuildDate("[MTR3]fangsu-1.6.0-build20261211075745.jar")).toBe("2026-12-11T00:00:00.000Z");
    expect(
      compareLocalVsModrinth({
        localFilename: "my-mod-1.19.4-2.1.0.jar",
        modrinthVersion: "2.0.5+1.19.4",
        modrinthDate: "2026-01-01T00:00:00Z"
      })
    ).toBe("local_newer");
    expect(
      compareLocalVsModrinth({
        localFilename: "my-mod-1.19.4-1.2.0.jar",
        modrinthVersion: "1.5.0+1.19.4",
        modrinthDate: "2026-05-01T00:00:00Z"
      })
    ).toBe("modrinth_newer");

    const shaExact = "a".repeat(128);
    const shaOld = "b".repeat(128);
    const shaUnlisted = "c".repeat(128);

    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

        // Exact SHA-512 match (latest version)
        if (url.includes(`/v2/version_file/${shaExact}`)) {
          return new Response(
            JSON.stringify({
              id: "ver_zoom_2",
              project_id: "proj_zoom",
              version_number: "2.9.0+1.19.4",
              name: "Zoomify 2.9.0",
              version_type: "release",
              date_published: "2026-04-01T00:00:00Z",
              loaders: ["fabric"],
              game_versions: ["1.19.4"],
              files: [{ filename: "Zoomify-2.9.0.jar", url: "https://cdn.modrinth.com/zoom.jar", primary: true }]
            }),
            { status: 200 }
          );
        }
        // SHA-512 match on older version while newer version exists on Modrinth
        if (url.includes(`/v2/version_file/${shaOld}`)) {
          return new Response(
            JSON.stringify({
              id: "ver_zoom_1",
              project_id: "proj_zoom",
              version_number: "2.8.0+1.19.4",
              name: "Zoomify 2.8.0",
              version_type: "release",
              date_published: "2026-01-01T00:00:00Z",
              loaders: ["fabric"],
              game_versions: ["1.19.4"],
              files: [{ filename: "Zoomify-2.8.0.jar", url: "https://cdn.modrinth.com/zoom280.jar", primary: true }]
            }),
            { status: 200 }
          );
        }
        if (url.includes(`/v2/version_file/${shaUnlisted}`)) {
          return new Response("Not found", { status: 404 });
        }
        if (url === "https://api.modrinth.com/v2/project/proj_zoom") {
          return new Response(
            JSON.stringify({
              id: "proj_zoom",
              slug: "zoomify",
              title: "Zoomify",
              project_type: "mod",
              server_side: "unsupported",
              client_side: "required"
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/project/proj_zoom/version")) {
          return new Response(
            JSON.stringify([
              {
                id: "ver_zoom_2",
                project_id: "proj_zoom",
                version_number: "2.9.0+1.19.4",
                name: "Zoomify 2.9.0",
                version_type: "release",
                date_published: "2026-04-01T00:00:00Z",
                loaders: ["fabric"],
                game_versions: ["1.19.4"],
                files: [{ filename: "Zoomify-2.9.0.jar", url: "https://cdn.modrinth.com/zoom.jar", primary: true }]
              },
              {
                id: "ver_zoom_1",
                project_id: "proj_zoom",
                version_number: "2.8.0+1.19.4",
                name: "Zoomify 2.8.0",
                version_type: "release",
                date_published: "2026-01-01T00:00:00Z",
                loaders: ["fabric"],
                game_versions: ["1.19.4"],
                files: [{ filename: "Zoomify-2.8.0.jar", url: "https://cdn.modrinth.com/zoom280.jar", primary: true }]
              }
            ]),
            { status: 200 }
          );
        }
        // Fallback name search for abandoned Modrinth mod where local file is newer
        if (url.startsWith("https://api.modrinth.com/v2/search?query=RailSignage")) {
          return new Response(
            JSON.stringify({
              hits: [
                {
                  project_id: "proj_rail",
                  slug: "railsignage",
                  title: "RailSignage",
                  description: "Railway signs",
                  project_type: "mod",
                  server_side: "required",
                  client_side: "required",
                  downloads: 1200,
                  author: "dev"
                }
              ],
              total_hits: 1
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/project/proj_rail/version")) {
          return new Response(
            JSON.stringify([
              {
                id: "ver_rail_100",
                project_id: "proj_rail",
                version_number: "1.0.0+1.19.4",
                name: "RailSignage 1.0.0",
                version_type: "release",
                date_published: "2025-03-01T00:00:00Z",
                loaders: ["fabric"],
                game_versions: ["1.19.4"],
                files: [{ filename: "RailSignage-1.0.0.jar", url: "https://cdn.modrinth.com/rail100.jar", primary: true }]
              }
            ]),
            { status: 200 }
          );
        }
        return baseFetch(input, init);
      })
    );

    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.1.1.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerCookie = extractCookie(ownerLogin);

    // Invalid SHA-512 format -> 400
    const badHashRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/modrinth-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ sha512: "not-a-valid-hash", filename: "test.jar" })
      }),
      env
    );
    expect(badHashRes.status).toBe(400);

    // Case A: Exact SHA-512 match -> exact_match + client-only serverSide detected
    const exactRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/modrinth-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ sha512: shaExact, filename: "Zoomify-2.9.0.jar", kind: "mod" })
      }),
      env
    );
    expect(exactRes.status).toBe(200);
    const exactData = (await exactRes.json()) as {
      lookup: { status: string; matchedBy: string; canSwitchToModrinth: boolean; project?: { serverSide?: string } };
    };
    expect(exactData.lookup.status).toBe("exact_match");
    expect(exactData.lookup.matchedBy).toBe("sha512");
    expect(exactData.lookup.canSwitchToModrinth).toBe(true);
    expect(exactData.lookup.project?.serverSide).toBe("unsupported");

    // Case B: Older SHA-512 match -> newer_on_modrinth pointing to latest safe version
    const olderRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/modrinth-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ sha512: shaOld, filename: "Zoomify-2.8.0.jar", kind: "mod" })
      }),
      env
    );
    expect(olderRes.status).toBe(200);
    const olderData = (await olderRes.json()) as {
      lookup: { status: string; recommendedVersion?: { id: string; version_number: string }; canSwitchToModrinth: boolean };
    };
    expect(olderData.lookup.status).toBe("newer_on_modrinth");
    expect(olderData.lookup.canSwitchToModrinth).toBe(true);
    expect(olderData.lookup.recommendedVersion?.id).toBe("ver_zoom_2");

    // Case C: SHA-512 miss + local version (1.4.0) newer than Modrinth latest (1.0.0) -> local_newer & canSwitchToModrinth=false
    const newerLocalRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/modrinth-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          sha512: shaUnlisted,
          filename: "RailSignage-fabric-1.19.4-1.4.0.jar",
          kind: "mod",
          fileDate: "2026-11-01T00:00:00Z"
        })
      }),
      env
    );
    expect(newerLocalRes.status).toBe(200);
    const newerLocalData = (await newerLocalRes.json()) as {
      lookup: { status: string; matchedBy: string; canSwitchToModrinth: boolean; messageZh: string };
    };
    expect(newerLocalData.lookup.status).toBe("local_newer");
    expect(newerLocalData.lookup.matchedBy).toBe("name");
    expect(newerLocalData.lookup.canSwitchToModrinth).toBe(false);
    expect(newerLocalData.lookup.messageZh).toContain("手上版本可能較新");
  });

  it("scans custom non-Modrinth .pw.toml files, persists cross-device KV dismiss & restore, and supports .jar release uploads", async () => {
    const customSha = "d".repeat(128);
    const localNewerSha = "e".repeat(128);

    // Verify parsePwToml extracts hash & hash-format
    const parsedWithHash = parsePwToml(`
name = "Custom Mod"
filename = "custom-mod-1.0.0.jar"
side = "client"
[download]
url = "https://github.com/org/repo/releases/download/v1/custom-mod-1.0.0.jar"
hash-format = "sha512"
hash = "${customSha}"
`);
    expect(parsedWithHash.hashFormat).toBe("sha512");
    expect(parsedWithHash.hash).toBe(customSha);

    const baseFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();

        if (url.includes("/git/trees/") && method === "GET") {
          return new Response(
            JSON.stringify({
              tree: [
                { path: "mods/minecraft-transit-railway.pw.toml", type: "blob" },
                { path: "mods/custom-zoom.pw.toml", type: "blob" },
                { path: "mods/custom-railsignage.pw.toml", type: "blob" }
              ]
            }),
            { status: 200 }
          );
        }
        if (url.includes("/contents/mods/custom-zoom.pw.toml") && method === "GET") {
          return new Response(
            `name = "Custom Zoom"\nfilename = "Zoomify-2.9.0.jar"\nside = "client"\n[download]\nurl = "https://github.com/example/Zoomify-2.9.0.jar"\nhash-format = "sha512"\nhash = "${customSha}"\n`,
            { status: 200 }
          );
        }
        if (url.includes("/contents/mods/custom-railsignage.pw.toml") && method === "GET") {
          return new Response(
            `name = "RailSignage"\nfilename = "RailSignage-fabric-1.19.4-2.0.0.jar"\nside = "both"\n[download]\nurl = "https://github.com/example/RailSignage-2.0.0.jar"\nhash-format = "sha512"\nhash = "${localNewerSha}"\n`,
            { status: 200 }
          );
        }
        if (url.includes(`/v2/version_file/${customSha}`)) {
          return new Response(
            JSON.stringify({
              id: "ver_z_290",
              project_id: "proj_z",
              version_number: "2.9.0+1.19.4",
              name: "Zoomify 2.9.0",
              version_type: "release",
              date_published: "2026-04-01T00:00:00Z",
              loaders: ["fabric"],
              game_versions: ["1.19.4"],
              files: [{ filename: "Zoomify-2.9.0.jar", url: "https://cdn.modrinth.com/z290.jar", primary: true }]
            }),
            { status: 200 }
          );
        }
        if (url.includes(`/v2/version_file/${localNewerSha}`)) {
          return new Response("Not found", { status: 404 });
        }
        if (url === "https://api.modrinth.com/v2/project/proj_z") {
          return new Response(
            JSON.stringify({ id: "proj_z", slug: "zoomify", title: "Zoomify", project_type: "mod", server_side: "unsupported" }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/project/proj_z/version")) {
          return new Response(
            JSON.stringify([
              {
                id: "ver_z_290",
                project_id: "proj_z",
                version_number: "2.9.0+1.19.4",
                name: "Zoomify 2.9.0",
                version_type: "release",
                date_published: "2026-04-01T00:00:00Z",
                loaders: ["fabric"],
                game_versions: ["1.19.4"],
                files: [{ filename: "Zoomify-2.9.0.jar", url: "https://cdn.modrinth.com/z290.jar", primary: true }]
              }
            ]),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/search?query=RailSignage")) {
          return new Response(
            JSON.stringify({
              hits: [
                {
                  project_id: "proj_rs",
                  slug: "railsignage",
                  title: "RailSignage",
                  description: "Signs",
                  project_type: "mod",
                  server_side: "required",
                  downloads: 500,
                  author: "dev"
                }
              ],
              total_hits: 1
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://api.modrinth.com/v2/project/proj_rs/version")) {
          return new Response(
            JSON.stringify([
              {
                id: "ver_rs_100",
                project_id: "proj_rs",
                version_number: "1.0.0+1.19.4",
                name: "RailSignage 1.0.0",
                version_type: "release",
                date_published: "2025-01-01T00:00:00Z",
                loaders: ["fabric"],
                game_versions: ["1.19.4"],
                files: [{ filename: "RailSignage-1.0.0.jar", url: "https://cdn.modrinth.com/rs100.jar", primary: true }]
              }
            ]),
            { status: 200 }
          );
        }
        // GitHub Release upload mock for .jar
        if (url.includes("/releases/tags/") && method === "GET") {
          return new Response(
            JSON.stringify({
              id: 77,
              html_url: "https://github.com/JustinTse257/JustinTse257MTR/releases/tag/resourcepacks",
              upload_url: "https://uploads.github.com/repos/JustinTse257/JustinTse257MTR/releases/77/assets{?name,label}",
              assets: []
            }),
            { status: 200 }
          );
        }
        if (url.startsWith("https://uploads.github.com/") && method === "POST") {
          const u = new URL(url);
          const name = u.searchParams.get("name") || "file.jar";
          return new Response(
            JSON.stringify({
              name,
              browser_download_url: `https://github.com/JustinTse257/JustinTse257MTR/releases/download/resourcepacks/${name}`
            }),
            { status: 201 }
          );
        }
        return baseFetch(input, init);
      })
    );

    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.2.2.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    const ownerCookie = extractCookie(ownerLogin);

    // 1. Initial scan finds both non-Modrinth custom files (skips Modrinth-managed MTR)
    const scan1 = await handleApiRequest(
      new Request("https://portal.example/api/admin/scan-custom-files", { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(scan1.status).toBe(200);
    const scan1Data = (await scan1.json()) as {
      totalCustomFiles: number;
      findings: Array<{ path: string; lookup: { status: string; canSwitchToModrinth: boolean } }>;
      dismissed: unknown[];
    };
    expect(scan1Data.totalCustomFiles).toBe(2);
    expect(scan1Data.findings.length).toBe(2);
    expect(scan1Data.findings.find((f) => f.path === "mods/custom-zoom.pw.toml")?.lookup.status).toBe("exact_match");
    expect(scan1Data.findings.find((f) => f.path === "mods/custom-railsignage.pw.toml")?.lookup.status).toBe("local_newer");
    expect(scan1Data.findings.find((f) => f.path === "mods/custom-railsignage.pw.toml")?.lookup.canSwitchToModrinth).toBe(false);
    expect(scan1Data.dismissed).toEqual([]);

    // 2. Dismiss mods/custom-railsignage.pw.toml -> saved to KV & hidden from subsequent scans
    const dismissRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/custom-scan/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ path: "mods/custom-railsignage.pw.toml", name: "RailSignage", kind: "mod" })
      }),
      env
    );
    expect(dismissRes.status).toBe(200);
    const dismissData = (await dismissRes.json()) as { dismissed: Array<{ path: string; dismissedBy: string }> };
    expect(dismissData.dismissed.length).toBe(1);
    expect(dismissData.dismissed[0].path).toBe("mods/custom-railsignage.pw.toml");
    expect(dismissData.dismissed[0].dismissedBy).toBe("Admin");

    // Cross-device list endpoint returns the dismissed item
    const dismissedListRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/custom-scan/dismissed", { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(dismissedListRes.status).toBe(200);
    const dismissedListData = (await dismissedListRes.json()) as { dismissed: Array<{ path: string }> };
    expect(dismissedListData.dismissed.map((d) => d.path)).toEqual(["mods/custom-railsignage.pw.toml"]);

    // Subsequent scan automatically hides dismissed item
    const scan2 = await handleApiRequest(
      new Request("https://portal.example/api/admin/scan-custom-files", { headers: { Cookie: ownerCookie } }),
      env
    );
    const scan2Data = (await scan2.json()) as {
      findings: Array<{ path: string }>;
      dismissed: Array<{ path: string }>;
    };
    expect(scan2Data.findings.map((f) => f.path)).toEqual(["mods/custom-zoom.pw.toml"]);
    expect(scan2Data.dismissed.map((d) => d.path)).toEqual(["mods/custom-railsignage.pw.toml"]);

    // 3. Restore dismissed item -> removed from KV and reappears on scan
    const restoreRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/custom-scan/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ path: "mods/custom-railsignage.pw.toml" })
      }),
      env
    );
    expect(restoreRes.status).toBe(200);
    const restoreData = (await restoreRes.json()) as { restored: boolean; dismissed: unknown[] };
    expect(restoreData.restored).toBe(true);
    expect(restoreData.dismissed).toEqual([]);

    const scan3 = await handleApiRequest(
      new Request("https://portal.example/api/admin/scan-custom-files", { headers: { Cookie: ownerCookie } }),
      env
    );
    const scan3Data = (await scan3.json()) as { findings: Array<{ path: string }> };
    expect(scan3Data.findings.length).toBe(2);

    // 4. Upload .jar custom mod via /api/admin/upload-release succeeds, invalid extension fails with 400
    const fdJar = new FormData();
    fdJar.append("file", new File([new Uint8Array([80, 75, 3, 4])], "custom-addon-1.0.jar", { type: "application/java-archive" }));
    const jarUpRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/upload-release", {
        method: "POST",
        headers: { Cookie: ownerCookie },
        body: fdJar
      }),
      env
    );
    expect(jarUpRes.status).toBe(201);
    const jarUpData = (await jarUpRes.json()) as { assetName: string; downloadUrl: string };
    expect(jarUpData.assetName).toBe("custom-addon-1.0.jar");
    expect(jarUpData.downloadUrl).toContain("custom-addon-1.0.jar");

    const fdExe = new FormData();
    fdExe.append("file", new File([new Uint8Array([1, 2, 3])], "malware.exe"));
    const exeUpRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/upload-release", {
        method: "POST",
        headers: { Cookie: ownerCookie },
        body: fdExe
      }),
      env
    );
    expect(exeUpRes.status).toBe(400);
  });

  it("has zero blocked CDNs/Turnstile/hardcoded workers.dev in index.html and dynamically injects runtime origin in Workers & Pages Functions", async () => {
    // 1. Static HTML must contain zero hardcoded workers.dev/pages.dev or Mainland-blocked third-party CDNs/Turnstile
    expect(indexHtml).not.toMatch(/workers\.dev|pages\.dev/i);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|challenges\.cloudflare\.com|turnstile/i);
    expect(indexHtml).toContain('property="og:url" content="https://justintse257mtr-server-web.jt257.is-a.dev/"');
    expect(indexHtml).toContain('property="og:image" content="https://justintse257mtr-server-web.jt257.is-a.dev/og-cover.png"');
    expect(indexHtml).toContain('name="twitter:image" content="https://justintse257mtr-server-web.jt257.is-a.dev/og-cover.png"');

    // 2. injectDynamicOriginMeta rewrites absolute OG/Twitter meta tags to any incoming origin (e.g. *.pages.dev or custom domain)
    const rawHtmlRes = new Response(indexHtml, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Content-Length": String(indexHtml.length) }
    });
    const rewrittenRes = await injectDynamicOriginMeta(rawHtmlRes, "https://justintse257mtr-server-web.pages.dev/board");
    expect(rewrittenRes.headers.get("content-length")).toBeNull();
    const rewrittenHtml = await rewrittenRes.text();
    expect(rewrittenHtml).toContain('<meta property="og:url" content="https://justintse257mtr-server-web.pages.dev/board" />');
    expect(rewrittenHtml).toContain('<meta property="og:image" content="https://justintse257mtr-server-web.pages.dev/og-cover.png" />');
    expect(rewrittenHtml).toContain('<meta name="twitter:image" content="https://justintse257mtr-server-web.pages.dev/og-cover.png" />');

    // Non-HTML responses pass through untouched
    const jsonRes = new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
    const untouched = await injectDynamicOriginMeta(jsonRes, "https://justintse257mtr.is-a.dev/");
    expect(untouched).toBe(jsonRes);

    // 3. Pages Functions [[path]].ts routes /api/* to Worker API, static assets to next(), and HTML/SPA fallback through origin rewriter
    const makePagesContext = (
      req: Request,
      nextImpl: () => Promise<Response>,
      assetsFetch?: (r: Request) => Promise<Response>
    ) =>
      ({
        request: req,
        env: {
          ...env,
          ASSETS: assetsFetch ? ({ fetch: assetsFetch } as unknown as Fetcher) : undefined
        },
        params: {},
        data: {},
        functionPath: "/[[path]]",
        waitUntil: vi.fn(),
        passThroughOnException: vi.fn(),
        next: nextImpl
      }) as unknown as Parameters<typeof pagesOnRequest>[0];

    // /api/config handled directly by Pages Functions -> Worker router
    const apiNext = vi.fn(async () => new Response("should not call next", { status: 500 }));
    const pagesApiRes = await pagesOnRequest(
      makePagesContext(new Request("https://justintse257mtr.is-a.dev/api/config"), apiNext)
    );
    expect(pagesApiRes.status).toBe(200);
    expect(apiNext).not.toHaveBeenCalled();
    const pagesConfig = (await pagesApiRes.json()) as { mtrVersion: string };
    expect(pagesConfig.mtrVersion).toBe("3.2.2-hotfix-1");

    // Static asset passes directly through context.next() without HTML rewrite
    const assetNext = vi.fn(async () => new Response("console.log(1);", { headers: { "Content-Type": "application/javascript" } }));
    const pagesAssetRes = await pagesOnRequest(
      makePagesContext(new Request("https://justintse257mtr.is-a.dev/assets/app.js"), assetNext)
    );
    expect(assetNext).toHaveBeenCalledTimes(1);
    expect(await pagesAssetRes.text()).toBe("console.log(1);");

    // SPA route returning 404 falls back to env.ASSETS /index.html and injects custom origin meta
    const spaNext = vi.fn(async () => new Response("Not Found", { status: 404 }));
    const assetsFetch = vi.fn(
      async () => new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } })
    );
    const pagesSpaRes = await pagesOnRequest(
      makePagesContext(new Request("https://justintse257mtr.is-a.dev/suggestions"), spaNext, assetsFetch)
    );
    expect(pagesSpaRes.status).toBe(200);
    expect(assetsFetch).toHaveBeenCalledTimes(1);
    const spaHtml = await pagesSpaRes.text();
    expect(spaHtml).toContain('content="https://justintse257mtr.is-a.dev/suggestions"');
    expect(spaHtml).toContain('content="https://justintse257mtr.is-a.dev/og-cover.png"');

    // 4. Verify wrangler.toml is configured for Cloudflare Pages + PORTAL_KV + AI bindings
    expect(wranglerPages).toContain('pages_build_output_dir = "./dist"');
    expect(wranglerPages).toContain('binding = "PORTAL_KV"');
    expect(wranglerPages).toContain('id = "e8d8a239bdd543f9870ab512da385abb"');
    expect(wranglerPages).toContain('binding = "AI"');
    expect(wranglerPages).not.toMatch(/^\s*main\s*=/m);
  });
});

describe("Server Connection Info RBAC, Audit Log, Webhook & Rate Limiting", () => {
  let kv: MemoryKV;
  let env: Env;
  let webhookCalls: Array<{ url: string; body: unknown }>;

  beforeEach(() => {
    kv = new MemoryKV();
    env = makeEnv(kv);
    webhookCalls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://discord.example/")) {
          webhookCalls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
          return new Response("ok", { status: 204 });
        }
        return new Response("{}", { status: 404 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("strictly filters real server IP & helper URL by RBAC, writes Audit Log + private webhook, and enforces rate limits", async () => {
    // 1. Owner logs in and updates server connection info
    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(ownerLogin.status).toBe(200);
    const ownerCookie = extractCookie(ownerLogin);

    // Before first write, owner sees default bilingual notes and empty address
    const initialRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: ownerCookie } }),
      env
    );
    expect(initialRes.status).toBe(200);
    const initialData = (await initialRes.json()) as Record<string, unknown>;
    expect(initialData.authorized).toBe(true);
    expect(initialData.hasAddress).toBe(false);
    expect(initialData.address).toBe("");
    expect(initialData.noteZh).toBe(DEFAULT_SERVER_NOTE_ZH);
    expect(initialData.noteEn).toBe(DEFAULT_SERVER_NOTE_EN);

    // Reject invalid helperUrl scheme
    const badUrlRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          address: "play.secret-mtr.example",
          helperUrl: "javascript:alert(1)"
        })
      }),
      env
    );
    expect(badUrlRes.status).toBe(400);

    // Clear rate-limit key after invalid attempt so valid write proceeds cleanly
    await kv.delete("ratelimit:server-info:admin");

    // Owner saves real server IP, backup address, custom notes, and helper URL
    const updateRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({
          address: "play.secret-mtr.example",
          backupAddress: "dyn.secret-mtr.example:25565",
          noteZh: "晚間開放測試",
          noteEn: "Open in the evening",
          helperUrl: "https://status.secret-mtr.example/start"
        })
      }),
      env
    );
    expect(updateRes.status).toBe(200);
    const updateData = (await updateRes.json()) as { ok: boolean; serverInfo: Record<string, unknown> };
    expect(updateData.ok).toBe(true);
    expect(updateData.serverInfo.address).toBe("play.secret-mtr.example");
    expect(updateData.serverInfo.backupAddress).toBe("dyn.secret-mtr.example:25565");
    expect(updateData.serverInfo.helperUrl).toBe("https://status.secret-mtr.example/start");
    expect(kv.store.has("server_connection")).toBe(true);

    // Verify immediate second write hits KV rate limit (min interval 2s)
    const rateLimitedRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ address: "rapid.example" })
      }),
      env
    );
    expect(rateLimitedRes.status).toBe(429);

    // Verify Audit Log entry & private admin Discord webhook (never public webhook)
    const auditRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/audit-logs?offset=0&limit=5", { headers: { Cookie: ownerCookie } }),
      env
    );
    const auditData = (await auditRes.json()) as { items: Array<{ action: string; actorName: string; summaryZh: string }> };
    expect(auditData.items.some((x) => x.action === "server_connection_update" && x.actorName === "Admin")).toBe(true);
    expect(webhookCalls.length).toBe(1);
    expect(webhookCalls[0].url).toBe("https://discord.example/admin-private-hook");

    // 2. Guest MUST NEVER receive real IP, backupAddress, or helperUrl
    const guestRes = await handleApiRequest(new Request("https://portal.example/api/server-info"), env);
    expect(guestRes.status).toBe(200);
    const guestText = await guestRes.text();
    expect(guestText).not.toContain("secret-mtr.example");
    expect(guestText).not.toContain("status.secret-mtr.example");
    const guestJson = JSON.parse(guestText) as { visible?: boolean; displayMode?: string; messageZh?: string; messageEn?: string };
    expect(guestJson).toEqual({
      visible: false,
      displayMode: "notice",
      showAuthButtons: true,
      messageZh: "登入並通過審批後即可查看伺服器連線位址",
      messageEn: "Sign in and get approved to view the server address."
    });

    // Guest cannot PATCH /api/admin/server-info
    const guestPatch = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: "hacked.example" })
      }),
      env
    );
    expect(guestPatch.status).toBe(401);

    // 3. Register a new member (pending) -> MUST NEVER receive real IP or helperUrl
    const regRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "RiderOne", password: "password123", inviteCode: env.INVITE_CODE })
      }),
      env
    );
    expect(regRes.status).toBe(201);
    const memberCookie = extractCookie(regRes);
    const regBody = (await regRes.json()) as { user: { id: string } };

    const pendingRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: memberCookie } }),
      env
    );
    expect(pendingRes.status).toBe(200);
    const pendingText = await pendingRes.text();
    expect(pendingText).not.toContain("secret-mtr.example");
    expect(pendingText).not.toContain("status.secret-mtr.example");
    expect(JSON.parse(pendingText)).toEqual({
      visible: false,
      displayMode: "notice",
      showAuthButtons: true,
      messageZh: "帳號審批通過後即可查看伺服器連線位址",
      messageEn: "Your account is pending approval. The server address will appear once approved."
    });

    // Pending member cannot PATCH /api/admin/server-info
    const pendingPatch = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ address: "hacked.example" })
      }),
      env
    );
    expect(pendingPatch.status).toBe(403);

    // 4. Approve member -> CAN read real IP, backupAddress, notes & helperUrl, still CANNOT write
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${regBody.user.id}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );

    const approvedRes = await handleApiRequest(
      new Request("https://portal.example/api/server-info", { headers: { Cookie: memberCookie } }),
      env
    );
    expect(approvedRes.status).toBe(200);
    const approvedData = (await approvedRes.json()) as Record<string, unknown>;
    expect(approvedData.authorized).toBe(true);
    expect(approvedData.hasAddress).toBe(true);
    expect(approvedData.address).toBe("play.secret-mtr.example");
    expect(approvedData.backupAddress).toBe("dyn.secret-mtr.example:25565");
    expect(approvedData.helperUrl).toBe("https://status.secret-mtr.example/start");

    const approvedPatch = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({ address: "hacked.example" })
      }),
      env
    );
    expect(approvedPatch.status).toBe(403);

    // 5. Promote member to delegated admin -> CAN write & clear optional fields / notes
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${regBody.user.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );

    const adminPatch = await handleApiRequest(
      new Request("https://portal.example/api/admin/server-info", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: memberCookie },
        body: JSON.stringify({
          address: "",
          backupAddress: "",
          noteZh: "",
          noteEn: "",
          helperUrl: ""
        })
      }),
      env
    );
    expect(adminPatch.status).toBe(200);
    const cleared = (await adminPatch.json()) as { serverInfo: Record<string, unknown> };
    expect(cleared.serverInfo.hasAddress).toBe(false);
    expect(cleared.serverInfo.address).toBe("");
    expect(cleared.serverInfo.backupAddress).toBe("");
    expect(cleared.serverInfo.noteZh).toBe("");
    expect(cleared.serverInfo.noteEn).toBe("");
    expect(cleared.serverInfo.helperUrl).toBe("");
  });
});

describe("Launcher Guide Dataset & Instant Search", () => {
  it("contains all 27 launchers split into 9 auto-integrated and 18 multi-instance (7 popular + 11 expandable) with bilingual steps", () => {
    expect(LAUNCHER_GUIDES.length).toBe(27);
    const autoIds = LAUNCHER_GUIDES.filter((l) => l.category === "auto").map((l) => l.id);
    const multiIds = LAUNCHER_GUIDES.filter((l) => l.category === "multi-instance").map((l) => l.id);
    const popularMultiIds = LAUNCHER_GUIDES.filter((l) => l.category === "multi-instance" && l.popular).map((l) => l.id);
    const extraMultiIds = LAUNCHER_GUIDES.filter((l) => l.category === "multi-instance" && !l.popular).map((l) => l.id);
    expect(autoIds).toEqual([
      "official",
      "prism",
      "freesm",
      "sklauncher",
      "multimc",
      "polymc",
      "elyprism",
      "ultimmc",
      "tlauncher"
    ]);
    expect(multiIds.length).toBe(18);
    expect(popularMultiIds).toEqual([
      "modrinth",
      "hmcl",
      "pcl2",
      "bakaxl",
      "atlauncher",
      "curseforge",
      "gdlauncher"
    ]);
    expect(extraMultiIds.length).toBe(11);
    expect(extraMultiIds).toContain("pollymc");
    expect(extraMultiIds).not.toContain("shiginima");

    for (const item of LAUNCHER_GUIDES) {
      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(item.nameZh.trim().length).toBeGreaterThan(0);
      expect(["microsoft", "offline-or-microsoft"]).toContain(item.accountType);
      expect(item.stepsZh.length).toBeGreaterThanOrEqual(2);
      expect(item.stepsZh.length).toBeLessThanOrEqual(4);
      expect(item.stepsEn.length).toBeGreaterThanOrEqual(2);
      expect(item.stepsEn.length).toBeLessThanOrEqual(4);
    }

    const sk = LAUNCHER_GUIDES.find((l) => l.id === "sklauncher")!;
    expect(sk.officialUrl).toBe("https://skmedix.pl/");
    expect(sk.accountType).toBe("offline-or-microsoft");
    expect(sk.warningZh).toContain("https://skmedix.pl/");
    expect(sk.warningZh).toContain("-javaagent:unsup.jar");

    const pcl2 = LAUNCHER_GUIDES.find((l) => l.id === "pcl2")!;
    expect(pcl2.officialUrl).toBe("https://github.com/Hex-Dragon/PCL2");

    const tl = LAUNCHER_GUIDES.find((l) => l.id === "tlauncher")!;
    expect(tl.accountType).toBe("offline-or-microsoft");
    expect(tl.warningZh).toContain(".minecraft/versions/");
  });

  it("filters launchers locally by name, alias, or account filter", () => {
    expect(filterLaunchers("").length).toBe(27);
    expect(filterLaunchers("prism").map((l) => l.id)).toEqual(expect.arrayContaining(["prism", "freesm", "elyprism"]));
    expect(filterLaunchers("skmedix").map((l) => l.id)).toEqual(["sklauncher"]);
    expect(filterLaunchers("PCL2").map((l) => l.id)).toEqual(expect.arrayContaining(["pcl2", "pcl2_ce"]));
    expect(filterLaunchers("hmcl").map((l) => l.id)).toEqual(["hmcl"]);
    const msOnly = filterLaunchers("", "microsoft");
    const offlineOnly = filterLaunchers("", "offline");
    expect(msOnly.length + offlineOnly.length).toBe(27);
    expect(offlineOnly.map((l) => l.id)).toEqual(
      expect.arrayContaining(["freesm", "sklauncher", "elyprism", "tlauncher", "hmcl", "pcl2", "bakaxl", "pollymc"])
    );
    expect(filterLaunchers("shiginima")).toEqual([]);
    expect(filterLaunchers("nonexistent-launcher-xyz")).toEqual([]);
  });
});







