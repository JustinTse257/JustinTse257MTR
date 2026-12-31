import type { ItemDescriptionOverride } from "../types";
import { kvPutWithRetry } from "./shared";

const DESCRIPTIONS_KEY = "pack:descriptions:v1";
const SAFE_PACK_ITEM_PATH_RE = /^(mods|config\/paxi\/resourcepacks|resourcepacks)\/[^/\\]+$/;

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
  | { ok: true; skipped?: boolean; changed?: boolean; map: Record<string, ItemDescriptionOverride> }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = String(itemPath || "").trim();
  if (!SAFE_PACK_ITEM_PATH_RE.test(cleanPath) || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }
  const zh = typeof zhRaw === "string" ? zhRaw.trim().slice(0, 200) : "";
  const en = typeof enRaw === "string" ? enRaw.trim().slice(0, 200) : "";

  const current = await getCustomDescriptions(kv);
  const existing = current[cleanPath];
  // Backfill mode: NEVER overwrite ANY existing KV description (neither manual nor existing ai)
  if (options?.onlyIfMissing && existing && (existing.zh?.trim() || existing.en?.trim())) {
    return { ok: true, skipped: true, changed: false, map: current };
  }
  // Never overwrite an admin's manual description when running AI generation/regeneration
  if (options?.onlyIfNotManual && existing && (existing.source ?? "manual") === "manual" && (existing.zh || existing.en)) {
    return { ok: true, skipped: true, changed: false, map: current };
  }

  if (!zh && !en) {
    if (!existing) {
      return { ok: true, skipped: false, changed: false, map: current };
    }
    delete current[cleanPath];
  } else {
    const nextSource = options?.source || "manual";
    const nextZh = zh || undefined;
    const nextEn = en || undefined;
    if (
      existing &&
      (existing.zh || undefined) === nextZh &&
      (existing.en || undefined) === nextEn &&
      (existing.source ?? "manual") === nextSource
    ) {
      return { ok: true, skipped: false, changed: false, map: current };
    }
    current[cleanPath] = {
      zh: nextZh,
      en: nextEn,
      source: nextSource,
      updatedAt: new Date().toISOString()
    };
  }
  await kvPutWithRetry(kv, DESCRIPTIONS_KEY, JSON.stringify(current));
  return { ok: true, skipped: false, changed: true, map: current };
}

export interface BatchCustomDescriptionEntry {
  path: string;
  zh?: string;
  en?: string;
}

export interface BatchCustomDescriptionItemResult {
  path: string;
  status: "saved" | "skipped" | "invalid";
  error?: string;
}

/**
 * Merges multiple bilingual description updates in memory and performs at most ONE KV PUT
 * against `pack:descriptions:v1` (skipping the write entirely when nothing changed).
 */
export async function batchSetCustomDescriptions(
  kv: KVNamespace,
  entries: BatchCustomDescriptionEntry[],
  options?: { source?: "manual" | "ai"; onlyIfNotManual?: boolean; onlyIfMissing?: boolean }
): Promise<{
  ok: true;
  written: boolean;
  savedCount: number;
  skippedCount: number;
  invalidCount: number;
  results: BatchCustomDescriptionItemResult[];
  map: Record<string, ItemDescriptionOverride>;
}> {
  const current = await getCustomDescriptions(kv);
  const results: BatchCustomDescriptionItemResult[] = [];
  let savedCount = 0;
  let skippedCount = 0;
  let invalidCount = 0;
  let dirty = false;
  const now = new Date().toISOString();
  const nextSource = options?.source || "manual";

  for (const entry of entries) {
    const cleanPath = String(entry.path || "").trim();
    if (!SAFE_PACK_ITEM_PATH_RE.test(cleanPath) || cleanPath.includes("..")) {
      invalidCount += 1;
      results.push({ path: cleanPath, status: "invalid", error: "無效的項目路徑 / Invalid item path." });
      continue;
    }
    const zh = typeof entry.zh === "string" ? entry.zh.trim().slice(0, 200) : "";
    const en = typeof entry.en === "string" ? entry.en.trim().slice(0, 200) : "";
    const existing = current[cleanPath];

    if (options?.onlyIfMissing && existing && (existing.zh?.trim() || existing.en?.trim())) {
      skippedCount += 1;
      results.push({ path: cleanPath, status: "skipped" });
      continue;
    }
    if (options?.onlyIfNotManual && existing && (existing.source ?? "manual") === "manual" && (existing.zh || existing.en)) {
      skippedCount += 1;
      results.push({ path: cleanPath, status: "skipped" });
      continue;
    }

    if (!zh && !en) {
      if (!existing) {
        skippedCount += 1;
        results.push({ path: cleanPath, status: "skipped" });
        continue;
      }
      delete current[cleanPath];
      dirty = true;
      savedCount += 1;
      results.push({ path: cleanPath, status: "saved" });
    } else {
      const nextZh = zh || undefined;
      const nextEn = en || undefined;
      if (
        existing &&
        (existing.zh || undefined) === nextZh &&
        (existing.en || undefined) === nextEn &&
        (existing.source ?? "manual") === nextSource
      ) {
        skippedCount += 1;
        results.push({ path: cleanPath, status: "skipped" });
        continue;
      }
      current[cleanPath] = {
        zh: nextZh,
        en: nextEn,
        source: nextSource,
        updatedAt: now
      };
      dirty = true;
      savedCount += 1;
      results.push({ path: cleanPath, status: "saved" });
    }
  }

  if (dirty) {
    await kvPutWithRetry(kv, DESCRIPTIONS_KEY, JSON.stringify(current));
  }

  return {
    ok: true,
    written: dirty,
    savedCount,
    skippedCount,
    invalidCount,
    results,
    map: current
  };
}

