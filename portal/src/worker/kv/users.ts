import type { UserStatus } from "../../shared/types";
import { generateRandomHex, hashPassword, pickAvatarColor, verifyPassword } from "../crypto";
import type { AdminProfileRecord, StoredUserRecord } from "../types";
import { MIN_KV_TTL_SECONDS, kvPutWithRetry, putKvWithTtl } from "./shared";
import {
  normalizeDisplayName,
  normalizeEmail,
  validateAdminNote,
  validateAvatarColor,
  validateAvatarDataUrl,
  validateDisplayName,
  validateEmail,
  validateMinecraftId
} from "./userValidation";

const USERS_INDEX_KEY = "users:index";
const USER_KEY_PREFIX = "user:id:";
const NAME_KEY_PREFIX = "user:name:";
const EMAIL_KEY_PREFIX = "user:email:";
const ADMIN_PROFILE_KEY = "admin:profile";

export async function getAdminProfile(kv: KVNamespace): Promise<AdminProfileRecord> {
  const raw = await kv.get(ADMIN_PROFILE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<AdminProfileRecord>;
      if (parsed && typeof parsed.displayName === "string" && parsed.displayName.trim()) {
        return {
          displayName: parsed.displayName.trim(),
          avatarColor: parsed.avatarColor || "#BD013C",
          avatarDataUrl: parsed.avatarDataUrl || undefined,
          devMode: Boolean(parsed.devMode),
          updatedAt: parsed.updatedAt || new Date().toISOString()
        };
      }
    } catch {
      // fall through to defaults
    }
  }
  return {
    displayName: "Admin",
    avatarColor: "#BD013C",
    devMode: false,
    updatedAt: new Date().toISOString()
  };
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

export async function getUserByEmail(kv: KVNamespace, email: string): Promise<StoredUserRecord | null> {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  const id = await kv.get(`${EMAIL_KEY_PREFIX}${norm}`);
  if (!id) return null;
  return getUserById(kv, id);
}

export async function getUserByLoginIdentifier(kv: KVNamespace, identifier: string): Promise<StoredUserRecord | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) {
    const byEmail = await getUserByEmail(kv, trimmed);
    if (byEmail) return byEmail;
  }
  return getUserByDisplayName(kv, trimmed);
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
  password: string,
  options?: {
    role?: "member" | "admin";
    status?: UserStatus;
    mustChangePassword?: boolean;
    avatarColor?: string;
    minecraftId?: string;
    email?: string;
    adminNote?: string;
  }
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  const check = validateDisplayName(displayName, false);
  if (!check.ok) {
    return { ok: false, status: 400, error: check.error };
  }
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    return { ok: false, status: 400, error: "密碼長度須至少 6 個字元 / Password must be at least 6 characters." };
  }

  let avatarColor = "";
  if (options?.avatarColor !== undefined) {
    const colorCheck = validateAvatarColor(options.avatarColor);
    if (!colorCheck.ok) return { ok: false, status: 400, error: colorCheck.error };
    avatarColor = colorCheck.value;
  }

  const mcCheck = validateMinecraftId(options?.minecraftId);
  if (!mcCheck.ok) return { ok: false, status: 400, error: mcCheck.error };

  const emailCheck = validateEmail(options?.email);
  if (!emailCheck.ok) return { ok: false, status: 400, error: emailCheck.error };

  const noteCheck = validateAdminNote(options?.adminNote);
  if (!noteCheck.ok) return { ok: false, status: 400, error: noteCheck.error };

  const norm = normalizeDisplayName(check.value);
  const normEmail = emailCheck.value ? normalizeEmail(emailCheck.value) : undefined;
  const [existingId, adminProfile, existingEmailId] = await Promise.all([
    kv.get(`${NAME_KEY_PREFIX}${norm}`),
    getAdminProfile(kv),
    normEmail ? kv.get(`${EMAIL_KEY_PREFIX}${normEmail}`) : Promise.resolve(null)
  ]);
  if (existingId || normalizeDisplayName(adminProfile.displayName) === norm) {
    return { ok: false, status: 409, error: "此顯示名稱已被註冊，請換另一個名稱 / Display name is already taken." };
  }
  if (existingEmailId) {
    return { ok: false, status: 409, error: "此 Email 已被其他帳號綁定 / This email is already registered." };
  }

  const status: UserStatus = options?.status || "pending";
  const role: "member" | "admin" =
    options?.role === "admin" && status === "approved" ? "admin" : "member";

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
    role,
    status,
    createdAt: now,
    updatedAt: now,
    avatarColor: avatarColor || pickAvatarColor(norm),
    ...(options?.mustChangePassword ? { mustChangePassword: true } : {}),
    ...(mcCheck.value ? { minecraftId: mcCheck.value } : {}),
    ...(emailCheck.value ? { email: emailCheck.value, normalizedEmail: normEmail } : {}),
    ...(noteCheck.value ? { adminNote: noteCheck.value } : {})
  };

  const ids = await getUserIds(kv);
  if (!ids.includes(id)) {
    ids.push(id);
  }
  const ops: Promise<unknown>[] = [
    kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(record)),
    kvPutWithRetry(kv, `${NAME_KEY_PREFIX}${norm}`, id),
    kvPutWithRetry(kv, USERS_INDEX_KEY, JSON.stringify(ids))
  ];
  if (normEmail) {
    ops.push(kvPutWithRetry(kv, `${EMAIL_KEY_PREFIX}${normEmail}`, id));
  }
  await Promise.all(ops);
  return { ok: true, user: record };
}

