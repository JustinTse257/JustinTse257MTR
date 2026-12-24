import type { PublicUser } from "../shared/types";

export const CACHED_USER_STORAGE_KEY = "justintse257mtr_portal_cached_user";
export const PENDING_LOGOUT_STORAGE_KEY = "pending_logout";

export interface CachedDisplayUser {
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  role: PublicUser["role"];
  status: PublicUser["status"];
}

function deriveInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function hasPendingLogout(): boolean {
  try {
    return localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPendingLogout(pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, "1");
    } else {
      localStorage.removeItem(PENDING_LOGOUT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function saveCachedDisplayUser(user: PublicUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(CACHED_USER_STORAGE_KEY);
      return;
    }
    const payload: CachedDisplayUser = {
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      avatarUrl: user.avatarDataUrl,
      role: user.role,
      status: user.status
    };
    localStorage.setItem(CACHED_USER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function clearCachedDisplayUser(): void {
  try {
    localStorage.removeItem(CACHED_USER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadCachedDisplayUser(): PublicUser | null {
  if (hasPendingLogout()) return null;
  try {
    const raw = localStorage.getItem(CACHED_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedDisplayUser>;
    if (
      typeof parsed.displayName !== "string" ||
      typeof parsed.avatarColor !== "string" ||
      (parsed.role !== "owner" && parsed.role !== "admin" && parsed.role !== "member") ||
      (parsed.status !== "approved" && parsed.status !== "pending" && parsed.status !== "disabled")
    ) {
      return null;
    }
    return {
      id: "offline-cached",
      displayName: parsed.displayName,
      role: parsed.role,
      status: parsed.status,
      avatarColor: parsed.avatarColor,
      avatarDataUrl: typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : undefined,
      initials: deriveInitials(parsed.displayName),
      devMode: false,
      createdAt: ""
    };
  } catch {
    return null;
  }
}
