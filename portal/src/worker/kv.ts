import type {
  AdminUserRecord,
  AnnouncementTone,
  PublicUser,
  SiteAnnouncementItem,
  SiteContentConfig,
  SiteFaqItem,
  UserStatus
} from "../shared/types";
import { LAUNCHER_GUIDES } from "../shared/launchers";
import { DEFAULT_BUILTIN_RP_FAQ, DEFAULT_SITE_CONTENT } from "../shared/visibilityDefaults";
import { generateRandomHex, getInitials, hashPassword, pickAvatarColor, verifyPassword } from "./crypto";
import type { AdminProfileRecord, ItemDescriptionOverride, StoredUserRecord } from "./types";

const USERS_INDEX_KEY = "users:index";
const USER_KEY_PREFIX = "user:id:";
const NAME_KEY_PREFIX = "user:name:";
const EMAIL_KEY_PREFIX = "user:email:";
const ADMIN_PROFILE_KEY = "admin:profile";
const DESCRIPTIONS_KEY = "pack:descriptions:v1";
const RATELIMIT_PREFIX = "ratelimit:";

export const MIN_KV_TTL_SECONDS = 60;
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
    kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(record)),
    kv.put(`${NAME_KEY_PREFIX}${norm}`, id),
    kv.put(USERS_INDEX_KEY, JSON.stringify(ids))
  ];
  if (normEmail) {
    ops.push(kv.put(`${EMAIL_KEY_PREFIX}${normEmail}`, id));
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

  const ops: Promise<unknown>[] = [kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated))];
  if (nextNorm !== existing.normalizedName) {
    ops.push(kv.put(`${NAME_KEY_PREFIX}${nextNorm}`, id));
    ops.push(kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`));
  }
  if (nextNormEmail !== existing.normalizedEmail) {
    if (nextNormEmail) ops.push(kv.put(`${EMAIL_KEY_PREFIX}${nextNormEmail}`, id));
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
  await kv.put(ADMIN_PROFILE_KEY, JSON.stringify(updated));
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
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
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
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
  return { ok: true, user: updated };
}

export async function getCustomDescriptions(kv: KVNamespace): Promise<Record<string, ItemDescriptionOverride>> {
  const raw = await kv.get(DESCRIPTIONS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, ItemDescriptionOverride>) : {};
  } catch {
    return {};
  }
}

export async function setCustomDescription(
  kv: KVNamespace,
  itemPath: string,
  zhRaw?: string,
  enRaw?: string,
  options?: { source?: "manual" | "ai"; onlyIfNotManual?: boolean; onlyIfMissing?: boolean }
): Promise<
  | { ok: true; skipped?: boolean; map: Record<string, ItemDescriptionOverride> }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = String(itemPath || "").trim();
  if (!/^(mods|config\/paxi\/resourcepacks|resourcepacks)\/[^/\\]+$/.test(cleanPath) || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }
  const zh = typeof zhRaw === "string" ? zhRaw.trim().slice(0, 200) : "";
  const en = typeof enRaw === "string" ? enRaw.trim().slice(0, 200) : "";

  const current = await getCustomDescriptions(kv);
  const existing = current[cleanPath];
  // Backfill mode: NEVER overwrite ANY existing KV description (neither manual nor existing ai)
  if (options?.onlyIfMissing && existing && (existing.zh?.trim() || existing.en?.trim())) {
    return { ok: true, skipped: true, map: current };
  }
  // Never overwrite an admin's manual description when running AI generation/regeneration
  if (options?.onlyIfNotManual && existing && (existing.source ?? "manual") === "manual" && (existing.zh || existing.en)) {
    return { ok: true, skipped: true, map: current };
  }

  if (!zh && !en) {
    delete current[cleanPath];
  } else {
    current[cleanPath] = {
      zh: zh || undefined,
      en: en || undefined,
      source: options?.source || "manual",
      updatedAt: new Date().toISOString()
    };
  }
  await kv.put(DESCRIPTIONS_KEY, JSON.stringify(current));
  return { ok: true, skipped: false, map: current };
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
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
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
  await kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated));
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

  const ops: Promise<unknown>[] = [kv.put(`${USER_KEY_PREFIX}${id}`, JSON.stringify(updated))];
  if (nextNorm !== existing.normalizedName) {
    ops.push(kv.put(`${NAME_KEY_PREFIX}${nextNorm}`, id));
    ops.push(kv.delete(`${NAME_KEY_PREFIX}${existing.normalizedName}`));
  }
  if (nextNormEmail !== existing.normalizedEmail) {
    if (nextNormEmail) ops.push(kv.put(`${EMAIL_KEY_PREFIX}${nextNormEmail}`, id));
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
    kv.put(USERS_INDEX_KEY, JSON.stringify(ids))
  ];
  if (existing.normalizedEmail) {
    ops.push(kv.delete(`${EMAIL_KEY_PREFIX}${existing.normalizedEmail}`));
  }
  await Promise.all(ops);
  return true;
}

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

const AUDIT_LOGS_KEY = "audit:logs:v1";
const MAX_AUDIT_LOGS = 500;

function formatHkAuditTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("zh-HK", {
        timeZone: "Asia/Hong_Kong",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).format(new Date(iso)) + " (HKT)"
    );
  } catch {
    return iso;
  }
}

export async function appendAuditLog(
  kv: KVNamespace,
  input: {
    actorName: string;
    actorRole: import("../shared/types").UserRole;
    action: string;
    summaryZh: string;
    summaryEn: string;
    details?: Record<string, unknown>;
    ownerOnly?: boolean;
    silent?: boolean;
  }
): Promise<import("../shared/types").AuditLogEntry> {
  const now = new Date().toISOString();
  const entry: import("../shared/types").AuditLogEntry = {
    id: crypto.randomUUID(),
    timestamp: now,
    hkTime: formatHkAuditTime(now),
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: input.action,
    summaryZh: input.summaryZh,
    summaryEn: input.summaryEn,
    details: input.details,
    ...(input.ownerOnly ? { ownerOnly: true } : {}),
    ...(input.silent ? { silent: true } : {})
  };

  let existing: import("../shared/types").AuditLogEntry[] = [];
  const raw = await kv.get(AUDIT_LOGS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed as import("../shared/types").AuditLogEntry[];
    } catch {
      existing = [];
    }
  }

  existing.unshift(entry);
  if (existing.length > MAX_AUDIT_LOGS) {
    existing = existing.slice(0, MAX_AUDIT_LOGS);
  }
  await kv.put(AUDIT_LOGS_KEY, JSON.stringify(existing));
  return entry;
}

export async function listAuditLogs(
  kv: KVNamespace,
  offset = 0,
  limit = 20,
  options?: { includeOwnerOnly?: boolean }
): Promise<import("../shared/types").AuditLogPageResponse> {
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0));
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 20)));
  const raw = await kv.get(AUDIT_LOGS_KEY);
  let all: import("../shared/types").AuditLogEntry[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) all = parsed as import("../shared/types").AuditLogEntry[];
    } catch {
      all = [];
    }
  }
  const visible = options?.includeOwnerOnly ? all : all.filter((entry) => entry.ownerOnly !== true);
  const items = visible.slice(safeOffset, safeOffset + safeLimit);
  return {
    items,
    total: visible.length,
    offset: safeOffset,
    limit: safeLimit,
    hasMore: safeOffset + items.length < visible.length
  };
}

const CUSTOM_SCAN_DISMISSED_KEY = "admin:custom_scan_dismissed:v1";
const SAFE_PACK_ITEM_PATH_RE = /^(mods|config\/paxi\/resourcepacks|resourcepacks)\/[^/\\]+$/;

export async function getDismissedCustomScans(
  kv: KVNamespace
): Promise<Record<string, import("../shared/types").DismissedCustomScanRecord>> {
  const raw = await kv.get(CUSTOM_SCAN_DISMISSED_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, import("../shared/types").DismissedCustomScanRecord>;
  } catch {
    return {};
  }
}

export async function listDismissedCustomScans(
  kv: KVNamespace
): Promise<import("../shared/types").DismissedCustomScanRecord[]> {
  const map = await getDismissedCustomScans(kv);
  return Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
}

export async function dismissCustomScan(
  kv: KVNamespace,
  input: {
    path: string;
    name?: string;
    kind?: "mod" | "resourcepack";
    reason?: string;
    dismissedBy: string;
  }
): Promise<
  | { ok: true; record: import("../shared/types").DismissedCustomScanRecord; dismissed: import("../shared/types").DismissedCustomScanRecord[] }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = String(input.path || "").trim();
  if (!SAFE_PACK_ITEM_PATH_RE.test(cleanPath) || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }
  const map = await getDismissedCustomScans(kv);
  const inferredKind: "mod" | "resourcepack" =
    input.kind === "resourcepack" || !cleanPath.startsWith("mods/") ? "resourcepack" : "mod";
  const record: import("../shared/types").DismissedCustomScanRecord = {
    path: cleanPath,
    name: String(input.name || cleanPath.split("/").pop() || cleanPath).trim().slice(0, 140),
    kind: inferredKind,
    reason: input.reason ? String(input.reason).trim().slice(0, 200) : undefined,
    dismissedBy: input.dismissedBy,
    dismissedAt: new Date().toISOString()
  };
  map[cleanPath] = record;
  await kv.put(CUSTOM_SCAN_DISMISSED_KEY, JSON.stringify(map));
  const dismissed = Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
  return { ok: true, record, dismissed };
}

export async function restoreCustomScan(
  kv: KVNamespace,
  itemPath: string
): Promise<
  | { ok: true; restored: boolean; dismissed: import("../shared/types").DismissedCustomScanRecord[] }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = String(itemPath || "").trim();
  if (!SAFE_PACK_ITEM_PATH_RE.test(cleanPath) || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }
  const map = await getDismissedCustomScans(kv);
  const existed = Object.prototype.hasOwnProperty.call(map, cleanPath);
  if (existed) {
    delete map[cleanPath];
    await kv.put(CUSTOM_SCAN_DISMISSED_KEY, JSON.stringify(map));
  }
  const dismissed = Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
  return { ok: true, restored: existed, dismissed };
}


// ─── Public Plain-Language Changelog (PORTAL_KV) ─────────────────────────────

const PUBLIC_CHANGELOG_KEY = "changelog:public:v1";
const MAX_PUBLIC_CHANGELOGS = 200;

function extractCleanItemName(op: import("../shared/types").BatchOperation): string {
  if ("name" in op && op.name && op.name.trim()) {
    return op.name.trim();
  }
  if ("path" in op && op.path) {
    const base = op.path.split("/").pop() || op.path;
    return base.replace(/\.pw\.toml$/i, "").replace(/\.(jar|zip)$/i, "");
  }
  if ("from" in op && op.from) {
    const base = op.from.split("/").pop() || op.from;
    return base.replace(/\.pw\.toml$/i, "").replace(/\.zip$/i, "");
  }
  if ("url" in op && op.url) {
    try {
      const u = new URL(op.url);
      const seg = u.pathname.split("/").filter(Boolean).pop();
      if (seg) return decodeURIComponent(seg).replace(/\.(jar|zip)$/i, "");
    } catch {
      // ignore
    }
  }
  return "項目";
}

export function buildPlainChangelogSummary(ops: import("../shared/types").BatchOperation[]): {
  changesZh: string[];
  changesEn: string[];
  summaryZh: string;
  summaryEn: string;
} | null {
  const changesZh: string[] = [];
  const changesEn: string[] = [];

  for (const op of ops) {
    const name = extractCleanItemName(op);

    switch (op.op) {
      case "modrinth_add": {
        if (op.meta_folder === "config/paxi/resourcepacks") {
          changesZh.push(`新增資源包（自動套用）：${name}`);
          changesEn.push(`Added auto-apply resource pack: ${name}`);
        } else if (op.meta_folder === "resourcepacks") {
          changesZh.push(`新增資源包（可選）：${name}`);
          changesEn.push(`Added optional resource pack: ${name}`);
        } else {
          changesZh.push(`新增 ${name}${op.optional ? "（可選）" : ""}`);
          changesEn.push(`Added ${name}${op.optional ? " (Optional)" : ""}`);
        }
        break;
      }
      case "curseforge_add":
      case "url_add_mod": {
        changesZh.push(`新增 ${name}${op.optional ? "（可選）" : ""}`);
        changesEn.push(`Added ${name}${op.optional ? " (Optional)" : ""}`);
        break;
      }
      case "url_add_rp_auto": {
        changesZh.push(`新增資源包（自動套用）：${name}`);
        changesEn.push(`Added auto-apply resource pack: ${name}`);
        break;
      }
      case "url_add_rp_optional": {
        changesZh.push(`新增資源包（可選）：${name}`);
        changesEn.push(`Added optional resource pack: ${name}`);
        break;
      }
      case "modrinth_update": {
        const ver = op.newVersion?.trim();
        changesZh.push(ver ? `更新 ${name} 至 ${ver}` : `更新 ${name}`);
        changesEn.push(ver ? `Updated ${name} to ${ver}` : `Updated ${name}`);
        break;
      }
      case "set_optional": {
        if (op.optional) {
          changesZh.push(`設為可選模組：${name}`);
          changesEn.push(`Marked as optional mod: ${name}`);
        } else {
          changesZh.push(`改為必裝模組：${name}`);
          changesEn.push(`Marked as required mod: ${name}`);
        }
        break;
      }
      case "move_rp": {
        if (op.to_mode === "auto") {
          changesZh.push(`移至進遊戲自動套用：${name}`);
          changesEn.push(`Moved to auto-apply: ${name}`);
        } else {
          changesZh.push(`移至預先下載（可選）：${name}`);
          changesEn.push(`Moved to pre-downloaded (optional): ${name}`);
        }
        break;
      }
      case "remove": {
        changesZh.push(`移除 ${name}`);
        changesEn.push(`Removed ${name}`);
        break;
      }
    }
  }

  if (changesZh.length === 0) return null;

  return {
    changesZh,
    changesEn,
    summaryZh: changesZh.join("、"),
    summaryEn: changesEn.join(", ")
  };
}

export async function appendPublicChangelog(
  kv: KVNamespace,
  ops: import("../shared/types").BatchOperation[],
  options?: {
    hiddenUntilUnlocked?: boolean;
    lockedSections?: import("../shared/types").VisibilitySectionKey[];
    publishId?: string;
  }
): Promise<import("../shared/types").PublicChangelogEntry | null> {
  const built = buildPlainChangelogSummary(ops);
  if (!built) return null;

  const hiddenUntilUnlocked = Boolean(options?.hiddenUntilUnlocked);
  const lockedSections =
    hiddenUntilUnlocked && Array.isArray(options?.lockedSections) && options.lockedSections.length > 0
      ? Array.from(new Set(options.lockedSections))
      : undefined;

  const entry: import("../shared/types").PublicChangelogEntry = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    summaryZh: built.summaryZh,
    summaryEn: built.summaryEn,
    changesZh: built.changesZh,
    changesEn: built.changesEn,
    ...(hiddenUntilUnlocked ? { hiddenUntilUnlocked: true } : {}),
    ...(lockedSections ? { lockedSections } : {}),
    ...(options?.publishId ? { publishId: options.publishId } : {})
  };

  let existing: import("../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        existing = parsed as import("../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    existing = [];
  }

  // Idempotency guard: if publishId already recorded, do not duplicate
  if (options?.publishId && existing.some((e) => e.publishId === options.publishId)) {
    return existing.find((e) => e.publishId === options.publishId) || entry;
  }

  existing.unshift(entry);
  if (existing.length > MAX_PUBLIC_CHANGELOGS) {
    existing = existing.slice(0, MAX_PUBLIC_CHANGELOGS);
  }
  await kv.put(PUBLIC_CHANGELOG_KEY, JSON.stringify(existing));
  return entry;
}

export async function listPublicChangelogs(
  kv: KVNamespace,
  page = 1,
  perPage = 20,
  options?: { includeHidden?: boolean }
): Promise<import("../shared/types").PublicChangelogPageResponse> {
  const safePage = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  const safePerPage = Math.min(50, Math.max(1, Math.floor(Number.isFinite(perPage) ? perPage : 20)));

  let all: import("../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    all = [];
  }

  const visible = options?.includeHidden ? all : all.filter((e) => e.hiddenUntilUnlocked !== true);
  const start = (safePage - 1) * safePerPage;
  const items = visible.slice(start, start + safePerPage);
  return {
    mode: "summary",
    items,
    total: visible.length,
    page: safePage,
    perPage: safePerPage,
    hasMore: start + items.length < visible.length
  };
}

/**
 * One-way irreversible unlock: when any visibility lock section transitions from enabled -> disabled,
 * remove those opened sections from hidden changelog entries. Once all locking sections for an entry
 * are cleared (or if legacy entry had no lockedSections list), permanently set hiddenUntilUnlocked = false
 * so re-enabling visibility masks later will NEVER re-hide previously unlocked entries.
 */
export async function unlockPublicChangelogsForSections(
  kv: KVNamespace,
  openedSections: import("../shared/types").VisibilitySectionKey[]
): Promise<number> {
  if (!Array.isArray(openedSections) || openedSections.length === 0) return 0;
  const openedSet = new Set(openedSections);

  let all: import("../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    return 0;
  }

  let modified = false;
  let unlockedCount = 0;

  const next = all.map((entry) => {
    if (entry.hiddenUntilUnlocked !== true) return entry;
    const prevLocked = Array.isArray(entry.lockedSections) ? entry.lockedSections : [];
    const remaining = prevLocked.filter((sec) => !openedSet.has(sec));
    if (remaining.length === 0) {
      modified = true;
      unlockedCount += 1;
      const { hiddenUntilUnlocked: _h, lockedSections: _l, ...rest } = entry;
      return { ...rest, hiddenUntilUnlocked: false };
    }
    if (remaining.length !== prevLocked.length) {
      modified = true;
      return { ...entry, lockedSections: remaining };
    }
    return entry;
  });

  if (modified) {
    await kv.put(PUBLIC_CHANGELOG_KEY, JSON.stringify(next));
  }
  return unlockedCount;
}

export async function deletePublicChangelogEntry(
  kv: KVNamespace,
  entryId: string
): Promise<import("../shared/types").PublicChangelogEntry | null> {
  const cleanId = String(entryId || "").trim();
  if (!cleanId) return null;

  let all: import("../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    return null;
  }

  const idx = all.findIndex((e) => e.id === cleanId);
  if (idx === -1) return null;
  const [removed] = all.splice(idx, 1);
  await kv.put(PUBLIC_CHANGELOG_KEY, JSON.stringify(all));
  return removed;
}

const SERVER_CONNECTION_KEY = "server_connection";

export const DEFAULT_SERVER_NOTE_ZH = "伺服器按需開啟，如顯示離線請於 Discord 通知管理員開服";
export const DEFAULT_SERVER_NOTE_EN = "Server starts on demand. If offline, ping an admin on Discord.";

export async function getServerConnection(kv: KVNamespace): Promise<import("../shared/types").ServerConnectionRecord> {
  const raw = await kv.get(SERVER_CONNECTION_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<import("../shared/types").ServerConnectionRecord>;
      if (parsed && typeof parsed === "object") {
        return {
          address: typeof parsed.address === "string" ? parsed.address : "",
          backupAddress: typeof parsed.backupAddress === "string" ? parsed.backupAddress : "",
          noteZh: typeof parsed.noteZh === "string" ? parsed.noteZh : DEFAULT_SERVER_NOTE_ZH,
          noteEn: typeof parsed.noteEn === "string" ? parsed.noteEn : DEFAULT_SERVER_NOTE_EN,
          helperUrl: typeof parsed.helperUrl === "string" ? parsed.helperUrl : "",
          updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
          updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : ""
        };
      }
    } catch {
      // fall through to defaults
    }
  }
  return {
    address: "",
    backupAddress: "",
    noteZh: DEFAULT_SERVER_NOTE_ZH,
    noteEn: DEFAULT_SERVER_NOTE_EN,
    helperUrl: "",
    updatedAt: "",
    updatedBy: ""
  };
}

export async function updateServerConnection(
  kv: KVNamespace,
  patch: {
    address?: string;
    backupAddress?: string;
    noteZh?: string;
    noteEn?: string;
    helperUrl?: string;
  },
  updatedBy: string
): Promise<
  | { ok: true; record: import("../shared/types").ServerConnectionRecord }
  | { ok: false; status: number; error: string }
> {
  const existing = await getServerConnection(kv);

  const address = patch.address !== undefined ? String(patch.address).trim() : existing.address;
  const backupAddress = patch.backupAddress !== undefined ? String(patch.backupAddress).trim() : existing.backupAddress;
  const noteZh = patch.noteZh !== undefined ? String(patch.noteZh).trim() : existing.noteZh;
  const noteEn = patch.noteEn !== undefined ? String(patch.noteEn).trim() : existing.noteEn;
  const helperUrl = patch.helperUrl !== undefined ? String(patch.helperUrl).trim() : existing.helperUrl;

  if (address.length > 200 || /[\r\n\t<>]/.test(address)) {
    return {
      ok: false,
      status: 400,
      error: "主連線位址格式無效（最多 200 字元且不可含控制字元） / Invalid primary server address."
    };
  }
  if (backupAddress.length > 200 || /[\r\n\t<>]/.test(backupAddress)) {
    return {
      ok: false,
      status: 400,
      error: "備用連線位址格式無效（最多 200 字元且不可含控制字元） / Invalid backup server address."
    };
  }
  if (noteZh.length > 400 || noteEn.length > 400) {
    return {
      ok: false,
      status: 400,
      error: "連線備註不可超過 400 字元 / Connection note must be 400 characters or fewer."
    };
  }
  if (helperUrl) {
    if (helperUrl.length > 500) {
      return {
        ok: false,
        status: 400,
        error: "輔助連結過長（最多 500 字元） / Helper URL exceeds 500 characters."
      };
    }
    let validUrl = false;
    try {
      const u = new URL(helperUrl);
      validUrl = u.protocol === "https:" || u.protocol === "http:";
    } catch {
      validUrl = false;
    }
    if (!validUrl) {
      return {
        ok: false,
        status: 400,
        error: "輔助連結必須為有效的 http(s) 網址 / Helper URL must be a valid http(s) URL."
      };
    }
  }

  const record: import("../shared/types").ServerConnectionRecord = {
    address,
    backupAddress,
    noteZh,
    noteEn,
    helperUrl,
    updatedAt: new Date().toISOString(),
    updatedBy
  };

  await kv.put(SERVER_CONNECTION_KEY, JSON.stringify(record));
  return { ok: true, record };
}

// ─── 7-Day Soft-Delete Trash Bin (Suggestions & Temp Attachments) ───────────

export const TRASH_RETENTION_DAYS = 7;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const SUGGESTION_TRASH_KEY = "admin:suggestion_trash:v1";

async function readTrashMap(
  kv: KVNamespace
): Promise<Record<string, import("../shared/types").TrashedSuggestionRecord>> {
  const raw = await kv.get(SUGGESTION_TRASH_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, import("../shared/types").TrashedSuggestionRecord>;
  } catch {
    return {};
  }
}

export async function listTrashedSuggestions(
  kv: KVNamespace
): Promise<import("../shared/types").TrashedSuggestionRecord[]> {
  const map = await readTrashMap(kv);
  return Object.values(map).sort((a, b) => (b.trashedAt || "").localeCompare(a.trashedAt || ""));
}

export async function getTrashedSuggestion(
  kv: KVNamespace,
  issueNumber: number
): Promise<import("../shared/types").TrashedSuggestionRecord | null> {
  const map = await readTrashMap(kv);
  return map[String(issueNumber)] || null;
}

export async function upsertTrashedSuggestion(
  kv: KVNamespace,
  input: Omit<import("../shared/types").TrashedSuggestionRecord, "trashedAt" | "expiresAt"> & {
    trashedAt?: string;
    expiresAt?: string;
  }
): Promise<import("../shared/types").TrashedSuggestionRecord> {
  const nowMs = input.trashedAt ? Date.parse(input.trashedAt) : Date.now();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const trashedAt = new Date(safeNowMs).toISOString();
  const expiresAt = input.expiresAt || new Date(safeNowMs + TRASH_RETENTION_MS).toISOString();
  const record: import("../shared/types").TrashedSuggestionRecord = {
    issueNumber: input.issueNumber,
    issueUrl: input.issueUrl,
    type: input.type,
    targetName: input.targetName,
    targetUrl: input.targetUrl,
    submitterName: input.submitterName,
    attachmentAssetId: input.attachmentAssetId,
    attachmentAssetName: input.attachmentAssetName,
    attachmentReleaseTag: input.attachmentReleaseTag,
    declineReason: input.declineReason,
    trashedBy: input.trashedBy,
    trashedAt,
    expiresAt
  };
  const map = await readTrashMap(kv);
  map[String(record.issueNumber)] = record;
  await kv.put(SUGGESTION_TRASH_KEY, JSON.stringify(map));
  return record;
}

export async function removeTrashedSuggestion(
  kv: KVNamespace,
  issueNumber: number
): Promise<import("../shared/types").TrashedSuggestionRecord | null> {
  const map = await readTrashMap(kv);
  const key = String(issueNumber);
  const existing = map[key] || null;
  if (existing) {
    delete map[key];
    await kv.put(SUGGESTION_TRASH_KEY, JSON.stringify(map));
  }
  return existing;
}

// ─── Per-Member Daily Suggestion Upload Rate Limit (5 / day) ────────────────

export async function checkDailySuggestionUploadLimit(
  kv: KVNamespace,
  userId: string,
  maxPerDay = 5
): Promise<{ allowed: boolean; used: number; limit: number; remaining: number; dateKey: string }> {
  // Use Hong Kong (UTC+8) calendar day so member daily quota resets at 00:00 HKT
  const hktNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const dateKey = hktNow.toISOString().slice(0, 10);
  const kvKey = `rl:suggest_upload:${userId}:${dateKey}`;

  let used = 0;
  const raw = await kv.get(kvKey);
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) used = parsed;
  }

  if (used >= maxPerDay) {
    return { allowed: false, used, limit: maxPerDay, remaining: 0, dateKey };
  }

  const nextUsed = used + 1;
  await kv.put(kvKey, String(nextUsed), { expirationTtl: 48 * 60 * 60 });
  return {
    allowed: true,
    used: nextUsed,
    limit: maxPerDay,
    remaining: Math.max(0, maxPerDay - nextUsed),
    dateKey
  };
}

// ─── Undecided / Draft Mods & Resource Packs (Isolated in PORTAL_KV) ────────

const PACK_DRAFTS_KEY = "admin:pack_drafts:v1";
const MAX_PACK_DRAFTS = 200;

async function readPackDraftsRaw(kv: KVNamespace): Promise<import("../shared/types").PackDraftItem[]> {
  const raw = await kv.get(PACK_DRAFTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import("../shared/types").PackDraftItem[]) : [];
  } catch {
    return [];
  }
}

export async function listPackDrafts(
  kv: KVNamespace,
  options?: { includeOwnerOnly?: boolean }
): Promise<import("../shared/types").PackDraftItem[]> {
  const all = await readPackDraftsRaw(kv);
  const filtered = options?.includeOwnerOnly ? all : all.filter((d) => d.ownerOnly !== true);
  return filtered.sort((a, b) => (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || ""));
}

export async function getPackDraftById(
  kv: KVNamespace,
  id: string
): Promise<import("../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  return all.find((d) => d.id === id) || null;
}

export async function createPackDraft(
  kv: KVNamespace,
  input: Omit<import("../shared/types").PackDraftItem, "id" | "createdAt" | "updatedAt">
): Promise<import("../shared/types").PackDraftItem> {
  const now = new Date().toISOString();
  const item: import("../shared/types").PackDraftItem = {
    ...input,
    id: crypto.randomUUID(),
    ownerOnly: Boolean(input.ownerOnly),
    createdAt: now,
    updatedAt: now
  };
  let all = await readPackDraftsRaw(kv);
  all.unshift(item);
  if (all.length > MAX_PACK_DRAFTS) {
    all = all.slice(0, MAX_PACK_DRAFTS);
  }
  await kv.put(PACK_DRAFTS_KEY, JSON.stringify(all));
  return item;
}

export async function updatePackDraft(
  kv: KVNamespace,
  id: string,
  patch: Partial<
    Pick<
      import("../shared/types").PackDraftItem,
      | "name"
      | "url"
      | "sourceType"
      | "side"
      | "rpMode"
      | "optionDefault"
      | "optionDescription"
      | "descriptionZh"
      | "descriptionEn"
      | "notes"
      | "ownerOnly"
      | "visibility"
      | "teaserMessageZh"
      | "teaserMessageEn"
      | "pollExpiresAt"
      | "pollExpireAction"
      | "pollCleanupAction"
      | "pollStatus"
      | "pollArchivedAt"
      | "queuedForPublish"
    >
  >
): Promise<import("../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const cur = all[idx];
  const nextOwnerOnly = patch.ownerOnly !== undefined ? Boolean(patch.ownerOnly) : cur.ownerOnly;
  const nextVisibility: import("../shared/types").DraftVisibility = nextOwnerOnly
    ? "private"
    : patch.visibility !== undefined
      ? patch.visibility
      : cur.visibility || "private";

  const updated: import("../shared/types").PackDraftItem = {
    ...cur,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.url !== undefined ? { url: patch.url } : {}),
    ...(patch.sourceType !== undefined ? { sourceType: patch.sourceType } : {}),
    ...(patch.side !== undefined ? { side: patch.side } : {}),
    ...(patch.rpMode !== undefined ? { rpMode: patch.rpMode } : {}),
    ...(patch.optionDefault !== undefined ? { optionDefault: patch.optionDefault } : {}),
    ...(patch.optionDescription !== undefined ? { optionDescription: patch.optionDescription } : {}),
    ...(patch.descriptionZh !== undefined ? { descriptionZh: patch.descriptionZh } : {}),
    ...(patch.descriptionEn !== undefined ? { descriptionEn: patch.descriptionEn } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    ownerOnly: nextOwnerOnly,
    visibility: nextVisibility,
    ...(patch.teaserMessageZh !== undefined ? { teaserMessageZh: patch.teaserMessageZh || undefined } : {}),
    ...(patch.teaserMessageEn !== undefined ? { teaserMessageEn: patch.teaserMessageEn || undefined } : {}),
    ...(patch.pollExpiresAt !== undefined ? { pollExpiresAt: patch.pollExpiresAt || undefined } : {}),
    ...(patch.pollExpireAction !== undefined ? { pollExpireAction: patch.pollExpireAction } : {}),
    ...(patch.pollCleanupAction !== undefined ? { pollCleanupAction: patch.pollCleanupAction } : {}),
    ...(patch.pollStatus !== undefined ? { pollStatus: patch.pollStatus } : {}),
    ...(patch.pollArchivedAt !== undefined ? { pollArchivedAt: patch.pollArchivedAt } : {}),
    ...(patch.queuedForPublish !== undefined ? { queuedForPublish: Boolean(patch.queuedForPublish) } : {}),
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kv.put(PACK_DRAFTS_KEY, JSON.stringify(all));
  return updated;
}

const ARCHIVED_POLLS_KEY = "admin:archived_polls:v1";
const MAX_ARCHIVED_POLLS = 100;

async function readArchivedPollsRaw(kv: KVNamespace): Promise<import("../shared/types").PackDraftItem[]> {
  const raw = await kv.get(ARCHIVED_POLLS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import("../shared/types").PackDraftItem[]) : [];
  } catch {
    return [];
  }
}

export async function archiveDraftPoll(
  kv: KVNamespace,
  draft: import("../shared/types").PackDraftItem
): Promise<void> {
  if (draft.visibility !== "feedback" || draft.ownerOnly) return;
  const archived = await readArchivedPollsRaw(kv);
  const existingIdx = archived.findIndex((p) => p.id === draft.id);
  const record: import("../shared/types").PackDraftItem = {
    ...draft,
    url: "",
    attachmentAssetId: undefined,
    attachmentAssetName: undefined,
    attachmentReleaseTag: undefined,
    pollStatus: "archived",
    pollArchivedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (existingIdx >= 0) archived[existingIdx] = record;
  else archived.unshift(record);
  await kv.put(ARCHIVED_POLLS_KEY, JSON.stringify(archived.slice(0, MAX_ARCHIVED_POLLS)));
}

export async function deletePackDraft(
  kv: KVNamespace,
  id: string
): Promise<import("../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const [removed] = all.splice(idx, 1);
  await kv.put(PACK_DRAFTS_KEY, JSON.stringify(all));
  return removed;
}

export function resolveEffectivePollStatus(
  draft: import("../shared/types").PackDraftItem,
  nowMs = Date.now()
): "open" | "locked" | "archived" | "hidden" {
  if (draft.pollStatus === "archived") return "archived";
  if (draft.pollExpiresAt) {
    const expMs = Date.parse(draft.pollExpiresAt);
    if (!Number.isNaN(expMs) && nowMs >= expMs) {
      return draft.pollExpireAction === "hide" ? "hidden" : "locked";
    }
  }
  if (draft.pollStatus === "locked") return "locked";
  return "open";
}

function toPublicDraftPoll(
  draft: import("../shared/types").PackDraftItem,
  viewerId: string | null,
  effectiveStatus: "open" | "locked" | "archived"
): import("../shared/types").PublicDraftPoll {
  const upvoters = Array.isArray(draft.pollUpvoters) ? draft.pollUpvoters : [];
  const downvoters = Array.isArray(draft.pollDownvoters) ? draft.pollDownvoters : [];
  const comments = Array.isArray(draft.pollComments) ? draft.pollComments : [];
  let myVote: "up" | "down" | null = null;
  if (viewerId) {
    if (upvoters.includes(viewerId)) myVote = "up";
    else if (downvoters.includes(viewerId)) myVote = "down";
  }
  return {
    id: draft.id,
    kind: draft.kind,
    name: draft.name,
    side: draft.side,
    rpMode: draft.rpMode,
    descriptionZh: draft.descriptionZh,
    descriptionEn: draft.descriptionEn,
    notes: draft.notes,
    upvotes: upvoters.length,
    downvotes: downvoters.length,
    myVote,
    comments: comments.map((c) => ({
      id: c.id,
      userName: c.userName,
      userRole: c.userRole,
      text: c.text,
      createdAt: c.createdAt
    })),
    expiresAt: draft.pollExpiresAt,
    expireAction: draft.pollExpireAction === "hide" ? "hide" : "lock",
    effectiveStatus,
    archivedAt: draft.pollArchivedAt,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt
  };
}

export async function listPublicDraftPolls(
  kv: KVNamespace,
  viewerId: string | null,
  nowMs = Date.now()
): Promise<import("../shared/types").PublicDraftPoll[]> {
  const [drafts, archived] = await Promise.all([readPackDraftsRaw(kv), readArchivedPollsRaw(kv)]);
  const out: import("../shared/types").PublicDraftPoll[] = [];
  const seen = new Set<string>();

  for (const d of drafts) {
    if (d.ownerOnly || d.visibility !== "feedback") continue;
    const st = resolveEffectivePollStatus(d, nowMs);
    if (st === "hidden") continue;
    seen.add(d.id);
    out.push(toPublicDraftPoll(d, viewerId, st));
  }

  for (const a of archived) {
    if (seen.has(a.id) || a.ownerOnly) continue;
    out.push(toPublicDraftPoll(a, viewerId, "archived"));
  }

  return out;
}

export async function listActiveTeaserDrafts(
  kv: KVNamespace,
  kind: "mod" | "resourcepack",
  nowMs = Date.now()
): Promise<Array<{ id: string; messageZh?: string; messageEn?: string }>> {
  const drafts = await readPackDraftsRaw(kv);
  const out: Array<{ id: string; messageZh?: string; messageEn?: string }> = [];
  for (const d of drafts) {
    if (d.ownerOnly || d.kind !== kind || d.visibility !== "teaser") continue;
    if (d.pollExpiresAt) {
      const expMs = Date.parse(d.pollExpiresAt);
      if (!Number.isNaN(expMs) && nowMs >= expMs && d.pollExpireAction === "hide") {
        continue;
      }
    }
    out.push({
      id: d.id,
      messageZh: d.teaserMessageZh,
      messageEn: d.teaserMessageEn
    });
  }
  return out;
}

export async function voteOnDraftPoll(
  kv: KVNamespace,
  draftId: string,
  userId: string,
  vote: "up" | "down" | "clear",
  nowMs = Date.now()
): Promise<
  | { ok: true; poll: import("../shared/types").PublicDraftPoll }
  | { ok: false; status: number; error: string }
> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === draftId);
  if (idx === -1) return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  const draft = all[idx];
  if (draft.ownerOnly || draft.visibility !== "feedback") {
    return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  }
  const status = resolveEffectivePollStatus(draft, nowMs);
  if (status !== "open") {
    return { ok: false, status: 403, error: "此徵集已截止鎖定或已歸檔，無法投票 / Poll is closed." };
  }

  const up = new Set<string>(Array.isArray(draft.pollUpvoters) ? draft.pollUpvoters : []);
  const down = new Set<string>(Array.isArray(draft.pollDownvoters) ? draft.pollDownvoters : []);
  up.delete(userId);
  down.delete(userId);
  if (vote === "up") up.add(userId);
  else if (vote === "down") down.add(userId);

  const updated: import("../shared/types").PackDraftItem = {
    ...draft,
    pollUpvoters: Array.from(up),
    pollDownvoters: Array.from(down),
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kv.put(PACK_DRAFTS_KEY, JSON.stringify(all));
  return { ok: true, poll: toPublicDraftPoll(updated, userId, "open") };
}

export async function commentOnDraftPoll(
  kv: KVNamespace,
  draftId: string,
  actor: import("../shared/types").PublicUser,
  text: string,
  nowMs = Date.now()
): Promise<
  | { ok: true; poll: import("../shared/types").PublicDraftPoll }
  | { ok: false; status: number; error: string }
> {
  const cleanText = text.trim().slice(0, 300);
  if (!cleanText) return { ok: false, status: 400, error: "請輸入留言內容 / Comment text is required." };

  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === draftId);
  if (idx === -1) return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  const draft = all[idx];
  if (draft.ownerOnly || draft.visibility !== "feedback") {
    return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  }
  const status = resolveEffectivePollStatus(draft, nowMs);
  if (status !== "open") {
    return { ok: false, status: 403, error: "此徵集已截止鎖定或已歸檔，無法留言 / Poll is closed." };
  }

  const nextComments = [
    ...(Array.isArray(draft.pollComments) ? draft.pollComments : []),
    {
      id: crypto.randomUUID(),
      userId: actor.id,
      userName: actor.displayName,
      userRole: actor.role,
      text: cleanText,
      createdAt: new Date().toISOString()
    }
  ].slice(-100);

  const updated: import("../shared/types").PackDraftItem = {
    ...draft,
    pollComments: nextComments,
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kv.put(PACK_DRAFTS_KEY, JSON.stringify(all));
  return { ok: true, poll: toPublicDraftPoll(updated, actor.id, "open") };
}

/**
 * Automatically archives or deletes feedback drafts matching published batch-sync operations.
 */
export async function cleanupDraftsAfterBatchPublish(
  kv: KVNamespace,
  ops: import("../shared/types").BatchOperation[]
): Promise<{ archived: number; deleted: number }> {
  const publishedUrls = new Set<string>();
  const publishedNames = new Set<string>();
  for (const op of ops) {
    if ("url" in op && op.url) publishedUrls.add(op.url.trim());
    if ("name" in op && op.name) publishedNames.add(op.name.trim().toLowerCase());
  }
  if (publishedUrls.size === 0 && publishedNames.size === 0) {
    return { archived: 0, deleted: 0 };
  }

  const all = await readPackDraftsRaw(kv);
  const keep: import("../shared/types").PackDraftItem[] = [];
  let archivedCount = 0;
  let deletedCount = 0;

  for (const d of all) {
    const matched =
      (Boolean(d.url?.trim()) && publishedUrls.has(d.url.trim())) ||
      (Boolean(d.queuedForPublish) && publishedNames.has(d.name.trim().toLowerCase()));
    if (!matched) {
      keep.push(d);
      continue;
    }
    if (d.visibility === "feedback" && !d.ownerOnly && d.pollCleanupAction === "archive") {
      await archiveDraftPoll(kv, d);
      archivedCount += 1;
    } else {
      deletedCount += 1;
    }
  }

  if (keep.length !== all.length) {
    await kv.put(PACK_DRAFTS_KEY, JSON.stringify(keep));
  }
  return { archived: archivedCount, deleted: deletedCount };
}

// ─── v1.8.0: Per-Admin Cross-Device Pending Publish Queue (Isolated from Drafts) ─

const PENDING_QUEUE_PREFIX = "pending_queue:";
export const MAX_PENDING_QUEUE_ITEMS = 100;

export interface PendingQueueRecord {
  operations: import("../shared/types").BatchOperation[];
  updatedAt: string | null;
}

function sanitizeQueueUserId(userId: string): string {
  const clean = String(userId || "").trim().replace(/[^A-Za-z0-9._-]/g, "");
  return clean || "admin";
}

export async function getPendingQueue(kv: KVNamespace, userId: string): Promise<PendingQueueRecord> {
  const key = `${PENDING_QUEUE_PREFIX}${sanitizeQueueUserId(userId)}`;
  const raw = await kv.get(key);
  if (!raw) return { operations: [], updatedAt: null };
  try {
    const parsed = JSON.parse(raw) as Partial<PendingQueueRecord>;
    const operations = Array.isArray(parsed?.operations)
      ? (parsed.operations as import("../shared/types").BatchOperation[]).slice(0, MAX_PENDING_QUEUE_ITEMS)
      : [];
    return {
      operations,
      updatedAt: typeof parsed?.updatedAt === "string" ? parsed.updatedAt : null
    };
  } catch {
    return { operations: [], updatedAt: null };
  }
}

export async function savePendingQueue(
  kv: KVNamespace,
  userId: string,
  operations: import("../shared/types").BatchOperation[]
): Promise<PendingQueueRecord> {
  const key = `${PENDING_QUEUE_PREFIX}${sanitizeQueueUserId(userId)}`;
  const sliced = operations.slice(0, MAX_PENDING_QUEUE_ITEMS);
  const record: PendingQueueRecord = {
    operations: sliced,
    updatedAt: new Date().toISOString()
  };
  await kv.put(key, JSON.stringify(record));
  return record;
}

export async function clearPendingQueue(kv: KVNamespace, userId: string): Promise<void> {
  const key = `${PENDING_QUEUE_PREFIX}${sanitizeQueueUserId(userId)}`;
  await kv.delete(key);
}

// ─── v1.8.0: Deferred Publish Callback Store (packwiz.yml commit+push -> changelog) ─

const PENDING_PUBLISH_PREFIX = "publish:pending:";
const PENDING_PUBLISH_TTL_SECONDS = 2 * 60 * 60; // 2 hours

export interface PendingPublishRecord {
  publishId: string;
  actorName: string;
  operations: import("../shared/types").BatchOperation[];
  silentPublic: boolean;
  hiddenUntilUnlocked: boolean;
  lockedSections: import("../shared/types").VisibilitySectionKey[];
  createdAt: string;
}

export async function savePendingPublishRecord(
  kv: KVNamespace,
  record: PendingPublishRecord
): Promise<void> {
  await putKvWithTtl(
    kv,
    `${PENDING_PUBLISH_PREFIX}${record.publishId}`,
    JSON.stringify(record),
    PENDING_PUBLISH_TTL_SECONDS
  );
}

export async function consumePendingPublishRecord(
  kv: KVNamespace,
  publishId: string
): Promise<PendingPublishRecord | null> {
  const clean = String(publishId || "").trim();
  if (!clean || !/^[A-Za-z0-9_-]{8,128}$/.test(clean)) return null;
  const key = `${PENDING_PUBLISH_PREFIX}${clean}`;
  const raw = await kv.get(key);
  if (!raw) return null;
  // Consume immediately to prevent replay attacks
  await kv.delete(key);
  try {
    return JSON.parse(raw) as PendingPublishRecord;
  } catch {
    return null;
  }
}

// ─── v1.8.0: Suggestions Board Tab 4 (Feedback / Bug / Admin Request) & KV Attachments ─

const FEEDBACK_ITEMS_KEY = "feedback:items:v1";
const FEEDBACK_ATT_PREFIX = "feedback:att:";
const FEEDBACK_ATTMETA_PREFIX = "feedback:attmeta:";
const MAX_FEEDBACK_ITEMS = 500;
export const MAX_FEEDBACK_ATTACHMENTS_PER_ITEM = 3;
export const MAX_FEEDBACK_WEBP_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_FEEDBACK_OTHER_BYTES = 15 * 1024 * 1024; // 15 MB

export const VALID_FEEDBACK_SUBTYPES = new Set<import("../shared/types").FeedbackSubType>([
  "server_bug",
  "web_bug",
  "installer_bug",
  "feature",
  "admin_request",
  "other"
]);

export const VALID_ADMIN_REQUEST_TARGETS = new Set<import("../shared/types").AdminRequestTarget>([
  "server_op",
  "web_admin",
  "both"
]);

export interface StoredFeedbackAttachmentMeta {
  id: string;
  ownerUserId: string;
  feedbackId?: string;
  privateToAdmins: boolean;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface StoredFeedbackItem {
  id: string;
  subType: import("../shared/types").FeedbackSubType;
  adminTarget?: import("../shared/types").AdminRequestTarget;
  privateToAdmins: boolean;
  status: import("../shared/types").SuggestionStatus;
  submitterId: string;
  submitterName: string;
  targetName: string;
  targetUrl?: string;
  notes?: string;
  declineReason?: string;
  attachments: import("../shared/types").FeedbackAttachmentMeta[];
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_FEEDBACK_EXT_MIME: Record<string, { mime: string; maxBytes: number }> = {
  ".webp": { mime: "image/webp", maxBytes: MAX_FEEDBACK_WEBP_BYTES },
  ".pdf": { mime: "application/pdf", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".log": { mime: "text/plain; charset=utf-8", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".txt": { mime: "text/plain; charset=utf-8", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".zip": { mime: "application/zip", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".mp4": { mime: "video/mp4", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".webm": { mime: "video/webm", maxBytes: MAX_FEEDBACK_OTHER_BYTES },
  ".mov": { mime: "video/quicktime", maxBytes: MAX_FEEDBACK_OTHER_BYTES }
};

export function validateFeedbackAttachment(
  fileName: string,
  sizeBytes: number
):
  | { ok: true; safeName: string; contentType: string; maxBytes: number }
  | { ok: false; status: number; error: string } {
  const trimmed = String(fileName || "").trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: "缺少附件檔名 / Missing attachment filename." };
  }
  const safeBase = trimmed
    .replace(/[/\\]/g, "_")
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fff ]+/g, "_")
    .trim()
    .slice(0, 140);
  const dotIdx = safeBase.lastIndexOf(".");
  const ext = dotIdx >= 0 ? safeBase.slice(dotIdx).toLowerCase() : "";
  const rule = ALLOWED_FEEDBACK_EXT_MIME[ext];
  if (!rule) {
    return {
      ok: false,
      status: 400,
      error: "不支援此附件格式，僅支援 WebP、PDF、LOG、TXT、ZIP 或短片（MP4/WebM/MOV） / Unsupported attachment type."
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, status: 400, error: "附件不可為空 / Attachment cannot be empty." };
  }
  if (sizeBytes > rule.maxBytes) {
    const mb = Math.round(rule.maxBytes / (1024 * 1024));
    return {
      ok: false,
      status: 413,
      error: `此附件超過大小上限（${mb} MB） / Attachment exceeds the ${mb} MB size limit.`
    };
  }
  return { ok: true, safeName: safeBase, contentType: rule.mime, maxBytes: rule.maxBytes };
}

export async function saveFeedbackAttachment(
  kv: KVNamespace,
  input: {
    ownerUserId: string;
    fileName: string;
    data: ArrayBuffer;
  }
): Promise<
  | { ok: true; meta: StoredFeedbackAttachmentMeta }
  | { ok: false; status: number; error: string }
> {
  const check = validateFeedbackAttachment(input.fileName, input.data.byteLength);
  if (!check.ok) return check;

  const id = `att_${generateRandomHex(16)}`;
  const meta: StoredFeedbackAttachmentMeta = {
    id,
    ownerUserId: input.ownerUserId,
    privateToAdmins: true, // Default private until attached to a public feedback item
    fileName: check.safeName,
    contentType: check.contentType,
    sizeBytes: input.data.byteLength,
    uploadedAt: new Date().toISOString()
  };

  await Promise.all([
    kv.put(`${FEEDBACK_ATT_PREFIX}${id}`, input.data),
    kv.put(`${FEEDBACK_ATTMETA_PREFIX}${id}`, JSON.stringify(meta))
  ]);
  return { ok: true, meta };
}

export async function getFeedbackAttachmentMeta(
  kv: KVNamespace,
  attachmentId: string
): Promise<StoredFeedbackAttachmentMeta | null> {
  const clean = String(attachmentId || "").trim();
  if (!clean || !/^att_[a-f0-9]{16,64}$/.test(clean)) return null;
  const raw = await kv.get(`${FEEDBACK_ATTMETA_PREFIX}${clean}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredFeedbackAttachmentMeta;
  } catch {
    return null;
  }
}

