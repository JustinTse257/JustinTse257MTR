import type { BatchModrinthLookupHit, BatchOperation, PackModItem, PackResourcePackItem } from "../shared/types";
import type { ModJarInspectSuccess, ResourcePackZipInspectSuccess } from "./zipInspect";

export type BatchUploadTouchedField =
  | "jarSide"
  | "jarInstallMode"
  | "rpMode"
  | "isOptional"
  | "optDefault"
  | "optDesc"
  | "asDraft"
  | "draftOwnerOnly"
  | "categoryId";

export interface BatchUploadRow {
  id: string;
  file: File;
  kind: "mod" | "resourcepack";
  inspect: ModJarInspectSuccess | ResourcePackZipInspectSuccess;
  sha512: string;
  // Type-isolated fields
  jarSide: "both" | "client" | "server";
  jarInstallMode: "auto" | "direct";
  rpMode: "auto" | "optional";
  // Common fields
  isOptional: boolean;
  optDefault: boolean;
  optDesc: string;
  asDraft: boolean;
  draftOwnerOnly: boolean;
  categoryId: string;
  touchedFields: Partial<Record<BatchUploadTouchedField, boolean>>;
  // 4-layer collision states
  modrinthMatch?: BatchModrinthLookupHit;
  existingMatch?: {
    source: "pack" | "queue";
    label: string;
    reason: "modId" | "filename" | "sha512";
  };
  duplicateInQueue?: boolean;
  conflictAction: "overwrite" | "skip";
  // Progress
  status: "ready" | "uploading" | "done" | "skipped" | "error";
  statusMsg?: string;
}

export interface BatchUploadDefaults {
  jarSide: "both" | "client" | "server";
  jarInstallMode: "auto" | "direct";
  rpMode: "auto" | "optional";
  isOptional: boolean;
  optDefault: boolean;
  optDesc: string;
  asDraft: boolean;
  draftOwnerOnly: boolean;
  categoryId: string;
}

/**
 * Applies batch defaults to the upload queue with strict type isolation:
 * - `.jar` fields (`jarSide`, `jarInstallMode`) apply ONLY to `kind === "mod"`
 * - `.zip` fields (`rpMode`) apply ONLY to `kind === "resourcepack"`
 * - Common fields apply to both kinds
 * - By default, rows with manually overridden (`touchedFields`) values are preserved unless `forceOverwrite === true`.
 */
export function applyBatchDefaultsToQueue(
  rows: BatchUploadRow[],
  defaults: BatchUploadDefaults,
  forceOverwrite: boolean
): BatchUploadRow[] {
  return rows.map((row) => {
    if (row.status === "done" || row.status === "uploading") return row;
    const next: BatchUploadRow = { ...row, touchedFields: { ...row.touchedFields } };
    const shouldApply = (field: BatchUploadTouchedField) =>
      forceOverwrite || !row.touchedFields[field];

    if (row.kind === "mod") {
      if (shouldApply("jarSide")) next.jarSide = defaults.jarSide;
      if (shouldApply("jarInstallMode")) next.jarInstallMode = defaults.jarInstallMode;
      if (forceOverwrite) {
        delete next.touchedFields.jarSide;
        delete next.touchedFields.jarInstallMode;
      }
    } else {
      if (shouldApply("rpMode")) next.rpMode = defaults.rpMode;
      if (forceOverwrite) {
        delete next.touchedFields.rpMode;
      }
    }

    if (shouldApply("isOptional")) next.isOptional = defaults.isOptional;
    if (shouldApply("optDefault")) next.optDefault = defaults.optDefault;
    if (shouldApply("optDesc")) next.optDesc = defaults.optDesc;
    if (shouldApply("asDraft")) next.asDraft = defaults.asDraft;
    if (shouldApply("draftOwnerOnly")) next.draftOwnerOnly = defaults.draftOwnerOnly;
    if (shouldApply("categoryId")) next.categoryId = defaults.categoryId;

    if (forceOverwrite) {
      delete next.touchedFields.isOptional;
      delete next.touchedFields.optDefault;
      delete next.touchedFields.optDesc;
      delete next.touchedFields.asDraft;
      delete next.touchedFields.draftOwnerOnly;
      delete next.touchedFields.categoryId;
    }

    return next;
  });
}

