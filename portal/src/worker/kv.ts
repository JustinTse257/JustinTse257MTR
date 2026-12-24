import type { PublicUser, UserStatus } from "../shared/types";
import { getInitials, hashPassword, pickAvatarColor } from "./crypto";
import type { StoredUserRecord } from "./types";

const USERS_INDEX_KEY = "users:index";
const USER_KEY_PREFIX = "user:id:";
const NAME_KEY_PREFIX = "user:name:";
const RATELIMIT_PREFIX = "ratelimit:";

export function normalizeDisplayName(name: string): string {
  return name.trim().toLowerCase();
}

export function toPublicUser(rec: StoredUserRecord): PublicUser {
  return {
    id: rec.id,
    displayName: rec.displayName,
    role: rec.role,
    status: rec.status,
    createdAt: rec.createdAt,
    avatarColor: rec.avatarColor,
    initials: getInitials(rec.displayName)
  };
}

export function validateDisplayName(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim();
  const len = Array.from(value).length;
  if (len < 2 || len > 20) {
    return { ok: false, error: "顯示名稱須為 2–20 個字元 / Display name must be 2–20 characters." };
  }
  if (/[\r\n\t<>]/.test(value)) {
    return { ok: false, error: "顯示名稱不可包含特殊控制字元 / Display name contains invalid characters." };
  }
  const lower = normalizeDisplayName(value);
  if (["admin", "administrator", "管理員", "system", "系統"].includes(lower)) {
    return { ok: false, error: "此名稱為系統保留字 / This display name is reserved." };
  }
  return { ok: true, value };
}

export async function getUserIds(kv: KVNamespace): Promise<string[]> {
  const raw = await kv.get(USERS_INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function getUserById(kv: KVNamespace, id: string): Promise<StoredUserRecord | null> {
  const raw = await kv.get(`${USER_KEY_PREFIX}${id}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredUserRecord;
  } catch {
    return null;
  }
}

export async function getUserByDisplayName(kv: KVNamespace, displayName: string): Promise<StoredUserRecord | null> {
  const norm = normalizeDisplayName(displayName);
  const id = await kv.get(`${NAME_KEY_PREFIX}${norm}`);
  if (!id) return null;
  return getUserById(kv, id);
}

export async function listAllUsers(kv: KVNamespace): Promise<StoredUserRecord[]> {
  const ids = await getUserIds(kv);
  const records = await Promise.all(ids.map((id) => getUserById(kv, id)));
  return records
    .filter((r): r is StoredUserRecord => r !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createMemberUser(
  kv: KVNamespace,
  displayName: string,
  password: string
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  const check = validateDisplayName(displayName);
  if (!check.ok) {
    return { ok: false, status: 400, error: check.error };
  }
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    return { ok: false, status: 400, error: "密碼長度須至少 6 個字元 / Password must be at least 6 characters." };
  }

  const norm = normalizeDisplayName(check.value);
  const existingId = await kv.get(`${NAME_KEY_PREFIX}${norm}`);
  if (existingId) {
    return { ok: false, status: 409, error: "此顯示名稱已被註冊，請換另一個名稱 / Display name is already taken." };
  }

  const id = crypto.randomUUID();
  const { hash, salt, iterations } = await hashPassword(password);
  const now = new Date().toISOString();
  const record: StoredUserRecord = {
    id,
    displayName: check.value,
    normalizedName: norm,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    role: "member",
    status: "pending",
    createdAt: now,
    updatedAt: now,
    avatarColor: pickAvatarColor(norm)
  };

  const ids = await getUserIds(kv);
  if (!ids.includes(id)) {
    ids.push(id);
  }
  await Promise.all([
    kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(record)),
    kv.put(`${NAME_KEY_PREFIX}${norm}`, id),
    kv.put(USERS_INDEX_KEY, JSON.stringify(ids))
  ]);
  return { ok: true, user: record };
}

export async function updateMemberStatus(
  kv: KVNamespace,
  id: string,
  status: UserStatus
): Promise<StoredUserRecord | null> {
  const existing = await getUserById(kv, id);
  if (!existing) return null;
  const updated: StoredUserRecord = {
    ...existing,
    status,
    updatedAt: new Date().toISOString()
  };
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return updated;
}

export async function resetMemberPassword(
  kv: KVNamespace,
  id: string,
  newPassword: string
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
    return { ok: false, status: 400, error: "新密碼須至少 6 個字元 / New password must be at least 6 characters." };
  }
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }
  const { hash, salt, iterations } = await hashPassword(newPassword);
  const updated: StoredUserRecord = {
    ...existing,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    updatedAt: new Date().toISOString()
  };
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return { ok: true, user: updated };
}

export async function deleteMemberUser(kv: KVNamespace, id: string): Promise<boolean> {
  const existing = await getUserById(kv, id);
  if (!existing) return false;
  const ids = (await getUserIds(kv)).filter((x) => x !== id);
  await Promise.all([
    kv.delete(`${USER_KEY_PREFIX}${id}`),
    kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`),
    kv.put(USERS_INDEX_KEY, JSON.stringify(ids))
  ]);
  return true;
}

export const MIN_KV_TTL_SECONDS = 60;

export function clampKvTtl(ttlSeconds: number): number {
  if (!Number.isFinite(ttlSeconds)) return MIN_KV_TTL_SECONDS;
  return Math.max(MIN_KV_TTL_SECONDS, Math.ceil(ttlSeconds));
}

export async function putKvWithTtl(
  kv: KVNamespace,
  key: string,
  value: string,
  ttlSeconds: number
): Promise<void> {
  await kv.put(key, value, { expirationTtl: clampKvTtl(ttlSeconds) });
}

export async function checkRateLimit(
  kv: KVNamespace,
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
  minIntervalSeconds = 0
): Promise<{ allowed: true } | { allowed: false; retryAfter: number }> {
  const key = `${RATELIMIT_PREFIX}${bucket}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const raw = await kv.get(key);
  let timestamps: number[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter((t): t is number => typeof t === "number" && nowSec - t < windowSeconds);
      }
    } catch {
      timestamps = [];
    }
  }

  if (minIntervalSeconds > 0 && timestamps.length > 0) {
    const last = timestamps[timestamps.length - 1];
    if (nowSec - last < minIntervalSeconds) {
      return { allowed: false, retryAfter: minIntervalSeconds - (nowSec - last) };
    }
  }

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    return { allowed: false, retryAfter: Math.max(1, windowSeconds - (nowSec - oldest)) };
  }

  timestamps.push(nowSec);
  await putKvWithTtl(kv, key, JSON.stringify(timestamps), windowSeconds);
  return { allowed: true };
}
