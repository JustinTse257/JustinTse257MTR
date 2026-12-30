import type { PublicUser } from "../shared/types";
import { formatPreviewMemberLabel } from "../shared/previewLabel";
import { buildSessionSetCookie, createSessionToken, getSessionCookie, verifySessionToken } from "./crypto";
import { notifyAdminAuditLog, PORTAL_BACKUP_URL, PORTAL_PRIMARY_URL } from "./discord";
import { appendAuditLog, getAdminProfile, getUserById, toPublicAdmin, toPublicUser } from "./kv";
import type { Env, SessionPayload } from "./types";

export type WaitUntilContext = Pick<ExecutionContext, "waitUntil">;

export interface WorkerRouteContext {
  request: Request;
  env: Env;
  ctx?: WaitUntilContext;
  url: URL;
  path: string;
  method: string;
}

export interface AdminRouteContext extends WorkerRouteContext {
  user: PublicUser;
}

export const MAX_UPLOAD_BYTES = 95 * 1024 * 1024; // 95 MB streaming upload cap (below Cloudflare 100 MB limit)

export const PROD_ALLOWED_ORIGINS = new Set([
  PORTAL_PRIMARY_URL.replace(/\/$/, ""),
  PORTAL_BACKUP_URL.replace(/\/$/, "")
]);

export const PAGES_PREVIEW_ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.justintse257mtr-server-web\.pages\.dev$/i;
export const LOCAL_DEV_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

export const WRITE_ORIGIN_EXEMPT_PATHS = new Set([
  "/api/installer-report",
  "/api/internal/packwiz-callback"
]);

export function isAllowedWriteOrigin(origin: string): boolean {
  const clean = origin.trim().replace(/\/$/, "");
  if (!clean) return false;
  return (
    PROD_ALLOWED_ORIGINS.has(clean) ||
    PAGES_PREVIEW_ORIGIN_RE.test(clean) ||
    LOCAL_DEV_ORIGIN_RE.test(clean)
  );
}

export function isAllowedRelayTargetOrigin(origin: string): boolean {
  const clean = origin.trim().replace(/\/$/, "");
  return PROD_ALLOWED_ORIGINS.has(clean);
}

export function applySecurityHeaders(response: Response, options?: { isHtml?: boolean }): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (options?.isHtml) {
    if (!headers.has("Content-Security-Policy")) {
      headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    }
  } else if (!headers.has("Content-Security-Policy")) {
    headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function validateWriteRequestOrigin(request: Request, path: string): { ok: true } | { ok: false; error: string } {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }
  if (WRITE_ORIGIN_EXEMPT_PATHS.has(path)) {
    return { ok: true };
  }

  const secFetchSite = (request.headers.get("Sec-Fetch-Site") || "").trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return { ok: false, error: "跨來源寫入請求已被拒絕 / Cross-site write request blocked." };
  }

  const originHeader = (request.headers.get("Origin") || "").trim();
  if (originHeader) {
    if (!isAllowedWriteOrigin(originHeader)) {
      return { ok: false, error: "未授權的來源網域 / Origin not in allowlist." };
    }
    return { ok: true };
  }

  const refererHeader = (request.headers.get("Referer") || "").trim();
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (!isAllowedWriteOrigin(refOrigin)) {
        return { ok: false, error: "未授權的參照來源 / Referer origin not in allowlist." };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "無效的 Referer 標頭 / Invalid Referer header." };
    }
  }

  // When hitting production origins directly without Origin/Referer headers, block browserless CSRF spoofing
  const reqOrigin = new URL(request.url).origin;
  if (PROD_ALLOWED_ORIGINS.has(reqOrigin) || PAGES_PREVIEW_ORIGIN_RE.test(reqOrigin)) {
    return { ok: false, error: "缺少來源標頭（Origin） / Missing Origin header for write request." };
  }

  return { ok: true };
}

export async function extractStreamingUpload(
  request: Request,
  allowedExts: Array<".zip" | ".jar">
): Promise<
  | { ok: true; fileName: string; body: ReadableStream<Uint8Array>; contentLength?: number }
  | { ok: false; status: number; error: string }
