import { GitHubApiError } from "./github";
import { KvRateLimitError } from "./kv";
import { handleMirrorRequest } from "./mirror";
import type { Env } from "./types";
import {
  applySecurityHeaders,
  isAllowedRelayTargetOrigin,
  isAllowedWriteOrigin,
  isStaff,
  json,
  resolveSessionUser,
  validateWriteRequestOrigin,
  type AdminRouteContext,
  type WaitUntilContext,
  type WorkerRouteContext
} from "./routeContext";
import { handleAdminPackRoutes } from "./routes/adminPack";
import { handleAdminSettingsRoutes } from "./routes/adminSettings";
import { handleAuthRoutes } from "./routes/auth";
import { handleInternalRoutes } from "./routes/internal";
import { handlePublicRoutes, parseMcStatusPayload, type McStatusApiPayload } from "./routes/public";
import { handleAdminSuggestionRoutes, handleSuggestionsRoutes } from "./routes/suggestions";

export {
  applySecurityHeaders,
  isAllowedRelayTargetOrigin,
  isAllowedWriteOrigin,
  parseMcStatusPayload,
  type McStatusApiPayload,
  type WaitUntilContext
};

export async function handleApiRequest(request: Request, env: Env, ctx?: WaitUntilContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // 0. Strict Origin allowlist guard for all write APIs (exempting non-browser installer-report & packwiz-callback)
    const originCheck = validateWriteRequestOrigin(request, path);
    if (!originCheck.ok) {
      return json({ error: originCheck.error }, 403);
    }

    const routeCtx: WorkerRouteContext = { request, env, ctx, url, path, method };

    // 0a–0b. Internal webhooks & anonymous installer reports
    const internalRes = await handleInternalRoutes(routeCtx);
    if (internalRes) return internalRes;

    // 1, 3, 4, 5b. Public health, config/bootstrap, server-status, pack, server-info, Modrinth helpers & changelog
    const publicRes = await handlePublicRoutes(routeCtx);
    if (publicRes) return publicRes;

    // 2. Authentication, registration, cross-domain relay, profile & password flows
    const authRes = await handleAuthRoutes(routeCtx);
    if (authRes) return authRes;

    // 5. Public & member suggestions board, attachments, uploads & draft polls
    const suggestionsRes = await handleSuggestionsRoutes(routeCtx);
    if (suggestionsRes) return suggestionsRes;

    // 6. Admin / Owner APIs (strict role check)
    if (path.startsWith("/api/admin/")) {
      const user = await resolveSessionUser(request, env);
      if (!user) {
        return json({ error: "需要管理員登入 / Admin authentication required." }, 401);
      }
      if (!isStaff(user)) {
        return json({ error: "權限不足，僅限管理員操作 / Forbidden: admin role required." }, 403);
      }

      const adminCtx: AdminRouteContext = { ...routeCtx, user };

      const adminSettingsRes = await handleAdminSettingsRoutes(adminCtx);
      if (adminSettingsRes) return adminSettingsRes;

      const adminPackRes = await handleAdminPackRoutes(adminCtx);
      if (adminPackRes) return adminPackRes;

      const adminSuggestionsRes = await handleAdminSuggestionRoutes(adminCtx);
      if (adminSuggestionsRes) return adminSuggestionsRes;

      return json({ error: "Not found" }, 404);
    }

    return json({ error: "API route not found" }, 404);
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return json({ error: err.message }, err.status);
    }
    if (err instanceof KvRateLimitError) {
      return json({ error: err.message, code: "KV_RATE_LIMITED" }, 429);
    }
    const message = err instanceof Error ? err.message : "Internal server error";
    // Never leak secrets in error strings
    return json({ error: message }, 500);
  }
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Dynamically rewrites Open Graph / Twitter meta URLs (og:url, og:image, twitter:image) — whether
 * relative or absolute — using the actual incoming request origin so both the primary domain
 * (*.is-a.dev) and backup domain (*.pages.dev) always serve matching origin preview metadata.
 */
export async function injectDynamicOriginMeta(response: Response, requestUrl: string): Promise<Response> {
  const ct = (response.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("text/html")) {
    return response;
  }

  let origin: string;
  let pageUrl: string;
  try {
    const parsed = new URL(requestUrl);
    origin = parsed.origin;
    pageUrl = `${parsed.origin}${parsed.pathname}`;
  } catch {
    return response;
  }

  const safeOrigin = escapeHtmlAttr(origin);
  const safePageUrl = escapeHtmlAttr(pageUrl);
  const html = await response.text();
  const rewritten = html
    .replace(
      /<meta\s+property="og:url"\s+content="(?:https?:\/\/[^"']*|\.?\/[^"]*)"\s*\/?>/i,
      `<meta property="og:url" content="${safePageUrl}" />`
    )
    .replace(
      /<meta\s+property="og:image"\s+content="(?:https?:\/\/[^/"']*)?(\/[^"]*)"\s*\/?>/i,
      `<meta property="og:image" content="${safeOrigin}$1" />`
    )
    .replace(
      /<meta\s+name="twitter:image"\s+content="(?:https?:\/\/[^/"']*)?(\/[^"]*)"\s*\/?>/i,
      `<meta name="twitter:image" content="${safeOrigin}$1" />`
    );

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  const baseRes = new Response(rewritten, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
  return applySecurityHeaders(baseRes, { isHtml: true });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, ctx);
    }
    if (url.pathname.startsWith("/mirror/")) {
      return handleMirrorRequest(request, env);
    }
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      return injectDynamicOriginMeta(assetRes, request.url);
    }
    return applySecurityHeaders(new Response("Not Found", { status: 404 }));
  }
};
