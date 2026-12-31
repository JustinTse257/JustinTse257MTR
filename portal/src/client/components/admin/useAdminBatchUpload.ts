import { useMemo, useRef, useState } from "react";
import type { BatchOperation, Lang, PackCategory, PackInventory } from "../../../shared/types";
import { formatUnsupOptionDescription } from "../../../shared/mtr3";
import { api } from "../../api";
import {
  analyzeQueueCollisions,
  applyBatchDefaultsToQueue,
  type BatchUploadDefaults,
  type BatchUploadRow,
  type BatchUploadTouchedField
} from "../../batchUploadHelpers";
import {
  inspectModJar,
  inspectResourcePackZip,
  suggestModCategoryId,
  type ModJarInspectSuccess,
  type ResourcePackZipInspectSuccess
} from "../../zipInspect";
import { computeFileSha512, detectModrinthSide } from "./adminHelpers";
import type { ExternalPrefillPayload, ModSide, PendingUploadCheck, RpMode } from "./adminTypes";

export interface UseAdminBatchUploadArgs {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  isPreviewing: boolean;
  pack: PackInventory | null;
  packCategories: PackCategory[];
  queue: BatchOperation[];
  pushQueue: (ops: BatchOperation[]) => void;
  onPrefillExternal: (prefill: ExternalPrefillPayload) => void;
  onReloadDrafts: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminBatchUpload({
  lang,
  isOwner,
  isOffline,
  isPreviewing,
  pack,
  packCategories,
  queue,
  pushQueue,
  onPrefillExternal,
  onReloadDrafts,
  onToast
}: UseAdminBatchUploadArgs) {
  const [batchUploadRows, setBatchUploadRows] = useState<BatchUploadRow[]>([]);
  const [batchUploadParsing, setBatchUploadParsing] = useState(false);
  const [batchUploadRunning, setBatchUploadRunning] = useState(false);
  const [batchForceOverwrite, setBatchForceOverwrite] = useState(false);
  const [batchDefaults, setBatchDefaults] = useState<BatchUploadDefaults>({
    jarSide: "client",
    jarInstallMode: "auto",
    rpMode: "auto",
    isOptional: false,
    optDefault: true,
    optDesc: "",
    asDraft: false,
    draftOwnerOnly: false,
    categoryId: ""
  });
  const [batchUploadError, setBatchUploadError] = useState("");
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);

  // Single-file fallback upload state
  const [zipMode, setZipMode] = useState<RpMode>("auto");
  const [zipOptional, setZipOptional] = useState(false);
  const [jarSide, setJarSide] = useState<ModSide>("both");
  const [jarOptional, setJarOptional] = useState(false);
  const [uploadOptDefault, setUploadOptDefault] = useState(true);
  const [uploadOptDesc, setUploadOptDesc] = useState("");
  const [uploadAsDraft, setUploadAsDraft] = useState(false);
  const [uploadDraftOwnerOnly, setUploadDraftOwnerOnly] = useState(false);
  const [uploadingZip, setUploadingZip] = useState(false);
  const [checkingUploadHash, setCheckingUploadHash] = useState(false);
  const [pendingUploadCheck, setPendingUploadCheck] = useState<PendingUploadCheck | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // File.slice() ZIP/JAR inspect preview state (Entries ① & ②)
  const [uploadInspect, setUploadInspect] = useState<
    ModJarInspectSuccess | ResourcePackZipInspectSuccess | null
  >(null);
  const [uploadInspectError, setUploadInspectError] = useState("");

