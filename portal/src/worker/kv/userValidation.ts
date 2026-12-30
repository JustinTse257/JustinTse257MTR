import type { AdminUserRecord, PublicUser } from "../../shared/types";
import { getInitials } from "../crypto";
import type { AdminProfileRecord, StoredUserRecord } from "../types";

export const MAX_AVATAR_DATA_URL_BYTES = 32 * 1024; // 32 KB strict limit

export function normalizeDisplayName(name: string): string {
  return name.trim().toLowerCase();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toPublicUser(rec: StoredUserRecord): PublicUser {
  return {
    id: rec.id,
    displayName: rec.displayName,
    role: rec.role === "admin" ? "admin" : "member",
    status: rec.status,
    createdAt: rec.createdAt,
    avatarColor: rec.avatarColor,
    initials: getInitials(rec.displayName),
    avatarDataUrl: rec.avatarDataUrl,
    ...(rec.mustChangePassword ? { mustChangePassword: true } : {}),
    ...(rec.minecraftId ? { minecraftId: rec.minecraftId } : {}),
    ...(rec.email ? { email: rec.email } : {})
  };
}

export function toAdminUser(rec: StoredUserRecord): AdminUserRecord {
  return {
    ...toPublicUser(rec),
    ...(rec.adminNote ? { adminNote: rec.adminNote } : {})
  };
}

export function toPublicAdmin(rec: AdminProfileRecord, iatIso?: string): PublicUser {
  return {
    id: "admin",
    displayName: rec.displayName,
    role: "owner",
    status: "approved",
    createdAt: iatIso || rec.updatedAt,
    avatarColor: rec.avatarColor,
    initials: getInitials(rec.displayName),
    avatarDataUrl: rec.avatarDataUrl,
    devMode: Boolean(rec.devMode)
  };
}

export function validateDisplayName(
  raw: string,
  allowAdminReserved = false
): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim();
  const len = Array.from(value).length;
  if (len < 2 || len > 20) {
    return { ok: false, error: "顯示名稱須為 2–20 個字元 / Display name must be 2–20 characters." };
  }
  if (/[\r\n\t<>]/.test(value)) {
    return { ok: false, error: "顯示名稱不可包含特殊控制字元 / Display name contains invalid characters." };
  }
  const lower = normalizeDisplayName(value);
  if (!allowAdminReserved && ["admin", "administrator", "管理員", "system", "系統"].includes(lower)) {
    return { ok: false, error: "此名稱為系統保留字 / This display name is reserved." };
  }
  return { ok: true, value };
}

export function validateMinecraftId(
  raw: string | null | undefined
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "無效的 Minecraft ID 格式 / Invalid Minecraft ID format." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
    return {
      ok: false,
      error: "Minecraft ID 須為 3–16 位英文字母、數字或底線 / Minecraft ID must be 3–16 letters, numbers, or underscores."
    };
  }
  return { ok: true, value: trimmed };
}

export function validateEmail(
  raw: string | null | undefined
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "無效的 Email 格式 / Invalid email format." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed.length > 120 || /[\r\n\t\s<>]/.test(trimmed) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return { ok: false, error: "請輸入有效的 Email 地址 / Please enter a valid email address." };
  }
  return { ok: true, value: trimmed };
}

export function validateAdminNote(
  raw: string | null | undefined
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "無效的備註格式 / Invalid note format." };
  }
  const cleaned = raw.replace(/[\r\n\t]+/g, " ").trim();
  if (!cleaned) return { ok: true, value: undefined };
  if (Array.from(cleaned).length > 200) {
    return { ok: false, error: "備註不可超過 200 字元 / Admin note must be 200 characters or fewer." };
  }
  return { ok: true, value: cleaned };
}

export function validateAvatarColor(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) {
    return { ok: false, error: "無效的頭像顏色格式 / Invalid avatar color hex." };
  }
  return { ok: true, value: v.toUpperCase() };
}

export function validateAvatarDataUrl(
  raw: string | null | undefined
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === null || raw === "") {
    return { ok: true, value: undefined };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "無效的頭像資料格式 / Invalid avatar data format." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };

  const bytes = new TextEncoder().encode(trimmed).byteLength;
  if (bytes > MAX_AVATAR_DATA_URL_BYTES) {
    return {
      ok: false,
      error: "頭像檔案過大，壓縮後必須小於 32KB / Avatar data exceeds the 32KB limit."
    };
  }
  if (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return {
      ok: false,
      error: "僅支援 WebP / JPEG / PNG 頭像圖片 / Only WebP, JPEG, or PNG data URLs are allowed."
    };
  }
  return { ok: true, value: trimmed };
}
