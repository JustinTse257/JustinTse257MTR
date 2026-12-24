import {
  isAdminRole,
  type BatchOperation,
  type PortalConfig,
  type PublicUser,
  type SessionResponse,
  type SuggestionStatus,
  type SuggestionType
} from "../shared/types";
import {
  buildClearSessionCookie,
  buildSessionSetCookie,
  createSessionToken,
  getSessionCookie,
  timingSafeEqual,
  verifyPassword,
  verifySessionToken
} from "./crypto";
import {
  buildWhatsappResolutionText,
  notifyAdminNewRegistration,
  notifyDiscordResolution,
  notifyDiscordSuggestion
} from "./discord";
import {
  getPackInventory,
  listSuggestions,
  resolveSuggestionIssue,
  submitSuggestionOrUpvote,
  triggerBatchSyncWorkflow,
  uploadResourcePackToRelease
} from "./github";
import {
  buildUserAvatarLookup,
  checkRateLimit,
  createMemberUser,
  deleteMemberUser,
  getAdminProfile,
  getUserByDisplayName,
  getUserById,
  listAllUsers,
  normalizeDisplayName,
  resetMemberPassword,
  toPublicAdmin,
  toPublicUser,
  updateAdminProfile,
  updateMemberProfile,
  updateMemberRole,
  updateMemberStatus
} from "./kv";
import { checkModUpdates, fetchModrinthVersions, searchModrinth } from "./modrinth";
import type { Env } from "./types";

const MAX_UPLOAD_BYTES = 80 * 1024 * 1024; // 80 MB

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

async function resolveSessionUser(request: Request, env: Env): Promise<PublicUser | null> {
  if (!env.SESSION_SECRET) return null;
  const cookie = getSessionCookie(request);
  if (!cookie) return null;
  const payload = await verifySessionToken(cookie, env.SESSION_SECRET);
  if (!payload) return null;

  if (payload.sub === "admin" || payload.role === "owner") {
    const adminProfile = await getAdminProfile(env.PORTAL_KV);
    return toPublicAdmin(adminProfile, new Date(payload.iat * 1000).toISOString());
  }

  // Always hydrate member status, role & profile from KV so approve/disable/role/profile edits take effect immediately
  const record = await getUserById(env.PORTAL_KV, payload.sub);
  if (!record || record.status === "disabled") {
    return null;
  }
  return toPublicUser(record);
}

function validateSafeUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function validateBatchOperations(ops: unknown): { ok: true; operations: BatchOperation[] } | { ok: false; error: string } {
  if (!Array.isArray(ops) || ops.length === 0) {
    return { ok: false, error: "批量隊列為空 / Batch queue is empty." };
  }
  if (ops.length > 40) {
    return { ok: false, error: "單次最多支援 40 項變更 / Maximum 40 operations per batch." };
  }
  const allowedOps = new Set([
    "modrinth_add",
    "modrinth_update",
    "curseforge_add",
    "url_add_rp_auto",
    "url_add_rp_optional",
    "url_add_mod",
    "move_rp",
    "remove"
  ]);
  const safePathRe = /^(mods|config\/paxi\/resourcepacks|resourcepacks)\/[^/\\]+$/;
  const out: BatchOperation[] = [];

  for (const item of ops) {
    if (!item || typeof item !== "object") {
      return { ok: false, error: "無效的操作項目 / Invalid operation item." };
    }
    const rec = item as Record<string, unknown>;
    const op = String(rec.op || "");
    if (!allowedOps.has(op)) {
      return { ok: false, error: `不支援的操作類型：${op} / Unsupported op: ${op}` };
    }
    if (op === "move_rp") {
      const from = String(rec.from || "");
      const toMode = String(rec.to_mode || "");
      if (!/^(config\/paxi\/resourcepacks|resourcepacks)\/[^/\\]+$/.test(from) || from.includes("..")) {
        return { ok: false, error: `非法資源包路徑：${from} / Invalid resource pack path.` };
      }
      if (toMode !== "auto" && toMode !== "optional") {
        return { ok: false, error: "to_mode 必須為 auto 或 optional / Invalid to_mode." };
      }
      out.push({ op: "move_rp", from, to_mode: toMode, name: typeof rec.name === "string" ? rec.name : undefined });
    } else if (op === "remove") {
      const path = typeof rec.path === "string" ? rec.path.trim() : undefined;
      const name = typeof rec.name === "string" ? rec.name.trim() : undefined;
      if (path && (!safePathRe.test(path) || path.includes(".."))) {
        return { ok: false, error: `非法刪除路徑：${path} / Invalid remove path.` };
      }
      if (!path && !name) {
        return { ok: false, error: "remove 必須指定 path 或 name / remove requires path or name." };
      }
      out.push({
        op: "remove",
        path,
        name,
        side: rec.side === "client" || rec.side === "both" || rec.side === "server" ? rec.side : undefined,
        kind: rec.kind === "mod" || rec.kind === "resourcepack" ? rec.kind : undefined
      });
    } else {
      const url = String(rec.url || "").trim();
      if (!validateSafeUrl(url)) {
        return { ok: false, error: `無效網址：${url} / Invalid URL.` };
      }
      const side = rec.side === "client" ? "client" : "both";
      if (op === "modrinth_add") {
        const mf =
          rec.meta_folder === "config/paxi/resourcepacks" || rec.meta_folder === "resourcepacks" || rec.meta_folder === "mods"
            ? rec.meta_folder
            : undefined;
        out.push({
          op: "modrinth_add",
          url,
          name: typeof rec.name === "string" ? rec.name : undefined,
          side,
          meta_folder: mf
        });
      } else if (op === "modrinth_update") {
        const path = typeof rec.path === "string" ? rec.path.trim() : undefined;
        if (path && (!/^mods\/[^/\\]+\.pw\.toml$/.test(path) || path.includes(".."))) {
          return { ok: false, error: `非法模組路徑：${path}` };
        }
        out.push({
          op: "modrinth_update",
          path,
          name: typeof rec.name === "string" ? rec.name : undefined,
          url,
          side,
          currentVersion: typeof rec.currentVersion === "string" ? rec.currentVersion : undefined,
          newVersion: typeof rec.newVersion === "string" ? rec.newVersion : undefined
        });
      } else if (op === "curseforge_add" || op === "url_add_mod") {
        out.push({
          op,
          url,
          name: typeof rec.name === "string" ? rec.name : undefined,
          side
        });
      } else if (op === "url_add_rp_auto" || op === "url_add_rp_optional") {
        out.push({
          op,
          url,
          name: typeof rec.name === "string" ? rec.name : undefined
        });
      }
    }
  }
  return { ok: true, operations: out };
}

