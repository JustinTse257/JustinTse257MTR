import type { PublicUser } from "../shared/types";

export const CACHED_USER_STORAGE_KEY = "justintse257mtr_portal_cached_user";
export const PENDING_LOGOUT_STORAGE_KEY = "pending_logout";
export const PENDING_DEV_MODE_STORAGE_KEY = "pending_dev_mode";

export interface CachedDisplayUser {
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  role: PublicUser["role"];
  status: PublicUser["status"];
  devMode?: boolean;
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

export function getPendingDevMode(): boolean | null {
  try {
    const val = localStorage.getItem(PENDING_DEV_MODE_STORAGE_KEY);
    if (val === "1") return true;
    if (val === "0") return false;
    return null;
  } catch {
    return null;
  }
}

export function setPendingDevMode(next: boolean | null): void {
  try {
    if (next === null) {
      localStorage.removeItem(PENDING_DEV_MODE_STORAGE_KEY);
    } else {
      localStorage.setItem(PENDING_DEV_MODE_STORAGE_KEY, next ? "1" : "0");
    }
  } catch {
    // ignore storage errors
  }
}

export function clearPendingDevMode(): void {
  setPendingDevMode(null);
}

export function saveCachedDisplayUser(user: PublicUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(CACHED_USER_STORAGE_KEY);
      localStorage.removeItem(PENDING_DEV_MODE_STORAGE_KEY);
      return;
    }
    const payload: CachedDisplayUser = {
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      avatarUrl: user.avatarDataUrl,
      role: user.role,
      status: user.status,
      devMode: Boolean(user.devMode)
    };
    localStorage.setItem(CACHED_USER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function clearCachedDisplayUser(): void {
  try {
    localStorage.removeItem(CACHED_USER_STORAGE_KEY);
    localStorage.removeItem(PENDING_DEV_MODE_STORAGE_KEY);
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
    const pendingDev = getPendingDevMode();
    const resolvedDevMode =
      parsed.role === "owner" ? (pendingDev !== null ? pendingDev : Boolean(parsed.devMode)) : false;

    return {
      id: "offline-cached",
      displayName: parsed.displayName,
      role: parsed.role,
      status: parsed.status,
      avatarColor: parsed.avatarColor,
      avatarDataUrl: typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : undefined,
      initials: deriveInitials(parsed.displayName),
      devMode: resolvedDevMode,
      createdAt: ""
    };
  } catch {
    return null;
  }
}

const PENDING_QUEUE_STORAGE_KEY = "jtmtr_admin_pending_queue_v1";
const MC_ID_BANNER_DISMISSED_KEY = "jtmtr_mcid_banner_dismissed";

export function readLocalPendingQueue(): import("../shared/types").BatchOperation[] {
  try {
    const raw = localStorage.getItem(PENDING_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import("../shared/types").BatchOperation[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalPendingQueue(ops: import("../shared/types").BatchOperation[]): void {
  try {
    if (ops.length === 0) {
      localStorage.removeItem(PENDING_QUEUE_STORAGE_KEY);
    } else {
      localStorage.setItem(PENDING_QUEUE_STORAGE_KEY, JSON.stringify(ops));
    }
  } catch {
    // ignore storage errors
  }
}

export function isMcIdBannerDismissed(): boolean {
  try {
    return sessionStorage.getItem(MC_ID_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissMcIdBanner(): void {
  try {
    sessionStorage.setItem(MC_ID_BANNER_DISMISSED_KEY, "1");
  } catch {
    // ignore storage errors
  }
}
