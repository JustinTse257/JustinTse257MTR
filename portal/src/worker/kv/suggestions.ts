import { generateRandomHex } from "../crypto";
import { kvPutWithRetry } from "./shared";

// ─── 7-Day Soft-Delete Trash Bin (Suggestions & Temp Attachments) ───────────

export const TRASH_RETENTION_DAYS = 7;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const SUGGESTION_TRASH_KEY = "admin:suggestion_trash:v1";

async function readTrashMap(
  kv: KVNamespace
): Promise<Record<string, import("../../shared/types").TrashedSuggestionRecord>> {
  const raw = await kv.get(SUGGESTION_TRASH_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, import("../../shared/types").TrashedSuggestionRecord>;
  } catch {
    return {};
  }
}

export async function listTrashedSuggestions(
  kv: KVNamespace
): Promise<import("../../shared/types").TrashedSuggestionRecord[]> {
  const map = await readTrashMap(kv);
  return Object.values(map).sort((a, b) => (b.trashedAt || "").localeCompare(a.trashedAt || ""));
}

export async function getTrashedSuggestion(
  kv: KVNamespace,
  issueNumber: number
): Promise<import("../../shared/types").TrashedSuggestionRecord | null> {
  const map = await readTrashMap(kv);
  return map[String(issueNumber)] || null;
}

export async function upsertTrashedSuggestion(
  kv: KVNamespace,
  input: Omit<import("../../shared/types").TrashedSuggestionRecord, "trashedAt" | "expiresAt"> & {
    trashedAt?: string;
    expiresAt?: string;
  }
): Promise<import("../../shared/types").TrashedSuggestionRecord> {
  const nowMs = input.trashedAt ? Date.parse(input.trashedAt) : Date.now();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const trashedAt = new Date(safeNowMs).toISOString();
  const expiresAt = input.expiresAt || new Date(safeNowMs + TRASH_RETENTION_MS).toISOString();
  const record: import("../../shared/types").TrashedSuggestionRecord = {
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
  await kvPutWithRetry(kv, SUGGESTION_TRASH_KEY, JSON.stringify(map));
  return record;
}

export async function removeTrashedSuggestion(
  kv: KVNamespace,
  issueNumber: number
): Promise<import("../../shared/types").TrashedSuggestionRecord | null> {
  const map = await readTrashMap(kv);
  const key = String(issueNumber);
  const existing = map[key] || null;
  if (existing) {
    delete map[key];
    await kvPutWithRetry(kv, SUGGESTION_TRASH_KEY, JSON.stringify(map));
  }
  return existing;
}

/**
 * Removes multiple trashed suggestions in a single KV PUT (skips write if none existed).
 */
export async function removeTrashedSuggestionsBatch(
  kv: KVNamespace,
  issueNumbers: number[]
): Promise<number> {
  if (!Array.isArray(issueNumbers) || issueNumbers.length === 0) return 0;
  const map = await readTrashMap(kv);
  let removed = 0;
  for (const num of issueNumbers) {
    const key = String(num);
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      delete map[key];
      removed += 1;
    }
  }
  if (removed > 0) {
    await kvPutWithRetry(kv, SUGGESTION_TRASH_KEY, JSON.stringify(map));
  }
  return removed;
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
  await kvPutWithRetry(kv, kvKey, String(nextUsed), { expirationTtl: 48 * 60 * 60 });
  return {
    allowed: true,
    used: nextUsed,
    limit: maxPerDay,
    remaining: Math.max(0, maxPerDay - nextUsed),
    dateKey
  };
}

// ─── v1.8.0: Suggestions Board Tab 4 (Feedback / Bug / Admin Request) & KV Attachments ─

const FEEDBACK_ITEMS_KEY = "feedback:items:v1";
const FEEDBACK_ATT_PREFIX = "feedback:att:";
const FEEDBACK_ATTMETA_PREFIX = "feedback:attmeta:";
const MAX_FEEDBACK_ITEMS = 500;
export const MAX_FEEDBACK_ATTACHMENTS_PER_ITEM = 3;
export const MAX_FEEDBACK_WEBP_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_FEEDBACK_OTHER_BYTES = 15 * 1024 * 1024; // 15 MB

export const VALID_FEEDBACK_SUBTYPES = new Set<import("../../shared/types").FeedbackSubType>([
  "server_bug",
  "web_bug",
  "installer_bug",
  "feature",
  "admin_request",
  "other"
]);

export const VALID_ADMIN_REQUEST_TARGETS = new Set<import("../../shared/types").AdminRequestTarget>([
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
  subType: import("../../shared/types").FeedbackSubType;
  adminTarget?: import("../../shared/types").AdminRequestTarget;
  privateToAdmins: boolean;
  status: import("../../shared/types").SuggestionStatus;
  submitterId: string;
  submitterName: string;
  targetName: string;
  targetUrl?: string;
  notes?: string;
  declineReason?: string;
  attachments: import("../../shared/types").FeedbackAttachmentMeta[];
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
    kvPutWithRetry(kv, `${FEEDBACK_ATT_PREFIX}${id}`, input.data),
    kvPutWithRetry(kv, `${FEEDBACK_ATTMETA_PREFIX}${id}`, JSON.stringify(meta))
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
    subType: import("../../shared/types").FeedbackSubType;
    adminTarget?: import("../../shared/types").AdminRequestTarget;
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
    kvPutWithRetry(kv, FEEDBACK_ITEMS_KEY, JSON.stringify(all)),
    ...verifiedMetas.map((m) =>
      kvPutWithRetry(
        kv,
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
  decision: Exclude<import("../../shared/types").SuggestionStatus, "pending">,
  reason?: string
): Promise<StoredFeedbackItem | null> {
  const all = await readFeedbackItemsRaw(kv);
  const idx = all.findIndex((i) => i.id === feedbackId);
  if (idx === -1) return null;
  const cur = all[idx];
  const nextDeclineReason = decision === "declined" ? reason || undefined : undefined;
  if (cur.status === decision && (cur.declineReason || undefined) === nextDeclineReason) {
    return cur;
  }
  const updated: StoredFeedbackItem = {
    ...cur,
    status: decision,
    declineReason: nextDeclineReason,
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kvPutWithRetry(kv, FEEDBACK_ITEMS_KEY, JSON.stringify(all));
  return updated;
}

export function feedbackToSuggestionItem(item: StoredFeedbackItem): import("../../shared/types").SuggestionItem {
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
