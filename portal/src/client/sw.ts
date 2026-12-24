export const OFFLINE_CACHE_PREFIX = "ftr-portal-offline-";

const ALLOWED_PUBLIC_API_PATHS = new Set(["/api/pack", "/api/changelog"]);

export function isExcludedOfflineApiPath(pathname: string): boolean {
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/") ||
    pathname === "/api/suggestions" ||
    pathname.startsWith("/api/suggestions/")
  );
}

export function shouldCacheOfflineRequest(method: string, requestUrl: string, origin: string): boolean {
  if (method !== "GET") return false;
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  const { pathname } = url;
  if (pathname === "/sw.js") return false;
  if (pathname.startsWith("/api/")) {
    if (isExcludedOfflineApiPath(pathname)) return false;
    return ALLOWED_PUBLIC_API_PATHS.has(pathname);
  }
  return true;
}

export function registerServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ignore registration failures (e.g. unsupported/private context)
    });
  });
}

export async function clearOfflineCaches(): Promise<number> {
  if (typeof window === "undefined" || !("caches" in window)) return 0;
  const keys = await window.caches.keys();
  const targetKeys = keys.filter((k) => k.startsWith(OFFLINE_CACHE_PREFIX));
  await Promise.all(targetKeys.map((k) => window.caches.delete(k)));
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "CLEAR_OFFLINE_CACHE" });
  }
  return targetKeys.length;
}