export async function handleApiRequest(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // 1. Public Portal Config (zero secrets exposed)
    if (path === "/api/config" && method === "GET") {
      const owner = env.GITHUB_OWNER || "JustinTse257";
      const repo = env.GITHUB_REPO || "JustinTse257MTR";
      const config: PortalConfig = {
        siteNameZh: "JustinTse257MTR 伺服器",
        siteNameEn: "JustinTse257MTR Server",
        mcVersion: "1.19.4",
        fabricLoaderMin: "0.18.4",
        mtrVersion: "3.2.2-hotfix-1",
        macInstallCmd: "curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash",
        winInstallCmd: "irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex",
        inviteRequired: Boolean(env.INVITE_CODE && env.INVITE_CODE.trim().length > 0),
        repoUrl: `https://github.com/${owner}/${repo}`,
        aternosModsUrl: "https://aternos.org/addons/"
      };
      return json(config);
    }

    // 2. Auth endpoints
    if (path === "/api/auth/me" && method === "GET") {
      const user = await resolveSessionUser(request, env);
      const body: SessionResponse = { authenticated: Boolean(user), user };
      return json(body);
    }

    if (path === "/api/auth/register" && method === "POST") {
      const body = await readJsonBody<{ displayName?: string; password?: string; inviteCode?: string }>(request);
      if (!body) return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);

      const clientIp = request.headers.get("CF-Connecting-IP") || "local";
      const rl = await checkRateLimit(env.PORTAL_KV, `register:${clientIp}`, 5, 600, 3);
      if (!rl.allowed) {
        return json(
          { error: `註冊過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many requests, retry in ${rl.retryAfter}s.` },
          429
        );
      }

      const requiredInvite = env.INVITE_CODE?.trim();
      if (requiredInvite) {
        const provided = String(body.inviteCode || "").trim();
        if (!provided || !timingSafeEqual(provided, requiredInvite)) {
          return json({ error: "群組暗號不正確 / Invalid invite code." }, 403);
        }
      }

      const created = await createMemberUser(env.PORTAL_KV, String(body.displayName || ""), String(body.password || ""));
      if (!created.ok) {
        return json({ error: created.error }, created.status);
      }

      const adminPortalUrl = `${url.origin}/#admin-members`;
      const notifyTask = notifyAdminNewRegistration(env, {
        displayName: created.user.displayName,
        createdAt: created.user.createdAt,
        adminPortalUrl
      });
      if (ctx) ctx.waitUntil(notifyTask);
      else await notifyTask;

      // Issue a pending session cookie so the member can view their pending status cleanly
      const token = await createSessionToken(
        {
          sub: created.user.id,
          displayName: created.user.displayName,
          role: "member",
          status: created.user.status
        },
        env.SESSION_SECRET
      );

      return json(
        {
          ok: true,
          user: toPublicUser(created.user),
          notifyAdminTextZh: `我喺 JustinTse257MTR 伺服器網站申請咗帳號《${created.user.displayName}》，麻煩幫手批核！`,
          notifyAdminTextEn: `I just registered an account "${created.user.displayName}" on the JustinTse257MTR Server portal, please approve!`
        },
        201,
        { "Set-Cookie": buildSessionSetCookie(token, request) }
      );
    }

    if (path === "/api/auth/login" && method === "POST") {
      const body = await readJsonBody<{ displayName?: string; password?: string }>(request);
      if (!body || !body.password) {
        return json({ error: "請填寫登入資料 / Missing credentials." }, 400);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "local";
      const rl = await checkRateLimit(env.PORTAL_KV, `login:${clientIp}`, 15, 300, 0);
      if (!rl.allowed) {
        return json(
          { error: `登入嘗試過多，請於 ${rl.retryAfter} 秒後再試 / Too many login attempts.` },
          429
        );
      }

      const displayName = String(body.displayName || "").trim();
      if (!displayName) {
        return json({ error: "請輸入顯示名稱 / Display name is required." }, 400);
      }

      // 1. Check Owner login against adminProfile.displayName (default "Admin", case-insensitive) + ADMIN_PASSWORD
      const adminProfile = await getAdminProfile(env.PORTAL_KV);
      if (normalizeDisplayName(displayName) === normalizeDisplayName(adminProfile.displayName)) {
        if (!env.ADMIN_PASSWORD || !timingSafeEqual(body.password, env.ADMIN_PASSWORD)) {
          return json({ error: "帳號或密碼不正確 / Invalid display name or password." }, 401);
        }
        const token = await createSessionToken(
          { sub: "admin", displayName: adminProfile.displayName, role: "owner", status: "approved" },
          env.SESSION_SECRET
        );
        const ownerUser = toPublicAdmin(adminProfile, new Date().toISOString());
        return json({ ok: true, user: ownerUser }, 200, { "Set-Cookie": buildSessionSetCookie(token, request) });
      }

      // 2. Check Member / Delegated Admin login from KV
      const record = await getUserByDisplayName(env.PORTAL_KV, displayName);
      if (!record) {
        return json({ error: "帳號或密碼不正確 / Invalid display name or password." }, 401);
      }
      const valid = await verifyPassword(body.password, record.passwordHash, record.passwordSalt, record.passwordIterations);
      if (!valid) {
        return json({ error: "帳號或密碼不正確 / Invalid display name or password." }, 401);
      }
      if (record.status === "disabled") {
        return json({ error: "此帳號已被管理員停用 / This account has been disabled by an admin." }, 403);
      }

      const effectiveRole = record.role === "admin" && record.status === "approved" ? "admin" : "member";
      const token = await createSessionToken(
        {
          sub: record.id,
          displayName: record.displayName,
          role: effectiveRole,
          status: record.status
        },
        env.SESSION_SECRET
      );
      return json({ ok: true, user: toPublicUser(record) }, 200, {
        "Set-Cookie": buildSessionSetCookie(token, request)
      });
    }

    if (path === "/api/auth/profile" && (method === "PATCH" || method === "POST")) {
      const user = await resolveSessionUser(request, env);
      if (!user) {
        return json({ error: "請先登入後再修改個人設定 / Please sign in to update your profile." }, 401);
      }
      const body = await readJsonBody<{
        displayName?: string;
        avatarColor?: string;
        avatarDataUrl?: string | null;
      }>(request);
      if (!body) {
        return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
      }

      if (user.role === "owner") {
        const res = await updateAdminProfile(env.PORTAL_KV, {
          displayName: body.displayName,
          avatarColor: body.avatarColor,
          avatarDataUrl: body.avatarDataUrl
        });
        if (!res.ok) {
          return json({ error: res.error }, res.status);
        }
        const token = await createSessionToken(
          { sub: "admin", displayName: res.profile.displayName, role: "owner", status: "approved" },
          env.SESSION_SECRET
        );
        return json({ ok: true, user: toPublicAdmin(res.profile) }, 200, {
          "Set-Cookie": buildSessionSetCookie(token, request)
        });
      }

      const res = await updateMemberProfile(env.PORTAL_KV, user.id, {
        displayName: body.displayName,
        avatarColor: body.avatarColor,
        avatarDataUrl: body.avatarDataUrl
      });
      if (!res.ok) {
        return json({ error: res.error }, res.status);
      }
      const effectiveRole = res.user.role === "admin" && res.user.status === "approved" ? "admin" : "member";
      const token = await createSessionToken(
        {
          sub: res.user.id,
          displayName: res.user.displayName,
          role: effectiveRole,
          status: res.user.status
        },
        env.SESSION_SECRET
      );
      return json({ ok: true, user: toPublicUser(res.user) }, 200, {
        "Set-Cookie": buildSessionSetCookie(token, request)
      });
    }

    if (path === "/api/auth/logout" && method === "POST") {
      return json({ ok: true }, 200, { "Set-Cookie": buildClearSessionCookie(request) });
    }

    // 3. Public Pack Inventory
    if (path === "/api/pack" && method === "GET") {
      const force = url.searchParams.get("refresh") === "1";
      let allowForce = false;
      if (force) {
        const user = await resolveSessionUser(request, env);
        allowForce = isAdminRole(user?.role);
      }
      const inventory = await getPackInventory(env, allowForce);
      return json(inventory);
    }

    // 4. Modrinth Search & Versions (public read-only helper)
    if (path === "/api/modrinth/search" && method === "GET") {
      const query = (url.searchParams.get("q") || "").trim();
      const type = url.searchParams.get("type") === "resourcepack" ? "resourcepack" : "mod";
      const only1194 = url.searchParams.get("only1194") !== "0";
      const limit = Number(url.searchParams.get("limit") || "10");
      if (!query) {
        return json({ hits: [] });
      }
      const hits = await searchModrinth({ query, type, only1194, limit });
      return json({ hits });
    }

    const modrinthVerMatch = path.match(/^\/api\/modrinth\/versions\/([^/]+)$/);
    if (modrinthVerMatch && method === "GET") {
      const projectId = decodeURIComponent(modrinthVerMatch[1]);
      const type = url.searchParams.get("type") === "resourcepack" ? "resourcepack" : "mod";
      const only1194 = url.searchParams.get("only1194") !== "0";
      const slug = url.searchParams.get("slug") || undefined;
      const versions = await fetchModrinthVersions(projectId, type, only1194, slug);
      return json({ versions });
    }

    // 5. Public Suggestions Board + Authenticated Member Submission
    if (path === "/api/suggestions" && method === "GET") {
      const force = url.searchParams.get("refresh") === "1";
      const user = await resolveSessionUser(request, env);
      const allowForce = Boolean(force && isAdminRole(user?.role));
      const canSeeMemberIdentity = Boolean(user && (isAdminRole(user.role) || user.status === "approved"));

      if (!canSeeMemberIdentity) {
        const rawItems = await listSuggestions(env, allowForce);
        const anonymized = rawItems.map((item) => ({
          ...item,
          submitterName: "已驗證會員",
          submitterAnonymous: true,
          submitterId: undefined,
          submitterAvatarUrl: undefined,
          submitterAvatarColor: "#64748B",
          upvoters: []
        }));
        return json({ items: anonymized });
      }

      const [rawItems, avatarLookup] = await Promise.all([
        listSuggestions(env, allowForce),
        buildUserAvatarLookup(env.PORTAL_KV)
      ]);
      const items = rawItems.map((item) => {
        const profile =
          (item.submitterId ? avatarLookup.byId.get(item.submitterId) : undefined) ||
          avatarLookup.byName.get(normalizeDisplayName(item.submitterName));
        if (!profile) {
          return { ...item, submitterAnonymous: false };
        }
        return {
          ...item,
          submitterName: profile.displayName || item.submitterName,
          submitterAnonymous: false,
          submitterAvatarUrl: profile.avatarDataUrl,
          submitterAvatarColor: profile.avatarColor
        };
      });
      return json({ items });
    }

    if (path === "/api/suggestions" && method === "POST") {
      const user = await resolveSessionUser(request, env);
      if (!user) {
        return json({ error: "請先登入已批核會員帳號 / Please sign in with an approved member account." }, 401);
      }
      if (!isAdminRole(user.role) && user.status !== "approved") {
        return json(
          { error: "你的帳號仍在等待管理員批核，暫時未能提交建議 / Your account is pending admin approval." },
          403
        );
      }

      const rl = await checkRateLimit(env.PORTAL_KV, `suggest:${user.id}`, 5, 600, 15);
      if (!rl.allowed) {
        return json(
          { error: `提交過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Rate limited, please wait ${rl.retryAfter}s.` },
          429
        );
      }

      const body = await readJsonBody<{
        type?: SuggestionType;
        targetName?: string;
        targetUrl?: string;
        modFile?: string;
        currentVersion?: string;
        notes?: string;
      }>(request);

      if (!body) return json({ error: "無效的請求格式 / Invalid JSON." }, 400);
      const type = body.type;
      if (type !== "mod" && type !== "resourcepack" && type !== "mod-update") {
        return json({ error: "無效的請求類型 / Invalid suggestion type." }, 400);
      }

      const targetName = String(body.targetName || "").trim();
      if (!targetName || targetName.length > 140) {
        return json({ error: "請填寫目標名稱（最多 140 字元） / Target name is required." }, 400);
      }
      const targetUrl = body.targetUrl ? String(body.targetUrl).trim() : undefined;
      if (targetUrl && !validateSafeUrl(targetUrl)) {
        return json({ error: "請輸入有效的 http(s) 連結 / Please enter a valid http(s) URL." }, 400);
      }
      const notes = body.notes ? String(body.notes).trim().slice(0, 1000) : undefined;
      const modFile = body.modFile ? String(body.modFile).trim() : undefined;
      const currentVersion = body.currentVersion ? String(body.currentVersion).trim() : undefined;

      // Always use server-side authenticated displayName & id (never trust client-supplied identity)
      const result = await submitSuggestionOrUpvote(env, {
        type,
        submitterId: user.id,
        submitterName: user.displayName,
        targetName,
        targetUrl,
        modFile,
        currentVersion,
        notes
      });

      if (!result.ok) {
        return json({ error: result.error, issueNumber: result.issueNumber }, result.status);
      }

      const notifyTask = notifyDiscordSuggestion(env, {
        type,
        submitterName: user.displayName,
        targetName,
        targetUrl,
        notes,
        issueNumber: result.issueNumber,
        issueUrl: result.issueUrl,
        deduplicated: result.deduplicated
      });
      if (ctx) ctx.waitUntil(notifyTask);
      else await notifyTask;

      return json(result, result.deduplicated ? 200 : 201);
    }

    // 6. Admin-only APIs (strict role check: owner or approved delegated admin)
    if (path.startsWith("/api/admin/")) {
      const user = await resolveSessionUser(request, env);
      if (!user) {
        return json({ error: "需要管理員登入 / Admin authentication required." }, 401);
      }
      if (!isAdminRole(user.role) || user.status !== "approved") {
        return json({ error: "權限不足，僅限管理員操作 / Forbidden: admin role required." }, 403);
      }
      const isOwner = user.role === "owner";

      // Admin: list users (plus owner profile for display)
      if (path === "/api/admin/users" && method === "GET") {
        const [allUsers, adminProfile] = await Promise.all([
          listAllUsers(env.PORTAL_KV),
          getAdminProfile(env.PORTAL_KV)
        ]);
        const users = allUsers.map(toPublicUser);
        const pendingCount = users.filter((u) => u.status === "pending").length;
        return json({ owner: toPublicAdmin(adminProfile), users, pendingCount });
      }

      // Owner-only: assign or revoke delegated admin role
      const roleMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
      if (roleMatch && method === "POST") {
        if (!isOwner) {
          return json({ error: "權限不足，僅主管理員可修改管理員角色 / Forbidden: owner role required." }, 403);
        }
        const body = await readJsonBody<{ role?: "member" | "admin" }>(request);
        if (!body || (body.role !== "member" && body.role !== "admin")) {
          return json({ error: "無效角色，僅支援 member 或 admin / Invalid role." }, 400);
        }
        const targetId = decodeURIComponent(roleMatch[1]);
        const target = await getUserById(env.PORTAL_KV, targetId);
        if (!target) return json({ error: "找不到該會員 / Member not found." }, 404);
        if (body.role === "admin" && target.status !== "approved") {
          return json({ error: "只可將已批核的會員設為管理員 / Only approved members can be promoted to admin." }, 400);
        }
        const updated = await updateMemberRole(env.PORTAL_KV, targetId, body.role);
        if (!updated) return json({ error: "找不到該會員 / Member not found." }, 404);
        return json({ ok: true, user: toPublicUser(updated) });
      }

      // Admin: approve user
      const approveMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/approve$/);
      if (approveMatch && method === "POST") {
        const updated = await updateMemberStatus(env.PORTAL_KV, decodeURIComponent(approveMatch[1]), "approved");
        if (!updated) return json({ error: "找不到該會員 / Member not found." }, 404);
        return json({ ok: true, user: toPublicUser(updated) });
      }

      // Admin: disable / enable user (delegated admin cannot modify another admin)
      const statusMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/status$/);
      if (statusMatch && method === "POST") {
        const body = await readJsonBody<{ status?: "approved" | "disabled" }>(request);
        if (!body || (body.status !== "approved" && body.status !== "disabled")) {
          return json({ error: "無效狀態 / Invalid status." }, 400);
        }
        const targetId = decodeURIComponent(statusMatch[1]);
        const target = await getUserById(env.PORTAL_KV, targetId);
        if (!target) return json({ error: "找不到該會員 / Member not found." }, 404);
        if (!isOwner && target.role === "admin") {
          return json({ error: "權限不足，僅主管理員可管理其他管理員帳號 / Forbidden: owner role required." }, 403);
        }
        const updated = await updateMemberStatus(env.PORTAL_KV, targetId, body.status);
        if (!updated) return json({ error: "找不到該會員 / Member not found." }, 404);
        return json({ ok: true, user: toPublicUser(updated) });
      }

      // Admin: reset password (delegated admin cannot reset another admin's password)
      const resetMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
      if (resetMatch && method === "POST") {
        const targetId = decodeURIComponent(resetMatch[1]);
        const target = await getUserById(env.PORTAL_KV, targetId);
        if (!target) return json({ error: "找不到該會員 / Member not found." }, 404);
        if (!isOwner && target.role === "admin") {
          return json({ error: "權限不足，僅主管理員可重設管理員密碼 / Forbidden: owner role required." }, 403);
        }
        const body = await readJsonBody<{ newPassword?: string }>(request);
        const res = await resetMemberPassword(env.PORTAL_KV, targetId, String(body?.newPassword || ""));
        if (!res.ok) return json({ error: res.error }, res.status);
        return json({ ok: true, user: toPublicUser(res.user) });
      }

      // Admin: delete / reject user (delegated admin cannot delete another admin)
      const delMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (delMatch && method === "DELETE") {
        const targetId = decodeURIComponent(delMatch[1]);
        const target = await getUserById(env.PORTAL_KV, targetId);
        if (!target) return json({ error: "找不到該會員 / Member not found." }, 404);
        if (!isOwner && target.role === "admin") {
          return json({ error: "權限不足，僅主管理員可刪除管理員帳號 / Forbidden: owner role required." }, 403);
        }
        const removed = await deleteMemberUser(env.PORTAL_KV, targetId);
        if (!removed) return json({ error: "找不到該會員 / Member not found." }, 404);
        return json({ ok: true });
      }

      // Admin: check mod updates via Modrinth
      if (path === "/api/admin/check-updates" && method === "GET") {
        const inventory = await getPackInventory(env, true);
        const updates = await checkModUpdates(inventory.mods);
        return json({ checkedAt: new Date().toISOString(), updates });
      }

      // Admin: upload local .zip resource pack to fixed GitHub Release
      if (path === "/api/admin/upload-release" && method === "POST") {
        const form = await request.formData();
        const fileEntry = form.get("file");
        if (!fileEntry || typeof fileEntry === "string") {
          return json({ error: "請選擇 .zip 資源包檔案 / Please provide a .zip file." }, 400);
        }
        const file = fileEntry as File;
        if (!file.name.toLowerCase().endsWith(".zip")) {
          return json({ error: "只支援上傳 .zip 資源包檔案 / Only .zip resource packs are allowed." }, 400);
        }
        if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
          return json({ error: "檔案大小須介乎 1B 至 80MB / File size must be between 1B and 80MB." }, 400);
        }
        const bytes = await file.arrayBuffer();
        const uploaded = await uploadResourcePackToRelease(env, file.name, bytes);
        return json({ ok: true, ...uploaded }, 201);
      }

      // Admin: trigger batch_sync workflow
      if (path === "/api/admin/batch-sync" && method === "POST") {
        const body = await readJsonBody<{ operations?: unknown }>(request);
        const checked = validateBatchOperations(body?.operations);
        if (!checked.ok) {
          return json({ error: checked.error }, 400);
        }
        const dispatched = await triggerBatchSyncWorkflow(env, checked.operations);
        return json({ ok: true, triggered: true, ...dispatched });
      }

      // Admin: resolve player suggestion (approve / update / decline)
      const resolveMatch = path.match(/^\/api\/admin\/suggestions\/(\d+)\/resolve$/);
      if (resolveMatch && method === "POST") {
        const issueNumber = Number(resolveMatch[1]);
        const body = await readJsonBody<{
          decision?: Exclude<SuggestionStatus, "pending">;
          reason?: string;
        }>(request);
        const decision = body?.decision;
        if (decision !== "approved" && decision !== "updated" && decision !== "declined") {
          return json({ error: "無效的審批決定 / Invalid decision." }, 400);
        }
        const reason = body?.reason ? String(body.reason).trim().slice(0, 500) : "";
        if (decision === "declined" && !reason) {
          return json({ error: "拒絕建議時請填寫原因 / Please provide a decline reason." }, 400);
        }

        const resolved = await resolveSuggestionIssue(env, {
          issueNumber,
          decision,
          reason,
          adminName: user.displayName
        });

        const notifyTask = notifyDiscordResolution(env, {
          issueNumber: resolved.issueNumber,
          issueUrl: resolved.issueUrl,
          targetName: resolved.targetName,
          submitterName: resolved.submitterName,
          decision,
          reason
        });
        if (ctx) ctx.waitUntil(notifyTask);
        else await notifyTask;

        const whatsappMessage = buildWhatsappResolutionText({
          issueNumber: resolved.issueNumber,
          targetName: resolved.targetName,
          submitterName: resolved.submitterName,
          decision,
          reason
        });

        return json({
          ok: true,
          item: resolved,
          whatsappMessage
        });
      }

      return json({ error: "Not found" }, 404);
    }

    return json({ error: "API route not found" }, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    // Never leak secrets in error strings
    return json({ error: message }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, ctx);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  }
};
