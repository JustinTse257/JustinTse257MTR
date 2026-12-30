// Lightweight Read-Only Offline Service Worker (Network-First)
// Caches pages, static assets, and public read-only lists (/api/pack, /api/changelog).
// Strictly excludes /api/auth/*, /api/admin/*, /api/suggestions, and all non-GET requests.

const CACHE_PREFIX = "ftr-portal-offline-";
const CACHE_NAME = `${CACHE_PREFIX}v2`;

const ALLOWED_PUBLIC_API_PATHS = new Set(["/api/pack", "/api/changelog"]);

function isExcludedApiPath(pathname) {
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/") ||
    pathname === "/api/suggestions" ||
    pathname.startsWith("/api/suggestions/")
  );
}

function shouldHandleRequest(request, origin) {
  if (!request || request.method !== "GET") return false;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }

  if (url.origin !== origin) return false;

  const { pathname } = url;

  // Never cache the service worker script itself
  if (pathname === "/sw.js") return false;

  if (pathname.startsWith("/api/")) {
    if (isExcludedApiPath(pathname)) return false;
    return ALLOWED_PUBLIC_API_PATHS.has(pathname);
  }

  // Same-origin pages and static assets
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!shouldHandleRequest(request, self.location.origin)) {
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const networkResponse =
          request.mode === "navigate"
            ? await fetch(request, { cache: "no-cache" })
            : await fetch(request);
        if (networkResponse && networkResponse.ok && networkResponse.type === "basic") {
          cache.put(request, networkResponse.clone()).catch(() => {});
        }
        return networkResponse;
      } catch {
        const cached = await cache.match(request);
        if (cached) return cached;

        if (request.mode === "navigate") {
          const fallback = (await cache.match("/")) || (await cache.match("/index.html"));
          if (fallback) return fallback;
        }

        return new Response(
          JSON.stringify({ error: "Offline and no cached data available" }),
          {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "application/json; charset=utf-8" }
          }
        );
      }
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_OFFLINE_CACHE") {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX))
            .map((key) => caches.delete(key))
        )
      )
    );
  }
});