export async function getFeedbackAttachmentBinary(
  kv: KVNamespace,
  attachmentId: string
): Promise<{ meta: StoredFeedbackAttachmentMeta; data: ArrayBuffer } | null> {
  const meta = await getFeedbackAttachmentMeta(kv, attachmentId);
  if (!meta) return null;
  const data = await kv.get(`${FEEDBACK_ATT_PREFIX}${meta.id}`, "arrayBuffer");
  if (!data) return null;
  return { meta, data };
}

async function readFeedbackItemsRaw(kv: KVNamespace): Promise<StoredFeedbackItem[]> {
  const raw = await kv.get(FEEDBACK_ITEMS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredFeedbackItem[]) : [];
  } catch {
    return [];
  }
}

export async function listFeedbackItems(kv: KVNamespace): Promise<StoredFeedbackItem[]> {
  const all = await readFeedbackItemsRaw(kv);
  return all.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

export async function createFeedbackItem(
  kv: KVNamespace,
  input: {
    subType: import("../shared/types").FeedbackSubType;
    adminTarget?: import("../shared/types").AdminRequestTarget;
    privateToAdmins: boolean;
    submitterId: string;
    submitterName: string;
    targetName: string;
    targetUrl?: string;
    notes?: string;
    attachmentIds?: string[];
  }
): Promise<{ ok: true; item: StoredFeedbackItem } | { ok: false; status: number; error: string }> {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(input.attachmentIds) ? input.attachmentIds : [])
        .map((x) => String(x || "").trim())
        .filter(Boolean)
    )
  );
  if (uniqueIds.length > MAX_FEEDBACK_ATTACHMENTS_PER_ITEM) {
    return {
      ok: false,
      status: 400,
      error: `每則回報最多可附加 ${MAX_FEEDBACK_ATTACHMENTS_PER_ITEM} 個檔案 / Maximum ${MAX_FEEDBACK_ATTACHMENTS_PER_ITEM} attachments per submission.`
    };
  }

  const verifiedMetas: StoredFeedbackAttachmentMeta[] = [];
  for (const attId of uniqueIds) {
    const meta = await getFeedbackAttachmentMeta(kv, attId);
    if (!meta) {
      return { ok: false, status: 400, error: "找不到指定附件或附件已過期 / Attachment not found." };
    }
    if (meta.ownerUserId !== input.submitterId) {
      return { ok: false, status: 403, error: "無權綁定其他會員上傳的附件 / Cannot attach another user's file." };
    }
    if (meta.feedbackId) {
      return { ok: false, status: 400, error: "此附件已被其他回報使用 / Attachment already linked." };
    }
    verifiedMetas.push(meta);
  }

  const id = `fb_${generateRandomHex(12)}`;
  const now = new Date().toISOString();
  const item: StoredFeedbackItem = {
    id,
    subType: input.subType,
    ...(input.subType === "admin_request" ? { adminTarget: input.adminTarget || "both" } : {}),
    privateToAdmins: Boolean(input.privateToAdmins),
    status: "pending",
    submitterId: input.submitterId,
    submitterName: input.submitterName,
    targetName: input.targetName,
    ...(input.targetUrl ? { targetUrl: input.targetUrl } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    attachments: verifiedMetas.map((m) => ({
      id: m.id,
      fileName: m.fileName,
      contentType: m.contentType,
      sizeBytes: m.sizeBytes,
      uploadedAt: m.uploadedAt
    })),
    createdAt: now,
    updatedAt: now
  };

  let all = await readFeedbackItemsRaw(kv);
  all.unshift(item);
  if (all.length > MAX_FEEDBACK_ITEMS) {
    all = all.slice(0, MAX_FEEDBACK_ITEMS);
  }

  await Promise.all([
    kv.put(FEEDBACK_ITEMS_KEY, JSON.stringify(all)),
    ...verifiedMetas.map((m) =>
      kv.put(
        `${FEEDBACK_ATTMETA_PREFIX}${m.id}`,
        JSON.stringify({
          ...m,
          feedbackId: id,
          privateToAdmins: item.privateToAdmins
        } satisfies StoredFeedbackAttachmentMeta)
      )
    )
  ]);

  return { ok: true, item };
}