export async function updateMemberProfile(
  kv: KVNamespace,
  id: string,
  patch: {
    displayName?: string;
    avatarColor?: string;
    avatarDataUrl?: string | null;
    minecraftId?: string | null;
    email?: string | null;
  }
): Promise<
  | {
      ok: true;
      user: StoredUserRecord;
      minecraftIdChanged: { previous?: string; current: string } | null;
    }
  | { ok: false; status: number; error: string }
> {
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }

  let nextName = existing.displayName;
  let nextNorm = existing.normalizedName;
  if (patch.displayName !== undefined) {
    const nameCheck = validateDisplayName(patch.displayName, false);
    if (!nameCheck.ok) return { ok: false, status: 400, error: nameCheck.error };
    nextName = nameCheck.value;
    nextNorm = normalizeDisplayName(nextName);
    if (nextNorm !== existing.normalizedName) {
      const takenById = await kv.get(`${NAME_KEY_PREFIX}${nextNorm}`);
      const adminProfile = await getAdminProfile(kv);
      if ((takenById && takenById !== id) || normalizeDisplayName(adminProfile.displayName) === nextNorm) {
        return { ok: false, status: 409, error: "此顯示名稱已被使用，請換另一個名稱 / Display name is already taken." };
      }
    }
  }

  let nextColor = existing.avatarColor;
  if (patch.avatarColor !== undefined) {
    const colorCheck = validateAvatarColor(patch.avatarColor);
    if (!colorCheck.ok) return { ok: false, status: 400, error: colorCheck.error };
    nextColor = colorCheck.value;
  }

  let nextAvatar = existing.avatarDataUrl;
  if (patch.avatarDataUrl !== undefined) {
    const avCheck = validateAvatarDataUrl(patch.avatarDataUrl);
    if (!avCheck.ok) return { ok: false, status: 400, error: avCheck.error };
    nextAvatar = avCheck.value;
  }

  let nextMinecraftId = existing.minecraftId;
  if (patch.minecraftId !== undefined) {
    const mcCheck = validateMinecraftId(patch.minecraftId);
    if (!mcCheck.ok) return { ok: false, status: 400, error: mcCheck.error };
    nextMinecraftId = mcCheck.value;
  }

  let nextEmail = existing.email;
  let nextNormEmail = existing.normalizedEmail;
  if (patch.email !== undefined) {
    const emailCheck = validateEmail(patch.email);
    if (!emailCheck.ok) return { ok: false, status: 400, error: emailCheck.error };
    nextEmail = emailCheck.value;
    nextNormEmail = nextEmail ? normalizeEmail(nextEmail) : undefined;
    if (nextNormEmail && nextNormEmail !== existing.normalizedEmail) {
      const takenById = await kv.get(`${EMAIL_KEY_PREFIX}${nextNormEmail}`);
      if (takenById && takenById !== id) {
        return { ok: false, status: 409, error: "此 Email 已被其他帳號綁定 / This email is already registered." };
      }
    }
  }

  const updated: StoredUserRecord = {
    ...existing,
    displayName: nextName,
    normalizedName: nextNorm,
    avatarColor: nextColor,
    avatarDataUrl: nextAvatar,
    minecraftId: nextMinecraftId,
    email: nextEmail,
    normalizedEmail: nextNormEmail,
    // Strictly preserve adminNote — members cannot edit adminNote after registration
    adminNote: existing.adminNote,
    updatedAt: new Date().toISOString()
  };

  const ops: Promise<unknown>[] = [kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated))];
  if (nextNorm !== existing.normalizedName) {
    ops.push(kvPutWithRetry(kv, `${NAME_KEY_PREFIX}${nextNorm}`, id));
    ops.push(kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`));
  }
  if (nextNormEmail !== existing.normalizedEmail) {
    if (nextNormEmail) ops.push(kvPutWithRetry(kv, `${EMAIL_KEY_PREFIX}${nextNormEmail}`, id));
    if (existing.normalizedEmail) ops.push(kv.delete(`${EMAIL_KEY_PREFIX}${existing.normalizedEmail}`));
  }
  await Promise.all(ops);

  const minecraftIdChanged =
    nextMinecraftId && nextMinecraftId !== existing.minecraftId
      ? { previous: existing.minecraftId, current: nextMinecraftId }
      : null;

  return { ok: true, user: updated, minecraftIdChanged };
}

export async function updateAdminProfile(
  kv: KVNamespace,
  patch: {
    displayName?: string;
    avatarColor?: string;
    avatarDataUrl?: string | null;
    devMode?: boolean;
  }
): Promise<{ ok: true; profile: AdminProfileRecord } | { ok: false; status: number; error: string }> {
  const existing = await getAdminProfile(kv);

  let nextName = existing.displayName;
  if (patch.displayName !== undefined) {
    const nameCheck = validateDisplayName(patch.displayName, true);
    if (!nameCheck.ok) return { ok: false, status: 400, error: nameCheck.error };
    nextName = nameCheck.value;
    const nextNorm = normalizeDisplayName(nextName);
    if (nextNorm !== normalizeDisplayName(existing.displayName)) {
      const takenByMember = await kv.get(`${NAME_KEY_PREFIX}${nextNorm}`);
      if (takenByMember) {
        return { ok: false, status: 409, error: "此顯示名稱已被會員使用 / Display name is already taken by a member." };
      }
    }
  }

  let nextColor = existing.avatarColor;
  if (patch.avatarColor !== undefined) {
    const colorCheck = validateAvatarColor(patch.avatarColor);
    if (!colorCheck.ok) return { ok: false, status: 400, error: colorCheck.error };
    nextColor = colorCheck.value;
  }

  let nextAvatar = existing.avatarDataUrl;
  if (patch.avatarDataUrl !== undefined) {
    const avCheck = validateAvatarDataUrl(patch.avatarDataUrl);
    if (!avCheck.ok) return { ok: false, status: 400, error: avCheck.error };
    nextAvatar = avCheck.value;
  }

  const nextDevMode = patch.devMode !== undefined ? Boolean(patch.devMode) : Boolean(existing.devMode);

  const updated: AdminProfileRecord = {
    displayName: nextName,
    avatarColor: nextColor,
    avatarDataUrl: nextAvatar,
    devMode: nextDevMode,
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, ADMIN_PROFILE_KEY, JSON.stringify(updated));
  return { ok: true, profile: updated };
}

export async function buildUserAvatarLookup(kv: KVNamespace): Promise<{
  byId: Map<string, { displayName: string; avatarColor: string; avatarDataUrl?: string }>;
  byName: Map<string, { displayName: string; avatarColor: string; avatarDataUrl?: string }>;
}> {
  const [users, admin] = await Promise.all([listAllUsers(kv), getAdminProfile(kv)]);
  const byId = new Map<string, { displayName: string; avatarColor: string; avatarDataUrl?: string }>();
  const byName = new Map<string, { displayName: string; avatarColor: string; avatarDataUrl?: string }>();

  const adminEntry = {
    displayName: admin.displayName,
    avatarColor: admin.avatarColor,
    avatarDataUrl: admin.avatarDataUrl
  };
  byId.set("admin", adminEntry);
  byName.set(normalizeDisplayName(admin.displayName), adminEntry);

  for (const u of users) {
    const entry = {
      displayName: u.displayName,
      avatarColor: u.avatarColor,
      avatarDataUrl: u.avatarDataUrl
    };
    byId.set(u.id, entry);
    byName.set(u.normalizedName, entry);
  }
  return { byId, byName };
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
    // Automatically demote if account is disabled
    role: status === "disabled" ? "member" : existing.role === "admin" ? "admin" : "member",
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return updated;
}

export async function updateMemberRole(
  kv: KVNamespace,
  id: string,
  role: "member" | "admin"
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }
  if (role === "admin" && existing.status !== "approved") {
    return {
      ok: false,
      status: 400,
      error: "僅可將已批核會員設為管理員 / Only approved members can be promoted to admin."
    };
  }
  const updated: StoredUserRecord = {
    ...existing,
    role,
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return { ok: true, user: updated };
}

export async function resetMemberPassword(
  kv: KVNamespace,
  id: string,
  newPassword: string,
  options?: { mustChangePassword?: boolean }
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
    return { ok: false, status: 400, error: "新密碼須至少 6 個字元 / New password must be at least 6 characters." };
  }
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }
  const { hash, salt, iterations } = await hashPassword(newPassword);
  const nextMustChange =
    options?.mustChangePassword !== undefined ? Boolean(options.mustChangePassword) : Boolean(existing.mustChangePassword);
  const updated: StoredUserRecord = {
    ...existing,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    mustChangePassword: nextMustChange || undefined,
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return { ok: true, user: updated };
}

export async function changeMemberPassword(
  kv: KVNamespace,
  id: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true; user: StoredUserRecord } | { ok: false; status: number; error: string }> {
  if (typeof currentPassword !== "string" || !currentPassword) {
    return { ok: false, status: 400, error: "請輸入目前密碼 / Current password is required." };
  }
  if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
    return { ok: false, status: 400, error: "新密碼須至少 6 個字元 / New password must be at least 6 characters." };
  }
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }
  const valid = await verifyPassword(
    currentPassword,
    existing.passwordHash,
    existing.passwordSalt,
    existing.passwordIterations
  );
  if (!valid) {
    return { ok: false, status: 401, error: "目前密碼不正確 / Current password is incorrect." };
  }
  const { hash, salt, iterations } = await hashPassword(newPassword);
  const updated: StoredUserRecord = {
    ...existing,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    mustChangePassword: undefined,
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return { ok: true, user: updated };
}

export async function ownerUpdateMemberUser(
  kv: KVNamespace,
  id: string,
  patch: {
    displayName?: string;
    avatarColor?: string;
    avatarDataUrl?: string | null;
    role?: "member" | "admin";
    status?: UserStatus;
    newPassword?: string;
    mustChangePassword?: boolean;
    minecraftId?: string | null;
    email?: string | null;
    adminNote?: string | null;
  }
): Promise<{ ok: true; user: StoredUserRecord; changedFields: string[] } | { ok: false; status: number; error: string }> {
  const existing = await getUserById(kv, id);
  if (!existing) {
    return { ok: false, status: 404, error: "找不到該會員帳號 / Member not found." };
  }

  const changedFields: string[] = [];

  let nextName = existing.displayName;
  let nextNorm = existing.normalizedName;
  if (patch.displayName !== undefined) {
    const nameCheck = validateDisplayName(patch.displayName, false);
    if (!nameCheck.ok) return { ok: false, status: 400, error: nameCheck.error };
    nextName = nameCheck.value;
    nextNorm = normalizeDisplayName(nextName);
    if (nextNorm !== existing.normalizedName) {
      const takenById = await kv.get(`${NAME_KEY_PREFIX}${nextNorm}`);
      const adminProfile = await getAdminProfile(kv);
      if ((takenById && takenById !== id) || normalizeDisplayName(adminProfile.displayName) === nextNorm) {
        return { ok: false, status: 409, error: "此顯示名稱已被使用，請換另一個名稱 / Display name is already taken." };
      }
      changedFields.push("displayName");
    } else if (nextName !== existing.displayName) {
      changedFields.push("displayName");
    }
  }

  let nextColor = existing.avatarColor;
  if (patch.avatarColor !== undefined) {
    const colorCheck = validateAvatarColor(patch.avatarColor);
    if (!colorCheck.ok) return { ok: false, status: 400, error: colorCheck.error };
    if (colorCheck.value !== existing.avatarColor) changedFields.push("avatarColor");
    nextColor = colorCheck.value;
  }

  let nextAvatar = existing.avatarDataUrl;
  if (patch.avatarDataUrl !== undefined) {
    const avCheck = validateAvatarDataUrl(patch.avatarDataUrl);
    if (!avCheck.ok) return { ok: false, status: 400, error: avCheck.error };
    if (avCheck.value !== existing.avatarDataUrl) changedFields.push("avatarDataUrl");
    nextAvatar = avCheck.value;
  }

  let nextMinecraftId = existing.minecraftId;
  if (patch.minecraftId !== undefined) {
    const mcCheck = validateMinecraftId(patch.minecraftId);
    if (!mcCheck.ok) return { ok: false, status: 400, error: mcCheck.error };
    if (mcCheck.value !== existing.minecraftId) changedFields.push("minecraftId");
    nextMinecraftId = mcCheck.value;
  }

  let nextEmail = existing.email;
  let nextNormEmail = existing.normalizedEmail;
  if (patch.email !== undefined) {
    const emailCheck = validateEmail(patch.email);
    if (!emailCheck.ok) return { ok: false, status: 400, error: emailCheck.error };
    const candidateEmail = emailCheck.value;
    const candidateNorm = candidateEmail ? normalizeEmail(candidateEmail) : undefined;
    if (candidateNorm && candidateNorm !== existing.normalizedEmail) {
      const takenById = await kv.get(`${EMAIL_KEY_PREFIX}${candidateNorm}`);
      if (takenById && takenById !== id) {
        return { ok: false, status: 409, error: "此 Email 已被其他帳號綁定 / This email is already registered." };
      }
    }
    if (candidateEmail !== existing.email) changedFields.push("email");
    nextEmail = candidateEmail;
    nextNormEmail = candidateNorm;
  }

  let nextAdminNote = existing.adminNote;
  if (patch.adminNote !== undefined) {
    const noteCheck = validateAdminNote(patch.adminNote);
    if (!noteCheck.ok) return { ok: false, status: 400, error: noteCheck.error };
    if (noteCheck.value !== existing.adminNote) changedFields.push("adminNote");
    nextAdminNote = noteCheck.value;
  }

  let nextStatus: UserStatus = existing.status;
  if (patch.status !== undefined) {
    if (patch.status !== "pending" && patch.status !== "approved" && patch.status !== "disabled") {
      return { ok: false, status: 400, error: "無效狀態 / Invalid status." };
    }
    if (patch.status !== existing.status) changedFields.push("status");
    nextStatus = patch.status;
  }

  let nextRole: "member" | "admin" = existing.role === "admin" ? "admin" : "member";
  if (patch.role !== undefined) {
    if (patch.role !== "member" && patch.role !== "admin") {
      return { ok: false, status: 400, error: "無效角色設定 / Invalid role." };
    }
    nextRole = patch.role;
  }
  if (nextStatus === "disabled") {
    nextRole = "member";
  } else if (nextRole === "admin" && nextStatus !== "approved") {
    return {
      ok: false,
      status: 400,
      error: "僅可將已批核會員設為管理員 / Only approved members can be promoted to admin."
    };
  }
  if (nextRole !== existing.role) changedFields.push("role");

  let nextHash = existing.passwordHash;
  let nextSalt = existing.passwordSalt;
  let nextIter = existing.passwordIterations;
  if (patch.newPassword !== undefined && patch.newPassword !== "") {
    if (typeof patch.newPassword !== "string" || patch.newPassword.length < 6 || patch.newPassword.length > 128) {
      return { ok: false, status: 400, error: "新密碼須至少 6 個字元 / New password must be at least 6 characters." };
    }
    const hashed = await hashPassword(patch.newPassword);
    nextHash = hashed.hash;
    nextSalt = hashed.salt;
    nextIter = hashed.iterations;
    changedFields.push("password");
  }

  let nextMustChange = Boolean(existing.mustChangePassword);
  if (patch.mustChangePassword !== undefined) {
    if (Boolean(patch.mustChangePassword) !== nextMustChange) changedFields.push("mustChangePassword");
    nextMustChange = Boolean(patch.mustChangePassword);
  }

  const updated: StoredUserRecord = {
    ...existing,
    displayName: nextName,
    normalizedName: nextNorm,
    avatarColor: nextColor,
    avatarDataUrl: nextAvatar,
    minecraftId: nextMinecraftId,
    email: nextEmail,
    normalizedEmail: nextNormEmail,
    adminNote: nextAdminNote,
    role: nextRole,
    status: nextStatus,
    passwordHash: nextHash,
    passwordSalt: nextSalt,
    passwordIterations: nextIter,
    mustChangePassword: nextMustChange || undefined,
    updatedAt: new Date().toISOString()
  };

  const ops: Promise<unknown>[] = [kvPutWithRetry(kv, `${USER_KEY_PREFIX}${id}`, JSON.stringify(updated))];
  if (nextNorm !== existing.normalizedName) {
    ops.push(kvPutWithRetry(kv, `${NAME_KEY_PREFIX}${nextNorm}`, id));
    ops.push(kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`));
  }
  if (nextNormEmail !== existing.normalizedEmail) {
    if (nextNormEmail) ops.push(kvPutWithRetry(kv, `${EMAIL_KEY_PREFIX}${nextNormEmail}`, id));
    if (existing.normalizedEmail) ops.push(kv.delete(`${EMAIL_KEY_PREFIX}${existing.normalizedEmail}`));
  }
  await Promise.all(ops);
  return { ok: true, user: updated, changedFields };
}

