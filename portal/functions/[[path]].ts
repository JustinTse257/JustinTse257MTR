import { handleApiRequest, injectDynamicOriginMeta } from "../src/worker/index";
import { handleMirrorRequest } from "../src/worker/mirror";
import type { Env } from "../src/worker/types";

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|css|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|otf|json|webmanifest|txt|xml|map)$/i;

/**
 * Cloudflare Pages Functions catch-all entry point.
 * Routes /api/* to the shared Worker API router, /mirror/* to the locked GitHub mirror proxy,
 * and injects live origin meta tags + security headers into HTML responses.
 */
export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);

  if (url.pathname.startsWith("/api/")) {
    return handleApiRequest(request, env, context);
  }

  if (url.pathname.startsWith("/mirror/")) {
    return handleMirrorRequest(request, env);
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