  const uploadLocalFileToDraft = async (file: File, inspectedName?: string) => {
    const lower = file.name.toLowerCase();
    const isJar = lower.endsWith(".jar");
    setUploadingZip(true);
    try {
      const uploaded = await api.adminUploadDraftFile(file);
      const displayName = inspectedName?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
      await api.adminCreateDraft({
        kind: isJar ? "mod" : "resourcepack",
        name: displayName,
        sourceType: "upload",
        url: uploaded.downloadUrl,
        side: isJar ? jarSide : undefined,
        rpMode: !isJar ? zipMode : undefined,
        optionDefault: uploadOptDefault,
        optionDescription: uploadOptDesc.trim() || undefined,
        attachmentAssetId: uploaded.assetId,
        attachmentAssetName: uploaded.assetName,
        attachmentReleaseTag: uploaded.releaseTag,
        ownerOnly: isOwner ? uploadDraftOwnerOnly : false
      });
      setPendingUploadCheck(null);
      onToast(
        lang === "zh"
          ? `檔案已暫存至 suggestion-uploads 並加入未決定草稿區（不會進入待發佈隊列）`
          : "File staged to suggestion-uploads and saved as an undecided draft",
        "ok"
      );
      void onReloadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Draft upload failed", "err");
    } finally {
      setUploadingZip(false);
    }
  };

  // ─── v1.6.0: Multi-file Batch Upload Queue & 4-Layer Collision Detection ───
  const batchCollision = useMemo(
    () =>
      analyzeQueueCollisions(
        batchUploadRows,
        pack?.mods || [],
        pack?.resourcePacks || [],
        queue
      ),
    [batchUploadRows, pack?.mods, pack?.resourcePacks, queue]
  );
  const resolvedBatchRows = batchCollision.rows;
  const batchHasInternalDuplicates = batchCollision.hasInternalDuplicates;

  const handleBatchSelectFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBatchUploadError("");
    setBatchUploadParsing(true);
    const files = Array.from(fileList);
    const parsedRows: BatchUploadRow[] = [];
    const errors: string[] = [];

    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        const isJar = lower.endsWith(".jar");
        const isZip = lower.endsWith(".zip");
        if (!isJar && !isZip) {
          errors.push(
            lang === "zh"
              ? `${file.name}：僅支援 .jar 或 .zip 檔案`
              : `${file.name}: Only .jar or .zip files are supported`
          );
          continue;
        }
        const inspected = isJar
          ? await inspectModJar(file, file.name)
          : await inspectResourcePackZip(file, file.name);
        if (!inspected.ok) {
          errors.push(`${file.name}：${lang === "zh" ? inspected.errorZh : inspected.errorEn}`);
          continue;
        }
        let sha512 = "";
        if (!inspected.exceedsDirectLimit) {
          try {
            sha512 = await computeFileSha512(file);
          } catch {
            sha512 = "";
          }
        }
        const autoCat = inspected.suggestedCategoryId || batchDefaults.categoryId || "";
        const validAutoCat = packCategories.some((c) => c.id === autoCat) ? autoCat : "";
        const defaultJarSide: ModSide =
          inspected.kind === "mod" && inspected.environment === "client"
            ? "client"
            : inspected.kind === "mod" && inspected.environment === "server"
              ? "server"
              : batchDefaults.jarSide;