> {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  const extHint = allowedExts.join(" / ");

  if (ct.includes("multipart/form-data")) {
    const form = await request.formData();
    const fileEntry = form.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      return { ok: false, status: 400, error: `請選擇 ${extHint} 檔案 / Please provide a ${extHint} file.` };
    }
    const file = fileEntry as File;
    const lowerName = file.name.toLowerCase();
    if (!allowedExts.some((ext) => lowerName.endsWith(ext))) {
      return { ok: false, status: 400, error: `只支援上傳 ${extHint} 檔案 / Only ${extHint} files are allowed.` };
    }
    if (file.size <= 0) {
      return { ok: false, status: 400, error: "檔案不可為空 / File cannot be empty." };
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return {
        ok: false,
        status: 413,
        error:
          "此檔案超過網站免費直傳上限（95 MB），請改用外部雲端分享連結（支援直連、GitHub Release、Google Drive、Dropbox、Pixeldrain） / File exceeds the 95 MB direct upload limit. Please use an external cloud share link."
      };
    }
    return {
      ok: true,
      fileName: file.name,
      body: file.stream() as ReadableStream<Uint8Array>,
      contentLength: file.size
    };
  }

  const rawHeaderName = request.headers.get("x-upload-filename") || "";
  let fileName = "";
  try {
    fileName = decodeURIComponent(rawHeaderName).trim();
  } catch {
    fileName = rawHeaderName.trim();
  }
  if (!fileName) {
    return { ok: false, status: 400, error: "缺少上傳檔名（X-Upload-Filename） / Missing upload filename." };
  }
  const lowerName = fileName.toLowerCase();
  if (!allowedExts.some((ext) => lowerName.endsWith(ext))) {
    return { ok: false, status: 400, error: `只支援上傳 ${extHint} 檔案 / Only ${extHint} files are allowed.` };
  }

  const rawLen = request.headers.get("content-length");
  let contentLength: number | undefined;
  if (rawLen !== null && rawLen.trim() !== "") {
    const parsedLen = Number(rawLen);
    if (!Number.isFinite(parsedLen) || parsedLen <= 0) {
      return { ok: false, status: 400, error: "檔案不可為空 / File cannot be empty." };
    }
    if (parsedLen > MAX_UPLOAD_BYTES) {
      return {
        ok: false,
        status: 413,
        error:
          "此檔案超過網站免費直傳上限（95 MB），請改用外部雲端分享連結（支援直連、GitHub Release、Google Drive、Dropbox、Pixeldrain） / File exceeds the 95 MB direct upload limit. Please use an external cloud share link."
      };
    }
    contentLength = parsedLen;
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "上傳內容不可為空 / Empty upload stream." };
  }

  return {
    ok: true,
    fileName,
    body: request.body as ReadableStream<Uint8Array>,
    contentLength
  };
}

export function isOwner(user: PublicUser | null): boolean {
  return user?.role === "owner";
}

export function isStaff(user: PublicUser | null): boolean {
  return user?.role === "owner" || user?.role === "admin";
}

export function isVerifiedMember(user: PublicUser | null): boolean {
  return Boolean(user && (isStaff(user) || user.status === "approved"));
}

export async function recordAuditAndNotify(
  env: Env,
  ctx: WaitUntilContext | undefined,
  actor: PublicUser,
  input: {
    action: string;
    summaryZh: string;
    summaryEn: string;
    details?: Record<string, unknown>;
    ownerOnly?: boolean;
    silent?: boolean;
  }
): Promise<void> {
  const entry = await appendAuditLog(env.PORTAL_KV, {
    actorName: actor.displayName,
    actorRole: actor.role,
    action: input.action,
    summaryZh: input.summaryZh,
    summaryEn: input.summaryEn,
    details: input.details,
    ownerOnly: input.ownerOnly,
    silent: input.silent
  });
  if (input.silent) return;
  const notifyTask = notifyAdminAuditLog(env, entry);
  if (ctx) ctx.waitUntil(notifyTask);
  else await notifyTask;
}

export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": "frame-ancestors 'none'",
      ...extraHeaders
    }
  });
}

