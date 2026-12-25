import { handleApiRequest, injectDynamicOriginMeta } from "../src/worker/index";
import type { Env } from "../src/worker/types";

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|css|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|otf|json|webmanifest|txt|xml|map)$/i;

/**
 * Cloudflare Pages Functions catch-all entry point.
 * Routes /api/* to the shared Worker API router and injects the live request origin
 * into HTML Open Graph / Twitter meta tags for custom domains (e.g. *.is-a.dev).
 */
export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);

  if (url.pathname.startsWith("/api/")) {
    return handleApiRequest(request, env, context);
  }

  if (url.pathname.startsWith("/assets/") || STATIC_ASSET_EXT_RE.test(url.pathname)) {
    return context.next();
  }

  let res = await context.next();
  if (res.status === 404 && request.method.toUpperCase() === "GET" && env.ASSETS) {
    const indexUrl = new URL("/index.html", url.origin);
    res = await env.ASSETS.fetch(new Request(indexUrl.toString(), request));
  }
  return injectDynamicOriginMeta(res, request.url);
};
