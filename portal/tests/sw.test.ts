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
