import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_NAMES } from "../src/client/i18n";
import { createSessionToken, hashPassword, verifyPassword, verifySessionToken } from "../src/worker/crypto";
import { buildAternosTodos, parsePwToml } from "../src/worker/github";
import { handleApiRequest } from "../src/worker/index";
import { clampKvTtl, MIN_KV_TTL_SECONDS, putKvWithTtl } from "../src/worker/kv";
import { detectMtr4Risk } from "../src/worker/modrinth";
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
          return new Response("", { status: 204 });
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

    // 6. Owner logs in via unified login (default displayName "Admin" + ADMIN_PASSWORD), sees pendingCount = 1, approves 小明
    const adminLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(adminLogin.status).toBe(200);
    const adminLoginData = (await adminLogin.json()) as { user: { role: string } };
    expect(adminLoginData.user.role).toBe("owner");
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
        body: JSON.stringify({ displayName: "Alice", password: "password123" })
      }),
      env
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.4" },
        body: JSON.stringify({ displayName: "AliceHK", password: "password123" })
      }),
      env
    );
    expect(newLogin.status).toBe(200);

    // 7. Owner logs in via unified endpoint (default displayName "Admin" + ADMIN_PASSWORD), approves AliceHK
    const adminLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.5" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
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

    // AliceHK submits a suggestion
    const sugPost = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ type: "mod", targetName: "RailSignageMod" })
      }),
      env
    );
    expect(sugPost.status).toBe(201);

    // Unauthenticated GET /api/suggestions MUST anonymize submitter identity & hide custom avatar
    const guestBoardRes = await handleApiRequest(new Request("https://portal.example/api/suggestions"), env);
    expect(guestBoardRes.status).toBe(200);
    const guestBoardData = (await guestBoardRes.json()) as {
      items: Array<{
        submitterName: string;
        submitterAnonymous?: boolean;
        submitterId?: string;
        submitterAvatarUrl?: string;
        upvoters: string[];
      }>;
    };
    expect(guestBoardData.items[0].submitterName).toBe("已驗證會員");
    expect(guestBoardData.items[0].submitterAnonymous).toBe(true);
    expect(guestBoardData.items[0].submitterId).toBeUndefined();
    expect(guestBoardData.items[0].submitterAvatarUrl).toBeUndefined();
    expect(guestBoardData.items[0].upvoters).toEqual([]);

    // Authenticated approved member GET /api/suggestions hydrates real displayName & custom avatar
    const memberBoardRes = await handleApiRequest(
      new Request("https://portal.example/api/suggestions", { headers: { Cookie: cookieA } }),
      env
    );
    expect(memberBoardRes.status).toBe(200);
    const boardData = (await memberBoardRes.json()) as {
      items: Array<{
        submitterName: string;
        submitterAnonymous?: boolean;
        submitterAvatarUrl?: string;
        submitterAvatarColor?: string;
      }>;
    };
    expect(boardData.items[0].submitterName).toBe("AliceHK");
    expect(boardData.items[0].submitterAnonymous).toBe(false);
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

    // Owner updates own display name to JT257 & custom avatar -> reflected in /api/auth/me and unified login
    const adminEdit = await handleApiRequest(
      new Request("https://portal.example/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          displayName: "JT257",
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
    expect(adminMeData.user.displayName).toBe("JT257");
    expect(adminMeData.user.avatarDataUrl).toBe(validAvatar);

    // Old default name "Admin" no longer logs in after owner renamed to "JT257"
    const oldOwnerNameLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.6" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(oldOwnerNameLogin.status).toBe(401);

    // Re-login as owner via new displayName (case-insensitive "jt257") + ADMIN_PASSWORD returns owner role & custom profile
    const adminRelogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "3.3.3.7" },
        body: JSON.stringify({ displayName: "jt257", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(adminRelogin.status).toBe(200);
    const adminReloginData = (await adminRelogin.json()) as {
      user: { displayName: string; role: string; avatarDataUrl?: string };
    };
    expect(adminReloginData.user.role).toBe("owner");
    expect(adminReloginData.user.displayName).toBe("JT257");
    expect(adminReloginData.user.avatarDataUrl).toBe(validAvatar);
  });

  it("supports multi-tier Owner -> Delegated Admin -> Member permissions and blocks privilege escalation with 403", async () => {
    // 1. Register two members: ModHelper (will be promoted to admin) and RegularUser
    const regHelper = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.1" },
        body: JSON.stringify({ displayName: "ModHelper", password: "helperPass123", inviteCode: "MTR322" })
      }),
      env
    );
    const regRegular = await handleApiRequest(
      new Request("https://portal.example/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.2" },
        body: JSON.stringify({ displayName: "RegularUser", password: "regularPass123", inviteCode: "MTR322" })
      }),
      env
    );
    expect(regHelper.status).toBe(201);
    expect(regRegular.status).toBe(201);
    const helperUser = ((await regHelper.json()) as { user: { id: string } }).user;
    const regularUser = ((await regRegular.json()) as { user: { id: string } }).user;

    // 2. Owner logs in with default displayName "Admin" + ADMIN_PASSWORD
    const ownerLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.3" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(ownerLogin.status).toBe(200);
    const ownerCookie = extractCookie(ownerLogin);

    // Cannot promote pending member to admin before approval -> 400
    const promotePending = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(promotePending.status).toBe(400);

    // Approve ModHelper and promote to delegated admin
    await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperUser.id}/approve`, {
        method: "POST",
        headers: { Cookie: ownerCookie }
      }),
      env
    );
    const promoteOk = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(promoteOk.status).toBe(200);
    const promotedData = (await promoteOk.json()) as { user: { role: string } };
    expect(promotedData.user.role).toBe("admin");

    // 3. Delegated admin logs in via the SAME unified login form using their own member credentials
    const helperLogin = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "4.4.4.4" },
        body: JSON.stringify({ displayName: "ModHelper", password: "helperPass123" })
      }),
      env
    );
    expect(helperLogin.status).toBe(200);
    const helperLoginData = (await helperLogin.json()) as { user: { role: string; displayName: string } };
    expect(helperLoginData.user.role).toBe("admin");
    expect(helperLoginData.user.displayName).toBe("ModHelper");
    const helperCookie = extractCookie(helperLogin);

    // 4. Delegated admin can access /api/admin/users and approve normal pending accounts
    const helperList = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: helperCookie } }),
      env
    );
    expect(helperList.status).toBe(200);
    const helperListData = (await helperList.json()) as { owner: { role: string }; pendingCount: number };
    expect(helperListData.owner.role).toBe("owner");
    expect(helperListData.pendingCount).toBe(1);

    const helperApproveRegular = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${regularUser.id}/approve`, {
        method: "POST",
        headers: { Cookie: helperCookie }
      }),
      env
    );
    expect(helperApproveRegular.status).toBe(200);

    // 5. Delegated admin attempting to change ANY role -> 403
    const escalRole = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${regularUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: helperCookie },
        body: JSON.stringify({ role: "admin" })
      }),
      env
    );
    expect(escalRole.status).toBe(403);

    // Delegated admin attempting to disable/delete another admin account -> 403
    const escalDisableSelf = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperUser.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: helperCookie },
        body: JSON.stringify({ status: "disabled" })
      }),
      env
    );
    expect(escalDisableSelf.status).toBe(403);

    // 6. Owner revokes delegated admin back to member -> existing session immediately loses /api/admin/* access (403)
    const revokeRes = await handleApiRequest(
      new Request(`https://portal.example/api/admin/users/${helperUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ role: "member" })
      }),
      env
    );
    expect(revokeRes.status).toBe(200);

    const revokedAdminCheck = await handleApiRequest(
      new Request("https://portal.example/api/admin/users", { headers: { Cookie: helperCookie } }),
      env
    );
    expect(revokedAdminCheck.status).toBe(403);
  });
});


