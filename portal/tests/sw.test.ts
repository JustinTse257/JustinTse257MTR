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
  clearPendingDevMode,
  getPendingDevMode,
  hasPendingLogout,
  loadCachedDisplayUser,
  saveCachedDisplayUser,
  setPendingDevMode,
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
    expect(cached?.devMode).toBe(true);
    expect(hasPendingLogout()).toBe(false);

    // Offline devMode toggle queues pending_dev_mode ("0" / "1") and reflects in cached user
    expect(getPendingDevMode()).toBeNull();
    setPendingDevMode(false);
    expect(store.get("pending_dev_mode")).toBe("0");
    expect(getPendingDevMode()).toBe(false);
    expect(loadCachedDisplayUser()?.devMode).toBe(false);

    setPendingDevMode(true);
    expect(store.get("pending_dev_mode")).toBe("1");
    expect(getPendingDevMode()).toBe(true);
    expect(loadCachedDisplayUser()?.devMode).toBe(true);

    clearPendingDevMode();
    expect(getPendingDevMode()).toBeNull();

    // Clearing cached display user on logout also clears pending_dev_mode
    setPendingDevMode(false);
    expect(getPendingDevMode()).toBe(false);
    setPendingLogout(true);
    expect(hasPendingLogout()).toBe(true);
    expect(loadCachedDisplayUser()).toBeNull();

    clearCachedDisplayUser();
    expect(getPendingDevMode()).toBeNull();
    setPendingLogout(false);
    expect(hasPendingLogout()).toBe(false);
    expect(loadCachedDisplayUser()).toBeNull();
  });
});