const CUSTOM_SCAN_DISMISSED_KEY = "admin:custom_scan_dismissed:v1";

export async function getDismissedCustomScans(
  kv: KVNamespace
): Promise<Record<string, import("../../shared/types").DismissedCustomScanRecord>> {
  const raw = await kv.get(CUSTOM_SCAN_DISMISSED_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, import("../../shared/types").DismissedCustomScanRecord>;
  } catch {
    return {};
  }
}

export async function listDismissedCustomScans(
  kv: KVNamespace
): Promise<import("../../shared/types").DismissedCustomScanRecord[]> {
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
  | { ok: true; record: import("../../shared/types").DismissedCustomScanRecord; dismissed: import("../../shared/types").DismissedCustomScanRecord[] }
  | { ok: false; status: number; error: string }
> {
  const cleanPath = String(input.path || "").trim();
  if (!SAFE_PACK_ITEM_PATH_RE.test(cleanPath) || cleanPath.includes("..")) {
    return { ok: false, status: 400, error: "無效的項目路徑 / Invalid item path." };
  }
  const map = await getDismissedCustomScans(kv);
  const inferredKind: "mod" | "resourcepack" =
    input.kind === "resourcepack" || !cleanPath.startsWith("mods/") ? "resourcepack" : "mod";
  const nextName = String(input.name || cleanPath.split("/").pop() || cleanPath).trim().slice(0, 140);
  const nextReason = input.reason ? String(input.reason).trim().slice(0, 200) : undefined;
  const existing = map[cleanPath];
  if (
    existing &&
    existing.name === nextName &&
    existing.kind === inferredKind &&
    (existing.reason || undefined) === nextReason
  ) {
    const dismissed = Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
    return { ok: true, record: existing, dismissed };
  }
  const record: import("../../shared/types").DismissedCustomScanRecord = {
    path: cleanPath,
    name: nextName,
    kind: inferredKind,
    reason: nextReason,
    dismissedBy: input.dismissedBy,
    dismissedAt: new Date().toISOString()
  };
  map[cleanPath] = record;
  await kvPutWithRetry(kv, CUSTOM_SCAN_DISMISSED_KEY, JSON.stringify(map));
  const dismissed = Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
  return { ok: true, record, dismissed };
}

export async function restoreCustomScan(
  kv: KVNamespace,
  itemPath: string
): Promise<
  | { ok: true; restored: boolean; dismissed: import("../../shared/types").DismissedCustomScanRecord[] }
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
    await kvPutWithRetry(kv, CUSTOM_SCAN_DISMISSED_KEY, JSON.stringify(map));
  }
  const dismissed = Object.values(map).sort((a, b) => (b.dismissedAt || "").localeCompare(a.dismissedAt || ""));
  return { ok: true, restored: existed, dismissed };
}
