import { kvPutWithRetry } from "./shared";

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
    actorRole: import("../../shared/types").UserRole;
    action: string;
    summaryZh: string;
    summaryEn: string;
    details?: Record<string, unknown>;
    ownerOnly?: boolean;
    silent?: boolean;
  }
): Promise<import("../../shared/types").AuditLogEntry> {
  const now = new Date().toISOString();
  const entry: import("../../shared/types").AuditLogEntry = {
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

  let existing: import("../../shared/types").AuditLogEntry[] = [];
  const raw = await kv.get(AUDIT_LOGS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed as import("../../shared/types").AuditLogEntry[];
    } catch {
      existing = [];
    }
  }

  existing.unshift(entry);
  if (existing.length > MAX_AUDIT_LOGS) {
    existing = existing.slice(0, MAX_AUDIT_LOGS);
  }
  await kvPutWithRetry(kv, AUDIT_LOGS_KEY, JSON.stringify(existing));
  return entry;
}

export async function listAuditLogs(
  kv: KVNamespace,
  offset = 0,
  limit = 20,
  options?: { includeOwnerOnly?: boolean }
): Promise<import("../../shared/types").AuditLogPageResponse> {
  const safeOffset = Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0));
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 20)));
  const raw = await kv.get(AUDIT_LOGS_KEY);
  let all: import("../../shared/types").AuditLogEntry[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) all = parsed as import("../../shared/types").AuditLogEntry[];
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