function normStr(s: string | undefined): string {
  return (s || "").trim().toLowerCase();
}

/**
 * Computes Layer 2 (existing pack / publish queue collisions) and Layer 3 (internal queue duplicate Mod IDs).
 */
export function analyzeQueueCollisions(
  rows: BatchUploadRow[],
  existingMods: PackModItem[],
  existingRps: PackResourcePackItem[],
  publishQueue: BatchOperation[]
): { rows: BatchUploadRow[]; hasInternalDuplicates: boolean } {
  // Count non-skipped mod IDs inside the batch upload queue
  const modIdCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "done" || row.status === "skipped" || row.conflictAction === "skip") continue;
    if (row.kind === "mod" && row.inspect.kind === "mod") {
      const modId = normStr(row.inspect.modId);
      if (modId) modIdCounts.set(modId, (modIdCounts.get(modId) || 0) + 1);
    }
  }

  let hasInternalDuplicates = false;

  const updated = rows.map((row) => {
    const sha = normStr(row.sha512);
    const fname = normStr(row.file.name);
    const modId = row.inspect.kind === "mod" ? normStr(row.inspect.modId) : "";

    let existingMatch: BatchUploadRow["existingMatch"];

    // 1. Check existing pack inventory
    if (row.kind === "mod") {
      for (const m of existingMods) {
        if (sha && m.hashFormat?.toLowerCase() === "sha512" && normStr(m.hash) === sha) {
          existingMatch = { source: "pack", label: m.name, reason: "sha512" };
          break;
        }
        if (fname && normStr(m.filename) === fname) {
          existingMatch = { source: "pack", label: m.name, reason: "filename" };
          break;
        }
        if (modId && (normStr(m.slug) === modId || normStr(m.name).replace(/\s+/g, "") === modId.replace(/[-_]/g, ""))) {
          existingMatch = { source: "pack", label: m.name, reason: "modId" };
          break;
        }
      }
    } else {
      for (const rp of existingRps) {
        if (sha && rp.hashFormat?.toLowerCase() === "sha512" && normStr(rp.hash) === sha) {
          existingMatch = { source: "pack", label: rp.name, reason: "sha512" };
          break;
        }
        if (fname && normStr(rp.filename) === fname) {
          existingMatch = { source: "pack", label: rp.name, reason: "filename" };
          break;
        }
      }
    }

    // 2. Check pending publish queue operations
    if (!existingMatch) {
      for (const op of publishQueue) {
        if ("name" in op && typeof op.name === "string" && op.name) {
          const opName = normStr(op.name);
          const opUrl = "url" in op && typeof op.url === "string" ? normStr(op.url) : "";
          if (fname && opUrl && opUrl.endsWith(`/${fname}`)) {
            existingMatch = { source: "queue", label: op.name, reason: "filename" };
            break;
          }
          if (modId && opName.replace(/[\s_-]+/g, "") === modId.replace(/[\s_-]+/g, "")) {
            existingMatch = { source: "queue", label: op.name, reason: "modId" };
            break;
          }
        }
      }
    }

    const isActive = row.status !== "done" && row.status !== "skipped" && row.conflictAction !== "skip";
    const duplicateInQueue = Boolean(isActive && modId && (modIdCounts.get(modId) || 0) > 1);
    if (duplicateInQueue) hasInternalDuplicates = true;

    return {
      ...row,
      existingMatch,
      duplicateInQueue
    };
  });

  return { rows: updated, hasInternalDuplicates };
}
