export const OFFLINE_CACHE_PREFIX = "ftr-portal-offline-";
export const OFFLINE_CACHE_VERSION = "v3";
export const OFFLINE_CACHE_NAME = `${OFFLINE_CACHE_PREFIX}${OFFLINE_CACHE_VERSION}`;
export const PORTAL_RELOAD_VERSION_KEY = "ftr_portal_reloaded_version";

const ALLOWED_PUBLIC_API_PATHS = new Set(["/api/pack", "/api/changelog"]);

export function isImmutableStaticAssetPath(pathname: string): boolean {
  return typeof pathname === "string" && pathname.startsWith("/assets/");
}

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

export interface VersionUpdateDecisionInput {
  currentPortalVersion: string;
  currentCommitSha?: string;
  remotePortalVersion?: string;
  remoteCommitSha?: string;
  lastReloadedKey?: string | null;
  hasUnsavedAdminChanges: boolean;
}

export interface VersionUpdateDecision {
  action: "none" | "auto-reload" | "prompt";
  targetKey: string | null;
}

/**
 * Determines whether the SPA should auto-reload or show a gentle banner
 * when `/api/bootstrap` reports a newer deployed version or commit SHA.
 * Strictly guards against infinite reload loops via `lastReloadedKey`.
 */
export function resolveVersionUpdateAction(input: VersionUpdateDecisionInput): VersionUpdateDecision {
  const curVer = (input.currentPortalVersion || "").trim();
  const remVer = (input.remotePortalVersion || "").trim();
  const curSha = (input.currentCommitSha || "").trim().slice(0, 7).toLowerCase();
  const remSha = (input.remoteCommitSha || "").trim().slice(0, 7).toLowerCase();

  const verChanged = Boolean(remVer && curVer && remVer !== curVer);
  const shaChanged = Boolean(remSha && curSha && remSha !== curSha);
  if (!verChanged && !shaChanged) {
    return { action: "none", targetKey: null };
  }

  const targetKey = `${remVer || curVer}@${remSha || curSha || "unknown"}`;
  if (input.lastReloadedKey && input.lastReloadedKey === targetKey) {
    return { action: "none", targetKey };
  }

  if (input.hasUnsavedAdminChanges) {
    return { action: "prompt", targetKey };
  }

  return { action: "auto-reload", targetKey };
}

export function registerServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ignore registration failures (e.g. unsupported/private context)
    });
  });
}

export function getLastReloadedVersionKey(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(PORTAL_RELOAD_VERSION_KEY);
  } catch {
    return null;
  }
}

export function setLastReloadedVersionKey(key: string): void {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(PORTAL_RELOAD_VERSION_KEY, key);
  } catch {
    // ignore storage failure
  }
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