export async function deleteMemberUser(kv: KVNamespace, id: string): Promise<boolean> {
  const existing = await getUserById(kv, id);
  if (!existing) return false;
  const ids = (await getUserIds(kv)).filter((x) => x !== id);
  const ops: Promise<unknown>[] = [
    kv.delete(`${USER_KEY_PREFIX}${id}`),
    kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`),
    kvPutWithRetry(kv, USERS_INDEX_KEY, JSON.stringify(ids))
  ];
  if (existing.normalizedEmail) {
    ops.push(kv.delete(`${EMAIL_KEY_PREFIX}${existing.normalizedEmail}`));
  }
  await Promise.all(ops);
  return true;
}

// ─── v1.8.0: Cross-Domain One-Time Auth Relay Code (30s strict expiry) ───────

const AUTH_RELAY_PREFIX = "auth:relay:";
export const AUTH_RELAY_TTL_MS = 30_000;

export interface AuthRelayRecord {
  userId: string;
  role: import("../../shared/types").UserRole;
  rememberMe: boolean;
  targetOrigin: string;
  expiresAtMs: number;
}

export async function createAuthRelayCode(
  kv: KVNamespace,
  input: Omit<AuthRelayRecord, "expiresAtMs">,
  nowMs = Date.now()
): Promise<{ code: string; expiresAtMs: number }> {
  const code = generateRandomHex(32);
  const expiresAtMs = nowMs + AUTH_RELAY_TTL_MS;
  const record: AuthRelayRecord = {
    ...input,
    expiresAtMs
  };
  // Cloudflare KV minimum TTL is 60s; enforce strict 30s expiry using expiresAtMs
  await putKvWithTtl(kv, `${AUTH_RELAY_PREFIX}${code}`, JSON.stringify(record), MIN_KV_TTL_SECONDS);
  return { code, expiresAtMs };
}

export async function consumeAuthRelayCode(
  kv: KVNamespace,
  code: string,
  nowMs = Date.now()
): Promise<AuthRelayRecord | null> {
  const clean = String(code || "").trim();
  if (!/^[a-f0-9]{64}$/.test(clean)) return null;
  const key = `${AUTH_RELAY_PREFIX}${clean}`;
  const raw = await kv.get(key);
  if (!raw) return null;
  // Delete immediately so code is strictly single-use
  await kv.delete(key);
  try {
    const parsed = JSON.parse(raw) as AuthRelayRecord;
    if (!parsed || typeof parsed.expiresAtMs !== "number" || nowMs > parsed.expiresAtMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