        parsedRows.push({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          kind: inspected.kind,
          inspect: inspected,
          sha512,
          jarSide: defaultJarSide,
          jarInstallMode: batchDefaults.jarInstallMode,
          rpMode: batchDefaults.rpMode,
          isOptional: batchDefaults.isOptional,
          optDefault: batchDefaults.optDefault,
          optDesc: batchDefaults.optDesc,
          asDraft: batchDefaults.asDraft,
          draftOwnerOnly: isOwner ? batchDefaults.draftOwnerOnly : false,
          categoryId: validAutoCat,
          touchedFields: {},
          conflictAction: "overwrite",
          status: "ready"
        });
      }

      // Layer 1: Batch SHA-512 reverse lookup via official Modrinth POST /v2/version_files
      const hashes = parsedRows
        .map((r) => r.sha512)
        .filter((h) => /^[a-f0-9]{128}$/.test(h));
      if (hashes.length > 0 && !isOffline && !isPreviewing) {
        try {
          const mrRes = await api.adminModrinthLookupBatch(hashes);
          const matches = mrRes.matches || {};
          for (const row of parsedRows) {
            const hit = row.sha512 ? matches[row.sha512.toLowerCase()] : undefined;
            if (hit) {
              row.modrinthMatch = hit;
              // Enrich suggested category with Modrinth categories if still empty
              if (!row.categoryId && row.kind === "mod" && row.inspect.kind === "mod") {
                const enriched = suggestModCategoryId({
                  modId: row.inspect.modId,
                  name: row.inspect.name,
                  environment: row.inspect.environment,
                  dependsKeys: row.inspect.dependsKeys,
                  modMenuBadges: row.inspect.modMenuBadges,
                  modrinthCategories: hit.categories
                });
                if (enriched && packCategories.some((c) => c.id === enriched)) {
                  row.categoryId = enriched;
                }
              }
            }
          }
        } catch {
          // Non-fatal; allow admin to proceed with manual review
        }
      }

      if (errors.length > 0) {
        setBatchUploadError(errors.join("；"));
      }
      if (parsedRows.length > 0) {
        setBatchUploadRows((prev) => [...prev, ...parsedRows]);
        onToast(
          lang === "zh"
            ? `已解析 ${parsedRows.length} 個檔案並加入待上傳隊列（尚未開始上傳）`
            : `Parsed ${parsedRows.length} file(s) into the upload queue (not uploaded yet)`,
          "ok"
        );
      }
    } finally {
      setBatchUploadParsing(false);
      if (batchFileInputRef.current) batchFileInputRef.current.value = "";
    }
  };

  const patchBatchRow = (
    rowId: string,
    patch: Partial<BatchUploadRow>,
    touchedField?: BatchUploadTouchedField
  ) => {
    setBatchUploadRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        return {
          ...row,
          ...patch,
          touchedFields: touchedField
            ? { ...row.touchedFields, [touchedField]: true }
            : row.touchedFields
        };
      })
    );
  };

  const removeBatchRow = (rowId: string) => {
    setBatchUploadRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleApplyBatchDefaults = () => {
    setBatchUploadRows((prev) =>
      applyBatchDefaultsToQueue(prev, batchDefaults, batchForceOverwrite)
    );
    onToast(
      lang === "zh"
        ? batchForceOverwrite
          ? "已強制套用批次預設（類型隔離）至全部待上傳項目"
          : "已套用批次預設（類型隔離，保留已手動微調行）"
        : batchForceOverwrite
          ? "Force-applied type-isolated defaults to all queued files"
          : "Applied type-isolated defaults (manual overrides preserved)",
      "ok"
    );
  };

  const handleUseOfficialModrinthSource = (row: BatchUploadRow) => {
    const hit = row.modrinthMatch;
    if (!hit) return;
    const catPayload = row.categoryId ? { categoryId: row.categoryId } : {};
    if (row.kind === "mod") {
      const side = row.jarSide;
      const opt =
        side !== "server" && row.isOptional
          ? {
              optional: true,
              optional_default: row.optDefault,
              optional_description: formatUnsupOptionDescription({
                kind: "mod",
                baseDescription: row.optDesc.trim() || hit.projectTitle
              })
            }
          : {};
      pushQueue([
        {
          op: "modrinth_add",
          url: hit.pageUrl,
          side,
          meta_folder: "mods",
          name: hit.projectTitle,
          ...opt,
          ...catPayload
        }
      ]);
    } else {
      const rpOpt = row.isOptional
        ? {
            optional: true as const,
            optional_default: row.optDefault,
            optional_description: formatUnsupOptionDescription({
              kind: "resourcepack",
              rpMode: row.rpMode,
              baseDescription: row.optDesc.trim() || hit.projectTitle
            })
          }
        : {};
      pushQueue([
        {
          op: "modrinth_add",
          url: hit.pageUrl,
          meta_folder: row.rpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          name: hit.projectTitle,
          ...rpOpt,
          ...catPayload
        }
      ]);
    }
    removeBatchRow(row.id);
  };

  const handleStartBatchUpload = async () => {
    if (isOffline || isPreviewing || batchUploadRunning) return;
    if (batchHasInternalDuplicates) {
      onToast(
        lang === "zh"
          ? "隊列內存在重複 Mod ID，請先移除或改為跳過後再開始上傳"
          : "Duplicate Mod IDs detected inside upload queue — resolve before uploading.",
        "err"
      );
      return;
    }

    const targets = resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error");
    if (targets.length === 0) return;

    setBatchUploadRunning(true);
    let successCount = 0;
    const succeededIds = new Set<string>();
    const pendingDraftEntries: Array<{
      rowId: string;
      payload: Parameters<typeof api.adminCreateDraftsBatch>[0][number];
    }> = [];
    const pendingQueueOps: BatchOperation[] = [];
    try {
      for (const row of targets) {
        if (row.conflictAction === "skip") {
          patchBatchRow(row.id, {
            status: "skipped",
            statusMsg: lang === "zh" ? "已略過" : "Skipped"
          });
          continue;
        }
        if (row.inspect.exceedsDirectLimit) {
          patchBatchRow(row.id, {
            status: "error",
            statusMsg:
              lang === "zh"
                ? "超過 95 MB 直傳上限，請改用「外部連結／大檔拉取」分頁"
                : "Exceeds 95 MB limit — use External URL / Large File Import"
          });
          continue;
        }

        patchBatchRow(row.id, {
          status: "uploading",
          statusMsg: lang === "zh" ? "串流上傳中…" : "Uploading…"
        });

        try {
          if (row.asDraft) {
            const uploaded = await api.adminUploadDraftFile(row.file);
            pendingDraftEntries.push({
              rowId: row.id,
              payload: {
                kind: row.kind,
                name: row.inspect.name,
                sourceType: "upload",
                url: uploaded.downloadUrl,
                side: row.kind === "mod" ? row.jarSide : undefined,
                rpMode: row.kind === "resourcepack" ? row.rpMode : undefined,
                optionDefault: row.optDefault,
                optionDescription: row.optDesc.trim() || undefined,
                attachmentAssetId: uploaded.assetId,
                attachmentAssetName: uploaded.assetName,
                attachmentReleaseTag: uploaded.releaseTag,
                ownerOnly: isOwner ? row.draftOwnerOnly : false
              }
            });
          } else {
            const uploaded = await api.adminUploadRelease(row.file);
            const displayName = row.inspect.name?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
            const optDescClean = row.optDesc.trim();
            const catPayload = row.categoryId ? { categoryId: row.categoryId } : {};
            const op: BatchOperation =
              row.kind === "mod"
                ? {
                    op: "url_add_mod",
                    url: uploaded.downloadUrl,
                    side: row.jarSide,
                    name: displayName,
                    ...catPayload,
                    ...(row.jarSide !== "server" && row.isOptional
                      ? {
                          optional: true,
                          optional_default: row.optDefault,
                          optional_description: formatUnsupOptionDescription({
                            kind: "mod",
                            baseDescription: optDescClean || displayName
                          })
                        }
                      : {})
                  }
                : row.rpMode === "auto"
                  ? {
                      op: "url_add_rp_auto",
                      url: uploaded.downloadUrl,
                      name: displayName,
                      ...catPayload,
                      ...(row.isOptional
                        ? {
                            optional: true as const,
                            optional_default: row.optDefault,
                            optional_description: formatUnsupOptionDescription({
                              kind: "resourcepack",
                              rpMode: "auto",
                              baseDescription: optDescClean || displayName
                            })
                          }
                        : {})
                    }
                  : {
                      op: "url_add_rp_optional",
                      url: uploaded.downloadUrl,
                      name: displayName,
                      ...catPayload,
                      ...(row.isOptional
                        ? {
                            optional: true as const,
                            optional_default: row.optDefault,
                            optional_description: formatUnsupOptionDescription({
                              kind: "resourcepack",
                              rpMode: "optional",
                              baseDescription: optDescClean || displayName
                            })
                          }
                        : {})
                    };
            pendingQueueOps.push(op);
            succeededIds.add(row.id);
            successCount += 1;
          }
        } catch (err) {
          patchBatchRow(row.id, {
            status: "error",
            statusMsg: err instanceof Error ? err.message : "Upload failed"
          });
        }
      }

      if (pendingQueueOps.length > 0) {
        pushQueue(pendingQueueOps);
      }

      if (pendingDraftEntries.length > 0) {
        try {
          await api.adminCreateDraftsBatch(pendingDraftEntries.map((e) => e.payload));
          for (const entry of pendingDraftEntries) {
            succeededIds.add(entry.rowId);
            successCount += 1;
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "Batch draft save failed";
          for (const entry of pendingDraftEntries) {
            patchBatchRow(entry.rowId, {
              status: "error",
              statusMsg: errMsg
            });
          }
        }
      }

      if (succeededIds.size > 0) {
        setBatchUploadRows((prev) => prev.filter((r) => !succeededIds.has(r.id)));
      }
      if (successCount > 0) {
        void onReloadDrafts();
        onToast(
          lang === "zh"
            ? `批量上傳完成：${successCount} 個項目已成功處理並自動移出清單`
            : `Batch upload complete: ${successCount} item(s) processed and cleared`,
          "ok"
        );
      }
    } finally {
      setBatchUploadRunning(false);
    }
  };

  const uploadLocalFileToReleaseAndQueue = async (file: File, inspectedName?: string) => {
    if (uploadAsDraft) {
      await uploadLocalFileToDraft(file, inspectedName);
      return;
    }
    const lower = file.name.toLowerCase();
    const isJar = lower.endsWith(".jar");
    setUploadingZip(true);
    try {
      const uploaded = await api.adminUploadRelease(file);
      const displayName =
        inspectedName?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
      const optDescClean = uploadOptDesc.trim() || undefined;
      let op: BatchOperation;
      if (isJar) {
        const isOpt = jarSide !== "server" && jarOptional;
        op = {
          op: "url_add_mod",
          url: uploaded.downloadUrl,
          name: displayName,
          side: jarSide,
          ...(isOpt
            ? { optional: true, optional_default: uploadOptDefault, optional_description: optDescClean }
            : {})
        };
      } else {
        const rpOpt = zipOptional
          ? { optional: true as const, optional_default: uploadOptDefault, optional_description: optDescClean }
          : {};
        op =
          zipMode === "auto"
            ? { op: "url_add_rp_auto", url: uploaded.downloadUrl, name: displayName, ...rpOpt }
            : { op: "url_add_rp_optional", url: uploaded.downloadUrl, name: displayName, ...rpOpt };
      }
      pushQueue([op]);
      setPendingUploadCheck(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Upload failed", "err");
    } finally {
      setUploadingZip(false);
    }
  };

  const handleLocalFileDropOrPick = async (file: File | null | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".zip") && !lower.endsWith(".jar")) {
      const msg = lang === "zh" ? "請選擇 .zip 資源包或 .jar 模組檔案" : "Please select a .zip or .jar file";
      setUploadInspectError(msg);
      onToast(msg, "err");
      return;
    }
    const kind: "mod" | "resourcepack" = lower.endsWith(".jar") ? "mod" : "resourcepack";
    setPendingUploadCheck(null);
    setUploadInspect(null);
    setUploadInspectError("");

    // Step 1: Instant File.slice() inspection (zero full-file RAM read)
    const inspected =
      kind === "mod" ? await inspectModJar(file) : await inspectResourcePackZip(file);
    if (!inspected.ok) {
      const msg = lang === "zh" ? inspected.errorZh : inspected.errorEn;
      setUploadInspectError(msg);
      onToast(msg, "err");
      return;
    }

    setUploadInspect(inspected);
    if (inspected.kind === "mod") {
      if (inspected.environment === "client") {
        setJarSide("client");
        setJarOptional(true);
        onPrefillExternal({ name: inspected.name, kind: "mod_client", optional: true });
      } else if (inspected.environment === "server") {
        setJarSide("server");
        setJarOptional(false);
        onPrefillExternal({ name: inspected.name, kind: "mod_server", optional: false });
      } else {
        onPrefillExternal({ name: inspected.name, kind: "mod_both" });
      }
    } else {
      onPrefillExternal({
        name: inspected.name,
        kind: zipMode === "auto" ? "rp_auto" : "rp_optional"
      });
    }

    // Step 2: >95 MB files keep File.slice() auto-prefill & guide admin to cloud link + GitHub Actions background import
    if (inspected.exceedsDirectLimit) {
      return;
    }

    // If admin selected "Save as Undecided Draft", stream directly to suggestion-uploads & KV Drafts
    if (uploadAsDraft) {
      await uploadLocalFileToDraft(file, inspected.name);
      return;
    }

    // Step 3: <=95 MB files compute SHA-512 & check Modrinth
    setCheckingUploadHash(true);
    try {
      const sha512 = await computeFileSha512(file);
      const fileDate =
        Number.isFinite(file.lastModified) && file.lastModified > 0
          ? new Date(file.lastModified).toISOString()
          : undefined;
      const res = await api.adminModrinthLookup({
        sha512,
        filename: file.name,
        name: inspected.name,
        kind,
        currentVersion: inspected.kind === "mod" ? inspected.version || undefined : undefined,
        fileDate
      });
      const lookup = res.lookup;

      if (lookup.status === "not_found") {
        setCheckingUploadHash(false);
        await uploadLocalFileToReleaseAndQueue(file, inspected.name);
        return;
      }

      if (kind === "mod" && lookup.project) {
        const detected = detectModrinthSide(lookup.project);
        if (detected === "client") {
          setJarSide("client");
          setJarOptional(true);
        } else if (detected === "server") {
          setJarSide("server");
          setJarOptional(false);
        }
      }
      setPendingUploadCheck({ file, sha512, kind, lookup });
    } catch (err) {
      onToast(
        lang === "zh"
          ? `指紋反查失敗（${err instanceof Error ? err.message : "error"}），將改為直接上傳`
          : `Fingerprint check failed (${err instanceof Error ? err.message : "error"}), proceeding with upload`,
        "err"
      );
      setCheckingUploadHash(false);
      await uploadLocalFileToReleaseAndQueue(file, inspected.name);
      return;
    } finally {
      setCheckingUploadHash(false);
    }
  };

  const handleUseModrinthFromUploadCheck = () => {
    if (!pendingUploadCheck) return;
    const { kind, lookup } = pendingUploadCheck;
    const ver = lookup.recommendedVersion || lookup.latestCompatibleVersion || lookup.matchedVersion;
    const proj = lookup.project;
    if (!ver || !proj) return;

    if (kind === "mod" || proj.projectType === "mod") {
      const detected = detectModrinthSide(proj);
      const side: ModSide = detected !== "both" ? detected : jarSide;
      const isOpt = side === "server" ? false : detected === "client" ? true : jarOptional;
      pushQueue([
        {
          op: "modrinth_add",
          url: ver.url,
          name: proj.title,
          side,
          meta_folder: "mods",
          mtr4Risk: ver.isMtr4Risk,
          ...(isOpt ? { optional: true, optional_default: true } : {})
        }
      ]);
    } else {
      pushQueue([
        {
          op: "modrinth_add",
          url: ver.url,
          name: proj.title,
          meta_folder: zipMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          mtr4Risk: ver.isMtr4Risk
        }
      ]);
    }
    setPendingUploadCheck(null);
  };

  return {
    batchUploadRows,
    setBatchUploadRows,
    batchUploadParsing,
    batchUploadRunning,
    batchForceOverwrite,
    setBatchForceOverwrite,
    batchDefaults,
    setBatchDefaults,
    batchUploadError,
    batchFileInputRef,
    resolvedBatchRows,
    batchHasInternalDuplicates,
    zipMode,
    setZipMode,
    zipOptional,
    setZipOptional,
    jarSide,
    setJarSide,
    jarOptional,
    setJarOptional,
    uploadOptDefault,
    setUploadOptDefault,
    uploadOptDesc,
    setUploadOptDesc,
    uploadAsDraft,
    setUploadAsDraft,
    uploadDraftOwnerOnly,
    setUploadDraftOwnerOnly,
    uploadingZip,
    checkingUploadHash,
    pendingUploadCheck,
    setPendingUploadCheck,
    dragOver,
    setDragOver,
    uploadInspect,
    uploadInspectError,
    handleBatchSelectFiles,
    patchBatchRow,
    removeBatchRow,
    handleApplyBatchDefaults,
    handleUseOfficialModrinthSource,
    handleStartBatchUpload,
    uploadLocalFileToReleaseAndQueue,
    handleLocalFileDropOrPick,
    handleUseModrinthFromUploadCheck
  };
}

export type AdminBatchUploadState = ReturnType<typeof useAdminBatchUpload>;
