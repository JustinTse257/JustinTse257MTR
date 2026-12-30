import type { SessionResponse } from "../../shared/types";
import {
  buildClearSessionCookie,
  buildSessionSetCookie,
  createSessionToken,
  timingSafeEqual,
  verifyPassword
} from "../crypto";
import {
  notifyAdminNewRegistration,
  notifyAdminPasswordResetRequest,
  notifyAdminWhitelistUpdate
} from "../discord";
import {
  AUTH_RELAY_TTL_MS,
  changeMemberPassword,
  checkRateLimit,
  consumeAuthRelayCode,
  createAuthRelayCode,
  createMemberUser,
  getAdminProfile,
  getUserByDisplayName,
  getUserById,
  getUserByLoginIdentifier,
  normalizeDisplayName,
  toPublicAdmin,
  toPublicUser,
  updateAdminProfile,
  updateMemberProfile
} from "../kv";
import {
  type WorkerRouteContext,
  buildSlidingRefreshHeaders,
  isAllowedRelayTargetOrigin,
  json,
  PROD_ALLOWED_ORIGINS,
  readJsonBody,
  resolveSessionState
} from "../routeContext";

export async function handleAuthRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, ctx, url, path, method } = routeCtx;

  // 2. Auth endpoints
  if (path === "/api/auth/me" && method === "GET") {
    const session = await resolveSessionState(request, env);
    const body: SessionResponse = { authenticated: Boolean(session.user), user: session.user };
    const slidingHeaders = await buildSlidingRefreshHeaders(request, env, session);
    return json(body, 200, slidingHeaders);
  }

  if (path === "/api/auth/register" && method === "POST") {
    const body = await readJsonBody<{
      displayName?: string;
      password?: string;
      inviteCode?: string;
      minecraftId?: string;
      email?: string;
      adminNote?: string;
      rememberMe?: boolean;
    }>(request);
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

    const created = await createMemberUser(
      env.PORTAL_KV,
      String(body.displayName || ""),
      String(body.password || ""),
      {
        minecraftId: body.minecraftId,
        email: body.email,
        adminNote: body.adminNote
      }
    );
    if (!created.ok) {
      return json({ error: created.error }, created.status);
    }

    const adminPortalUrl = `${url.origin}/#admin-members`;
    const notifyTask = notifyAdminNewRegistration(env, {
      displayName: created.user.displayName,
      createdAt: created.user.createdAt,
      adminPortalUrl,
      minecraftId: created.user.minecraftId,
      email: created.user.email,
      adminNote: created.user.adminNote
    });
    if (ctx) ctx.waitUntil(notifyTask);
    else await notifyTask;

    const rememberMe = Boolean(body.rememberMe);
    // Issue pending session cookie immediately so newly registered members can view install instructions right away
    const token = await createSessionToken(
      {
        sub: created.user.id,
        displayName: created.user.displayName,
        role: "member",
        status: created.user.status
      },
      env.SESSION_SECRET,
      { rememberMe }
    );

    return json(
      {
        ok: true,
        user: toPublicUser(created.user),
        notifyAdminTextZh: `我喺 JustinTse257MTR 伺服器網站申請咗帳號《${created.user.displayName}》，麻煩幫手批核！`,
        notifyAdminTextEn: `I just registered an account "${created.user.displayName}" on the JustinTse257MTR Server portal, please approve!`
      },
      201,
      { "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe }) }
    );
  }

  if (path === "/api/auth/login" && method === "POST") {
    const body = await readJsonBody<{
      mode?: "member" | "admin";
      identifier?: string;
      displayName?: string;
      password?: string;
      rememberMe?: boolean;
    }>(request);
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

    const rememberMe = Boolean(body.rememberMe);
    const adminProfile = await getAdminProfile(env.PORTAL_KV);
    const loginInput = String(body.identifier ?? body.displayName ?? "").trim();

    // Unified owner login: matches adminProfile.displayName (case-insensitive) + ADMIN_PASSWORD,
    // or explicit legacy mode === "admin" for backward compatibility
    const isOwnerNameMatch =
      body.mode === "admin" ||
      (loginInput.length > 0 && normalizeDisplayName(loginInput) === normalizeDisplayName(adminProfile.displayName));

    if (isOwnerNameMatch) {
      if (!env.ADMIN_PASSWORD || !timingSafeEqual(body.password, env.ADMIN_PASSWORD)) {
        return json({ error: "帳號或密碼不正確 / Invalid display name or password." }, 401);
      }
      const token = await createSessionToken(
        { sub: "admin", displayName: adminProfile.displayName, role: "owner", status: "approved" },
        env.SESSION_SECRET,
        { rememberMe }
      );
      const ownerUser = toPublicAdmin(adminProfile, new Date().toISOString());
      return json({ ok: true, user: ownerUser }, 200, {
        "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe })
      });
    }

    if (!loginInput) {
      return json({ error: "請輸入顯示名稱或 Email / Display name or email is required." }, 400);
    }
    const record = await getUserByLoginIdentifier(env.PORTAL_KV, loginInput);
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

    // Allow both pending and approved (including delegated admin) accounts to sign in
    const memberRole = record.role === "admin" ? "admin" : "member";
    const token = await createSessionToken(
      {
        sub: record.id,
        displayName: record.displayName,
        role: memberRole,
        status: record.status
      },
      env.SESSION_SECRET,
      { rememberMe }
    );
    return json({ ok: true, user: toPublicUser(record) }, 200, {
      "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe })
    });
  }

  // 2a. Cross-domain one-time login relay (.jt257.is-a.dev <-> .pages.dev)
  if (path === "/api/auth/relay/create" && method === "POST") {
    const session = await resolveSessionState(request, env);
    if (!session.user) {
      return json({ error: "請先登入後再切換網域 / Please sign in before relaying session." }, 401);
    }
    const rl = await checkRateLimit(env.PORTAL_KV, `relay_create:${session.user.id}`, 10, 300, 0);
    if (!rl.allowed) {
      return json(
        { error: `切換過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many relay attempts.` },
        429
      );
    }
    const body = await readJsonBody<{ targetOrigin?: string }>(request);
    const rawTarget = String(body?.targetOrigin || "").trim().replace(/\/$/, "");
    if (!isAllowedRelayTargetOrigin(rawTarget)) {
      return json(
        { error: "目標網域不在允許清單內 / Target origin is not allowed for login relay." },
        400
      );
    }
    const created = await createAuthRelayCode(env.PORTAL_KV, {
      userId: session.user.role === "owner" ? "admin" : session.user.id,
      role: session.user.role,
      rememberMe: session.rememberMe,
      targetOrigin: rawTarget
    });
    return json({
      ok: true,
      code: created.code,
      expiresIn: Math.floor(AUTH_RELAY_TTL_MS / 1000),
      targetOrigin: rawTarget
    });
  }

  if (path === "/api/auth/relay/redeem" && method === "POST") {
    const clientIp = request.headers.get("CF-Connecting-IP") || "local";
    const rl = await checkRateLimit(env.PORTAL_KV, `relay_redeem:${clientIp}`, 20, 300, 0);
    if (!rl.allowed) {
      return json({ error: `驗證過於頻繁，請稍後再試 / Too many attempts.` }, 429);
    }
    const body = await readJsonBody<{ code?: string }>(request);
    const code = String(body?.code || "").trim();
    if (!code) {
      return json({ error: "缺少接力驗證碼 / Missing relay code." }, 400);
    }
    const record = await consumeAuthRelayCode(env.PORTAL_KV, code);
    if (!record) {
      return json({ error: "登入接力碼無效或已過期 / Relay code is invalid or expired." }, 401);
    }
    const incomingOrigin = (request.headers.get("Origin") || url.origin).trim().replace(/\/$/, "");
    if (PROD_ALLOWED_ORIGINS.has(incomingOrigin) && incomingOrigin !== record.targetOrigin) {
      return json({ error: "接力網域不符 / Relay target origin mismatch." }, 403);
    }

    if (record.userId === "admin" || record.role === "owner") {
      const adminProfile = await getAdminProfile(env.PORTAL_KV);
      const token = await createSessionToken(
        { sub: "admin", displayName: adminProfile.displayName, role: "owner", status: "approved" },
        env.SESSION_SECRET,
        { rememberMe: record.rememberMe }
      );
      return json({ ok: true, user: toPublicAdmin(adminProfile, new Date().toISOString()) }, 200, {
        "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe: record.rememberMe })
      });
    }

    const member = await getUserById(env.PORTAL_KV, record.userId);
    if (!member || member.status === "disabled") {
      return json({ error: "此帳號無效或已被停用 / Account is invalid or disabled." }, 403);
    }
    const token = await createSessionToken(
      {
        sub: member.id,
        displayName: member.displayName,
        role: member.role === "admin" ? "admin" : "member",
        status: member.status
      },
      env.SESSION_SECRET,
      { rememberMe: record.rememberMe }
    );
    return json({ ok: true, user: toPublicUser(member) }, 200, {
      "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe: record.rememberMe })
    });
  }

  if (path === "/api/auth/profile" && (method === "PATCH" || method === "POST")) {
    const session = await resolveSessionState(request, env);
    const user = session.user;
    if (!user) {
      return json({ error: "請先登入後再修改個人設定 / Please sign in to update your profile." }, 401);
    }
    const rl = await checkRateLimit(env.PORTAL_KV, `profile:${user.id}`, 20, 300, 0);
    if (!rl.allowed) {
      return json(
        { error: `修改過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many profile updates, retry in ${rl.retryAfter}s.` },
        429
      );
    }
    const body = await readJsonBody<{
      displayName?: string;
      avatarColor?: string;
      avatarDataUrl?: string | null;
      devMode?: boolean;
      minecraftId?: string | null;
      email?: string | null;
    }>(request);
    if (!body) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }

    if (body.devMode !== undefined && user.role !== "owner") {
      return json(
        { error: "權限不足：只有主管理員可切換開發者模式 / Forbidden: Developer Mode is restricted to the Owner." },
        403
      );
    }

    if (user.role === "owner") {
      const res = await updateAdminProfile(env.PORTAL_KV, {
        displayName: body.displayName,
        avatarColor: body.avatarColor,
        avatarDataUrl: body.avatarDataUrl,
        devMode: body.devMode
      });
      if (!res.ok) {
        return json({ error: res.error }, res.status);
      }
      const token = await createSessionToken(
        { sub: "admin", displayName: res.profile.displayName, role: "owner", status: "approved" },
        env.SESSION_SECRET,
        { rememberMe: session.rememberMe }
      );
      return json({ ok: true, user: toPublicAdmin(res.profile) }, 200, {
        "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe: session.rememberMe })
      });
    }

    const res = await updateMemberProfile(env.PORTAL_KV, user.id, {
      displayName: body.displayName,
      avatarColor: body.avatarColor,
      avatarDataUrl: body.avatarDataUrl,
      minecraftId: body.minecraftId,
      email: body.email
    });
    if (!res.ok) {
      return json({ error: res.error }, res.status);
    }

    // Notify Admin Inbox with [白名單] whenever a member first fills or modifies their Minecraft ID
    if (res.minecraftIdChanged) {
      const wlTask = notifyAdminWhitelistUpdate(env, {
        displayName: res.user.displayName,
        previousMinecraftId: res.minecraftIdChanged.previous,
        newMinecraftId: res.minecraftIdChanged.current,
        updatedAt: res.user.updatedAt,
        adminPortalUrl: `${url.origin}/?tab=admin&sub=users`
      });
      if (ctx) ctx.waitUntil(wlTask);
      else await wlTask;
    }

    const token = await createSessionToken(
      {
        sub: res.user.id,
        displayName: res.user.displayName,
        role: res.user.role === "admin" ? "admin" : "member",
        status: res.user.status
      },
      env.SESSION_SECRET,
      { rememberMe: session.rememberMe }
    );
    return json({ ok: true, user: toPublicUser(res.user) }, 200, {
      "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe: session.rememberMe })
    });
  }

  if (path === "/api/auth/change-password" && method === "POST") {
    const session = await resolveSessionState(request, env);
    const user = session.user;
    if (!user) {
      return json({ error: "請先登入後再修改密碼 / Please sign in to change your password." }, 401);
    }
    if (user.role === "owner") {
      return json(
        {
          error:
            "主管理員密碼由 Cloudflare Secret (ADMIN_PASSWORD) 管理，請於部署環境更新 / Owner password is managed via ADMIN_PASSWORD secret."
        },
        400
      );
    }
    const rl = await checkRateLimit(env.PORTAL_KV, `chpwd:${user.id}`, 10, 300, 0);
    if (!rl.allowed) {
      return json(
        { error: `修改密碼嘗試過多，請於 ${rl.retryAfter} 秒後再試 / Too many attempts, retry in ${rl.retryAfter}s.` },
        429
      );
    }
    const body = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(request);
    if (!body) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const res = await changeMemberPassword(
      env.PORTAL_KV,
      user.id,
      String(body.currentPassword || ""),
      String(body.newPassword || "")
    );
    if (!res.ok) {
      return json({ error: res.error }, res.status);
    }
    const token = await createSessionToken(
      {
        sub: res.user.id,
        displayName: res.user.displayName,
        role: res.user.role === "admin" ? "admin" : "member",
        status: res.user.status
      },
      env.SESSION_SECRET,
      { rememberMe: session.rememberMe }
    );
    return json({ ok: true, user: toPublicUser(res.user) }, 200, {
      "Set-Cookie": buildSessionSetCookie(token, request, { rememberMe: session.rememberMe })
    });
  }

  if (path === "/api/auth/forgot-password" && method === "POST") {
    const body = await readJsonBody<{ displayName?: string }>(request);
    const displayName = String(body?.displayName || "").trim();
    if (!displayName || Array.from(displayName).length < 2 || Array.from(displayName).length > 30) {
      return json({ error: "請輸入有效的顯示名稱 / Please enter a valid display name." }, 400);
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "local";
    const ipRl = await checkRateLimit(env.PORTAL_KV, `forgot:ip:${clientIp}`, 5, 600, 0);
    if (!ipRl.allowed) {
      return json(
        {
          error: `重設密碼申請過於頻繁，請於 ${ipRl.retryAfter} 秒後再試 / Too many password reset requests, retry in ${ipRl.retryAfter}s.`
        },
        429
      );
    }

    const norm = normalizeDisplayName(displayName);
    const nameRl = await checkRateLimit(env.PORTAL_KV, `forgot:name:${norm}`, 3, 600, 0);
    if (!nameRl.allowed) {
      return json(
        {
          error: `此名稱的申請過於頻繁，請於 ${nameRl.retryAfter} 秒後再試 / Too many requests for this name, retry in ${nameRl.retryAfter}s.`
        },
        429
      );
    }

    // Check whether a matching member exists without leaking existence in the HTTP response
    const existing = await getUserByDisplayName(env.PORTAL_KV, displayName);
    const adminPortalUrl = `${url.origin}/?tab=admin&sub=users`;
    const forgotTask = notifyAdminPasswordResetRequest(env, {
      displayName,
      accountFound: Boolean(existing),
      requestedAt: new Date().toISOString(),
      adminPortalUrl
    });
    if (ctx) ctx.waitUntil(forgotTask);
    else await forgotTask;

    // Anti-enumeration: identical 200 response whether account exists or not
    return json({
      ok: true,
      messageZh:
        "已向管理員發送重設密碼通知！請透過 WhatsApp 聯絡管理員核實身份並取得新密碼（系統不會自動更改密碼）。",
      messageEn:
        "Password reset request sent to admins! Please contact an admin via WhatsApp to verify your identity and receive a new password (passwords are not changed automatically)."
    });
  }

  if (path === "/api/auth/logout" && method === "POST") {
    return json({ ok: true }, 200, { "Set-Cookie": buildClearSessionCookie(request) });
  }

  return null;
}