export async function resolveFeedbackItem(
  kv: KVNamespace,
  feedbackId: string,
  decision: Exclude<import("../shared/types").SuggestionStatus, "pending">,
  reason?: string
): Promise<StoredFeedbackItem | null> {
  const all = await readFeedbackItemsRaw(kv);
  const idx = all.findIndex((i) => i.id === feedbackId);
  if (idx === -1) return null;
  const updated: StoredFeedbackItem = {
    ...all[idx],
    status: decision,
    declineReason: decision === "declined" ? reason || undefined : undefined,
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kv.put(FEEDBACK_ITEMS_KEY, JSON.stringify(all));
  return updated;
}

export function feedbackToSuggestionItem(item: StoredFeedbackItem): import("../shared/types").SuggestionItem {
  return {
    id: item.id,
    source: "kv",
    issueNumber: 0,
    issueUrl: "",
    title: item.targetName,
    type: "feedback",
    subType: item.subType,
    adminTarget: item.adminTarget,
    privateToAdmins: item.privateToAdmins,
    status: item.status,
    submitterName: item.submitterName,
    submitterId: item.submitterId,
    targetName: item.targetName,
    targetUrl: item.targetUrl,
    notes: item.notes,
    declineReason: item.declineReason,
    kvAttachments: item.attachments,
    upvotes: 0,
    upvoters: [],
    createdAt: item.createdAt,
    updatedAt: item.updatedAt
  };
}

// ─── v1.8.0: Launcher Verified Status KV (`launcher_verified_status`) ────────

export const LAUNCHER_VERIFIED_STATUS_KEY = "launcher_verified_status";
const VALID_LAUNCHER_IDS = new Set<string>(LAUNCHER_GUIDES.map((l) => l.id));

export function isValidLauncherVerifiedStatus(
  raw: unknown
): raw is import("../shared/types").LauncherVerifiedStatus {
  return raw === "untested" || raw === "verified" || raw === "issue";
}

export async function getLauncherVerifiedStatus(
  kv: KVNamespace
): Promise<import("../shared/types").LauncherVerifiedMap> {
  const defaults: import("../shared/types").LauncherVerifiedMap = {};
  for (const l of LAUNCHER_GUIDES) {
    defaults[l.id] = "untested";
  }
  const raw = await kv.get(LAUNCHER_VERIFIED_STATUS_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;
    for (const [k, v] of Object.entries(parsed)) {
      if (VALID_LAUNCHER_IDS.has(k) && isValidLauncherVerifiedStatus(v)) {
        defaults[k] = v;
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export async function updateLauncherVerifiedStatus(
  kv: KVNamespace,
  patch: Record<string, unknown>
): Promise<
  | {
      ok: true;
      statusMap: import("../shared/types").LauncherVerifiedMap;
      changed: Array<{ id: string; status: import("../shared/types").LauncherVerifiedStatus }>;
    }
  | { ok: false; status: number; error: string }
> {
  const entries = Object.entries(patch || {});
  if (entries.length === 0) {
    return { ok: false, status: 400, error: "請提供要更新的啟動器狀態 / Please provide launcher status updates." };
  }
  const current = await getLauncherVerifiedStatus(kv);
  const changed: Array<{ id: string; status: import("../shared/types").LauncherVerifiedStatus }> = [];

  for (const [id, rawVal] of entries) {
    if (!VALID_LAUNCHER_IDS.has(id)) {
      return { ok: false, status: 400, error: `未知的啟動器代號：${id} / Unknown launcher ID: ${id}` };
    }
    if (!isValidLauncherVerifiedStatus(rawVal)) {
      return {
        ok: false,
        status: 400,
        error: `無效的實測狀態（僅支援 untested / verified / issue） / Invalid status for ${id}.`
      };
    }
    if (current[id] !== rawVal) {
      current[id] = rawVal;
      changed.push({ id, status: rawVal });
    }
  }

  if (changed.length > 0) {
    await kv.put(LAUNCHER_VERIFIED_STATUS_KEY, JSON.stringify(current));
  }
  return { ok: true, statusMap: current, changed };
}

// ─── v1.8.0: Cross-Domain One-Time Auth Relay Code (30s strict expiry) ───────

const AUTH_RELAY_PREFIX = "auth:relay:";
export const AUTH_RELAY_TTL_MS = 30_000;

export interface AuthRelayRecord {
  userId: string;
  role: import("../shared/types").UserRole;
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

// ─── v1.8.0 Batch 2: Delete Unbound Feedback Attachment ──────────────────────

export async function deleteFeedbackAttachment(
  kv: KVNamespace,
  attachmentId: string,
  actor: { id: string; isStaff: boolean }
): Promise<{ ok: true; id: string } | { ok: false; status: number; error: string }> {
  const meta = await getFeedbackAttachmentMeta(kv, attachmentId);
  if (!meta) {
    return { ok: false, status: 404, error: "找不到該附件 / Attachment not found." };
  }
  if (!actor.isStaff && meta.ownerUserId !== actor.id) {
    return { ok: false, status: 404, error: "找不到該附件 / Attachment not found." };
  }
  if (meta.feedbackId && !actor.isStaff) {
    return {
      ok: false,
      status: 409,
      error: "附件已隨回報送出，無法移除 / Attachment is already linked to a submitted report."
    };
  }
  await Promise.all([
    kv.delete(`${FEEDBACK_ATT_PREFIX}${meta.id}`),
    kv.delete(`${FEEDBACK_ATTMETA_PREFIX}${meta.id}`)
  ]);
  return { ok: true, id: meta.id };
}

// ─── v1.8.0 Batch 2: Site Content KV (Announcements, Map Link, Collapsible FAQ) ─

export const SITE_CONTENT_KEY = "site_content:v1";

function sanitizeOptionalHttpUrl(raw: unknown): string {
  const s = String(raw || "").trim().slice(0, 500);
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return "";
}

function normalizeAnnouncementTone(raw: unknown): AnnouncementTone {
  return raw === "maintenance" ? "maintenance" : raw === "important" ? "important" : "notice";
}

function sanitizeSiteAnnouncements(raw: unknown): SiteAnnouncementItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SiteAnnouncementItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const textZh = String(obj.textZh || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const textEn = String(obj.textEn || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    if (!textZh && !textEn) continue;
    const rawId = String(obj.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `ann_${i + 1}_${generateRandomHex(4)}`;
    seen.add(id);
    const url = sanitizeOptionalHttpUrl(obj.url);
    out.push({
      id,
      tone: normalizeAnnouncementTone(obj.tone),
      textZh: textZh || textEn,
      textEn: textEn || textZh,
      ...(url ? { url } : {})
    });
  }
  return out;
}

function sanitizeSiteFaqItems(raw: unknown): SiteFaqItem[] {
  if (!Array.isArray(raw)) return [{ ...DEFAULT_BUILTIN_RP_FAQ }];
  const out: SiteFaqItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const questionZh = String(obj.questionZh || "").trim().slice(0, 200);
    const questionEn = String(obj.questionEn || "").trim().slice(0, 200);
    const answerZh = String(obj.answerZh || "").trim().slice(0, 2000);
    const answerEn = String(obj.answerEn || "").trim().slice(0, 2000);
    if (!questionZh && !questionEn) continue;
    const rawId = String(obj.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `faq_${i + 1}_${generateRandomHex(4)}`;
    seen.add(id);
    out.push({
      id,
      questionZh: questionZh || questionEn,
      questionEn: questionEn || questionZh,
      answerZh: answerZh || answerEn,
      answerEn: answerEn || answerZh,
      ...(obj.builtin ? { builtin: true } : {})
    });
  }
  return out;
}

export function normalizeSiteContent(raw: unknown): SiteContentConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_SITE_CONTENT,
      announcements: [],
      mapLink: { ...DEFAULT_SITE_CONTENT.mapLink },
      faqItems: [{ ...DEFAULT_BUILTIN_RP_FAQ }]
    };
  }
  const obj = raw as Record<string, unknown>;
  const mapObj = (obj.mapLink && typeof obj.mapLink === "object" ? obj.mapLink : {}) as Record<string, unknown>;
  return {
    announcementsEnabled: Boolean(obj.announcementsEnabled),
    announcements: sanitizeSiteAnnouncements(obj.announcements),
    mapLink: {
      enabled: Boolean(mapObj.enabled),
      url: sanitizeOptionalHttpUrl(mapObj.url),
      labelZh: String(mapObj.labelZh || "").trim().slice(0, 80),
      labelEn: String(mapObj.labelEn || "").trim().slice(0, 80)
    },
    faqEnabled: obj.faqEnabled === undefined ? true : Boolean(obj.faqEnabled),
    faqItems: obj.faqItems === undefined ? [{ ...DEFAULT_BUILTIN_RP_FAQ }] : sanitizeSiteFaqItems(obj.faqItems)
  };
}

export async function getSiteContent(kv: KVNamespace): Promise<SiteContentConfig> {
  const raw = await kv.get(SITE_CONTENT_KEY);
  if (!raw) return normalizeSiteContent(null);
  try {
    return normalizeSiteContent(JSON.parse(raw));
  } catch {
    return normalizeSiteContent(null);
  }
}

export async function saveSiteContent(
  kv: KVNamespace,
  patch: Partial<SiteContentConfig>
): Promise<SiteContentConfig> {
  const current = await getSiteContent(kv);
  const merged = normalizeSiteContent({
    announcementsEnabled:
      patch.announcementsEnabled !== undefined ? patch.announcementsEnabled : current.announcementsEnabled,
    announcements: patch.announcements !== undefined ? patch.announcements : current.announcements,
    mapLink: patch.mapLink !== undefined ? { ...current.mapLink, ...patch.mapLink } : current.mapLink,
    faqEnabled: patch.faqEnabled !== undefined ? patch.faqEnabled : current.faqEnabled,
    faqItems: patch.faqItems !== undefined ? patch.faqItems : current.faqItems
  });
  await kv.put(SITE_CONTENT_KEY, JSON.stringify(merged));
  return merged;
}