export async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export async function resolveSessionState(
  request: Request,
  env: Env
): Promise<{ user: PublicUser | null; rememberMe: boolean; payload: SessionPayload | null }> {
  if (!env.SESSION_SECRET) return { user: null, rememberMe: false, payload: null };
  const cookie = getSessionCookie(request);
  if (!cookie) return { user: null, rememberMe: false, payload: null };
  const payload = await verifySessionToken(cookie, env.SESSION_SECRET);
  if (!payload) return { user: null, rememberMe: false, payload: null };
  const rememberMe = Boolean(payload.rm);

  // Owner session (sub === "admin") — backward-compatible with older tokens that had role === "admin" & sub === "admin"
  if (payload.sub === "admin" || payload.role === "owner") {
    const adminProfile = await getAdminProfile(env.PORTAL_KV);
    return {
      user: toPublicAdmin(adminProfile, new Date(payload.iat * 1000).toISOString()),
      rememberMe,
      payload
    };
  }

  // Always hydrate member status, delegated role & profile from KV so approve/disable/role/profile edits take effect immediately
  const record = await getUserById(env.PORTAL_KV, payload.sub);
  if (!record || record.status === "disabled") {
    return { user: null, rememberMe: false, payload: null };
  }
  return { user: toPublicUser(record), rememberMe, payload };
}

export async function resolveSessionUser(request: Request, env: Env): Promise<PublicUser | null> {
  const state = await resolveSessionState(request, env);
  return state.user;
}

export async function buildSlidingRefreshHeaders(
  request: Request,
  env: Env,
  session: { user: PublicUser | null; rememberMe: boolean }
): Promise<Record<string, string> | undefined> {
  if (!session.user || !session.rememberMe || !env.SESSION_SECRET) return undefined;
  const freshToken = await createSessionToken(
    {
      sub: session.user.role === "owner" ? "admin" : session.user.id,
      displayName: session.user.displayName,
      role: session.user.role,
      status: session.user.status
    },
    env.SESSION_SECRET,
    { rememberMe: true }
  );
  return { "Set-Cookie": buildSessionSetCookie(freshToken, request, { rememberMe: true }) };
}

/**
 * Strictly honors `X-Portal-Preview-As` ONLY when the REAL authenticated session is `owner`.
 * Non-owners (admin / approved / pending / guest) passing this header are silently ignored.
 */
export async function resolveEffectivePreviewUser(
  request: Request,
  env: Env,
  realUser: PublicUser | null
): Promise<{
  effectiveUser: PublicUser | null;
  previewActive: { mode: string; label: string } | null;
}> {
  if (!realUser || realUser.role !== "owner") {
    return { effectiveUser: realUser, previewActive: null };
  }
  const raw = (request.headers.get("X-Portal-Preview-As") || "").trim();
  if (!raw) {
    return { effectiveUser: realUser, previewActive: null };
  }
  if (raw === "guest") {
    return { effectiveUser: null, previewActive: { mode: "guest", label: "訪客" } };
  }
  if (raw === "pending") {
    return {
      effectiveUser: {
        id: "preview-pending",
        displayName: "待批核會員",
        role: "member",
        status: "pending",
        avatarColor: "#b45309",
        initials: "PP",
        createdAt: ""
      },
      previewActive: { mode: "pending", label: "待批核會員" }
    };
  }
  if (raw === "approved") {
    return {
      effectiveUser: {
        id: "preview-approved",
        displayName: "已批核會員",
        role: "member",
        status: "approved",
        avatarColor: "#0f8a52",
        initials: "PM",
        createdAt: ""
      },
      previewActive: { mode: "approved", label: "已批核會員" }
    };
  }
  if (raw === "admin") {
    return {
      effectiveUser: {
        id: "preview-admin",
        displayName: "管理員",
        role: "admin",
        status: "approved",
        avatarColor: "#1d4ed8",
        initials: "PA",
        createdAt: ""
      },
      previewActive: { mode: "admin", label: "管理員" }
    };
  }
  if (raw.startsWith("user:")) {
    const targetId = raw.slice(5).trim();
    if (!targetId || targetId === "admin") {
      return { effectiveUser: realUser, previewActive: null };
    }
    const found = await getUserById(env.PORTAL_KV, targetId);
    if (!found) {
      return { effectiveUser: realUser, previewActive: null };
    }
    const pub = toPublicUser(found);
    return {
      effectiveUser: pub,
      previewActive: {
        mode: `user:${pub.id}`,
        label: formatPreviewMemberLabel(pub)
      }
    };
  }
  return { effectiveUser: realUser, previewActive: null };
}

export function validateSafeUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
