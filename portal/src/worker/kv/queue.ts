import { kvPutWithRetry, putKvWithTtl } from "./shared";

// ─── v1.8.0: Per-Admin Cross-Device Pending Publish Queue (Isolated from Drafts) ─

const PENDING_QUEUE_PREFIX = "pending_queue:";
export const MAX_PENDING_QUEUE_ITEMS = 100;

export interface PendingQueueRecord {
  operations: import("../../shared/types").BatchOperation[];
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
      ? (parsed.operations as import("../../shared/types").BatchOperation[]).slice(0, MAX_PENDING_QUEUE_ITEMS)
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
  operations: import("../../shared/types").BatchOperation[]
): Promise<PendingQueueRecord> {
  const key = `${PENDING_QUEUE_PREFIX}${sanitizeQueueUserId(userId)}`;
  const sliced = operations.slice(0, MAX_PENDING_QUEUE_ITEMS);
  const existing = await getPendingQueue(kv, userId);
  if (JSON.stringify(existing.operations) === JSON.stringify(sliced)) {
    return existing;
  }
  const record: PendingQueueRecord = {
    operations: sliced,
    updatedAt: new Date().toISOString()
  };
  await kvPutWithRetry(kv, key, JSON.stringify(record));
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
  operations: import("../../shared/types").BatchOperation[];
  silentPublic: boolean;
  hiddenUntilUnlocked: boolean;
  lockedSections: import("../../shared/types").VisibilitySectionKey[];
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
