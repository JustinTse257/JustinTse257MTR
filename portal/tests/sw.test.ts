import { describe, expect, it } from "vitest";
import { shouldCacheOfflineRequest } from "../src/client/sw";

describe("Service Worker Read-Only Offline Policy", () => {
  const ORIGIN = "https://mtr.example.com";

  it("caches same-origin pages, static assets, and public read-only lists (/api/pack, /api/changelog)", () => {
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/assets/index-abc.js`, ORIGIN)).toBe(true);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/pack`, ORIGIN)).toBe(true);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/pack?refresh=1`, ORIGIN)).toBe(true);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/changelog?page=1&per_page=20`, ORIGIN)).toBe(true);
  });

  it("strictly excludes /api/auth/*, /api/admin/*, /api/suggestions, and all non-GET requests", () => {
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/auth/me`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/admin/users`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/admin/audit-logs`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/suggestions`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/suggestions?refresh=1`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/api/modrinth/search?q=mtr`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("POST", `${ORIGIN}/api/pack`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("PATCH", `${ORIGIN}/api/auth/profile`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("DELETE", `${ORIGIN}/api/admin/users/1`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", `${ORIGIN}/sw.js`, ORIGIN)).toBe(false);
    expect(shouldCacheOfflineRequest("GET", "https://other.example.com/api/pack", ORIGIN)).toBe(false);
  });
});

import {
  clearCachedDisplayUser,
  hasPendingLogout,
  loadCachedDisplayUser,
  saveCachedDisplayUser,
  setPendingLogout
} from "../src/client/offlineAuth";

describe("Offline Display User Cache & Pending Logout Queue", () => {
  it("stores display-only user fields and suppresses cache when pending_logout is set", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      }
    };
    Object.defineProperty(globalThis, "localStorage", { value: mockStorage, configurable: true });

    saveCachedDisplayUser({
      id: "u1",
      displayName: "Justin",
      role: "owner",
      status: "approved",
      avatarColor: "#BD013C",
      avatarDataUrl: "data:image/png;base64,abc",
      initials: "JU",
      devMode: true,
      createdAt: "2026-01-01T00:00:00Z"
    });

    const cached = loadCachedDisplayUser();
    expect(cached?.displayName).toBe("Justin");
    expect(cached?.avatarColor).toBe("#BD013C");
    expect(cached?.avatarDataUrl).toBe("data:image/png;base64,abc");
    expect(cached?.role).toBe("owner");
    expect(cached?.status).toBe("approved");
    expect(hasPendingLogout()).toBe(false);

    // Offline logout sets pending_logout and hides cached user
    setPendingLogout(true);
    expect(hasPendingLogout()).toBe(true);
    expect(loadCachedDisplayUser()).toBeNull();

    // Clearing pending_logout & cache leaves clean state
    clearCachedDisplayUser();
    setPendingLogout(false);
    expect(hasPendingLogout()).toBe(false);
    expect(loadCachedDisplayUser()).toBeNull();
  });
});
