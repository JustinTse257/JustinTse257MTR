import type { Lang, PackCategory } from "../../../shared/types";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../../shared/sideOptional";
import { getDict } from "../../i18n";
import { MAX_DIRECT_UPLOAD_BYTES } from "../../zipInspect";
import {
  AlertIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  PackageIcon,
  RocketIcon,
  UploadIcon
} from "../Icons";
import type { ModSide, RpMode } from "./adminTypes";
import type { AdminBatchUploadState } from "./useAdminBatchUpload";

interface AdminBatchUploadTabProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  isPreviewing: boolean;
  hidden: boolean;
  packCategories: PackCategory[];
  state: AdminBatchUploadState;
}

export function AdminBatchUploadTab({
  lang,
  isOwner,
  isOffline,
  isPreviewing,
  hidden,
  packCategories,
  state
}: AdminBatchUploadTabProps) {
  const t = getDict(lang);
  const {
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
  } = state;

  return (
    <div
      role="tabpanel"
      aria-labelledby="add-tab-upload"
      hidden={hidden}
      className="stack-md"
    >
      <section className="card stack-md">
        <div className="section-toolbar">
          <div className="min-w-0">
            <h2 className="section-title">
              {lang === "zh" ? "本地批量上傳（.jar／.zip 防撞隊列）" : "Local Batch Upload (.jar / .zip Queue)"}
            </h2>
            <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
              {lang === "zh"
                ? "支援一次多選多個檔案（不設 accept 兼容 Android）。選檔後先於瀏覽器用 File.slice() 解析並執行 4 層防撞檢查，確認後才逐一串流上傳。"
                : "Select multiple .jar/.zip files (no accept attribute for Android compatibility). Files are inspected locally with File.slice() and checked across 4 collision layers before uploading."}
            </p>
          </div>
          <div className="row-gap wrap-row">
            {resolvedBatchRows.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-nowrap"
                disabled={batchUploadRunning}
                onClick={() => setBatchUploadRows([])}
              >
                {lang === "zh" ? "清空上傳隊列" : "Clear Queue"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary btn-nowrap"
              disabled={
                batchUploadRunning ||
                batchUploadParsing ||
                isOffline ||
                isPreviewing ||
                batchHasInternalDuplicates ||
                resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length === 0
              }
              onClick={() => void handleStartBatchUpload()}
            >
              <RocketIcon size={14} />
              <span>
                {batchUploadRunning
                  ? lang === "zh"
                    ? "逐一上傳中…"
                    : "Uploading…"
                  : lang === "zh"
                    ? `全部開始上傳 (${resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length})`
                    : `Upload All (${resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length})`}
              </span>
            </button>
          </div>
        </div>

        {/* File Dropzone (multiple, intentionally NO accept attr for Android file picker compatibility) */}
        <div className="batch-dropzone-row">
          <input
            ref={batchFileInputRef}
            id="batch-upload-files"
            type="file"
            multiple
            className="sr-only"
            disabled={batchUploadParsing || batchUploadRunning || isOffline || isPreviewing}
            onChange={(e) => void handleBatchSelectFiles(e.target.files)}
          />
          <label
            htmlFor="batch-upload-files"
            className={`batch-dropzone ${batchUploadParsing ? "batch-dropzone-busy" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (batchUploadParsing || batchUploadRunning || isOffline || isPreviewing) return;
              void handleBatchSelectFiles(e.dataTransfer.files);
            }}
          >
            <ArrowUpIcon size={18} />
            <span>
              {batchUploadParsing
                ? lang === "zh"
                  ? "正在以 File.slice() 解析檔案與批次反查 Modrinth…"
                  : "Inspecting files with File.slice() & checking Modrinth…"
                : lang === "zh"
                  ? "點擊或拖放多個 .jar／.zip 檔案加入待上傳隊列（單檔上限 95 MB）"
                  : "Click or drop multiple .jar / .zip files into the queue (95 MB max each)"}
            </span>
          </label>
        </div>

        {batchUploadError && (
          <div className="alert alert-danger" role="alert">
            {batchUploadError}
          </div>
        )}

        {batchHasInternalDuplicates && (
          <div className="alert alert-danger" role="alert">
            {lang === "zh"
              ? "偵測到隊列內部存在重複 Mod ID（已標紅），請移除或將重複項切換為「跳過」後再開始上傳。"
              : "Duplicate Mod IDs detected inside the upload queue (highlighted in red). Remove or skip duplicates before uploading."}
          </div>
        )}

        {/* Type-isolated Batch Defaults with One-Click Apply All */}
        <div className="optional-box stack-sm">
          <div className="section-toolbar">
            <strong className="muted-sm">
              {lang === "zh"
                ? "批次預設（按類型隔離：.jar 安裝環境只套 .jar、.zip 套用方式只套 .zip）"
                : "Batch Defaults (type-isolated: .jar fields → mods only, .zip fields → packs only)"}
            </strong>
            <div className="row-gap wrap-row">
              <label className="check-inline muted-xs">
                <input
                  type="checkbox"
                  checked={batchForceOverwrite}
                  onChange={(e) => setBatchForceOverwrite(e.target.checked)}
                />
                <span>{lang === "zh" ? "強制覆寫已手動微調的行" : "Force overwrite manual edits"}</span>
              </label>
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                disabled={resolvedBatchRows.length === 0 || batchUploadRunning}
                onClick={handleApplyBatchDefaults}
              >
                <CheckIcon size={13} />
                <span>{lang === "zh" ? "一鍵全部套用" : "Apply All"}</span>
              </button>
            </div>
          </div>
          <div className="field-grid-3">
            <label className="field">
              <span className="muted-xs">{lang === "zh" ? ".jar 安裝環境（僅 .jar）" : ".jar Environment (mods only)"}</span>
              <select
                className="input input-sm"
                value={batchDefaults.jarSide}
                onChange={(e) =>
                  setBatchDefaults((d) => ({ ...d, jarSide: e.target.value as ModSide }))
                }
              >
                <option value="both">{t.sideBoth}</option>
                <option value="client">{t.sideClient}</option>
                <option value="server">{t.sideServer}</option>
              </select>
            </label>
            <label className="field">
              <span className="muted-xs">{lang === "zh" ? ".jar 安裝方式（僅 .jar）" : ".jar Mode (mods only)"}</span>
              <select
                className="input input-sm"
                value={batchDefaults.jarInstallMode}
                onChange={(e) =>
                  setBatchDefaults((d) => ({ ...d, jarInstallMode: e.target.value as "auto" | "direct" }))
                }
              >
                <option value="auto">{lang === "zh" ? "標準同步（推薦）" : "Standard sync (Recommended)"}</option>
                <option value="direct">{lang === "zh" ? "直連" : "Direct link"}</option>
              </select>
            </label>
            <label className="field">
              <span className="muted-xs">{lang === "zh" ? ".zip 套用方式（僅 .zip）" : ".zip Mode (packs only)"}</span>
              <select
                className="input input-sm"
                value={batchDefaults.rpMode}
                onChange={(e) =>
                  setBatchDefaults((d) => ({ ...d, rpMode: e.target.value as RpMode }))
                }
              >
                <option value="auto">{lang === "zh" ? "進遊戲自動套用" : "Auto-apply on launch"}</option>
                <option value="optional">{lang === "zh" ? "遊戲內手動啟用" : "Manual enable in-game"}</option>
              </select>
            </label>
          </div>
          <div className="field-grid-3">
            <label className="field">
              <span className="muted-xs">{lang === "zh" ? "共通類別（未手動改行）" : "Common Category"}</span>
              <select
                className="input input-sm"
                value={batchDefaults.categoryId}
                onChange={(e) => setBatchDefaults((d) => ({ ...d, categoryId: e.target.value }))}
              >
                <option value="">{lang === "zh" ? "保留自動預填／未分類" : "Keep auto / uncategorized"}</option>
                {packCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === "zh" ? c.nameZh : c.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <div className="row-gap wrap-row" style={{ alignItems: "flex-end", paddingBottom: "0.3rem" }}>
              <label className="check-inline muted-xs">
                <input
                  type="checkbox"
                  checked={batchDefaults.isOptional}
                  onChange={(e) => setBatchDefaults((d) => ({ ...d, isOptional: e.target.checked }))}
                />
                <span>{lang === "zh" ? "同步時可選下載（共通）" : "Optional on sync (common)"}</span>
              </label>
              <label className="check-inline muted-xs">
                <input
                  type="checkbox"
                  checked={batchDefaults.asDraft}
                  onChange={(e) => setBatchDefaults((d) => ({ ...d, asDraft: e.target.checked }))}
                />
                <span>{lang === "zh" ? "暫存草稿（共通）" : "Save as draft (common)"}</span>
              </label>
            </div>
          </div>
        </div>

        {/* Upload Queue Rows */}
        {resolvedBatchRows.length === 0 ? (
          <p className="muted-note">
            {lang === "zh"
              ? "目前待上傳隊列為空，請選擇或拖放 .jar／.zip 檔案。"
              : "Upload queue is empty. Select or drop .jar / .zip files above."}
          </p>
        ) : (
          <div className="batch-queue-list">
            {resolvedBatchRows.map((row) => {
              const modInspect = row.inspect.kind === "mod" ? row.inspect : null;
              const rpInspect = row.inspect.kind === "resourcepack" ? row.inspect : null;
              const statusCls =
                row.duplicateInQueue || row.status === "error"
                  ? "batch-row-error"
                  : row.status === "done"
                    ? "batch-row-done"
                    : row.existingMatch || (modInspect && modInspect.conflicts?.length)
                      ? "batch-row-warn"
                      : "";
              return (
                <article key={row.id} className={`batch-queue-row ${statusCls}`}>
                  <div className="batch-row-head">
                    <div className="min-w-0">
                      <div className="row-gap wrap-row">
                        <strong>{row.inspect.name}</strong>
                        <span className={`badge ${row.kind === "mod" ? "badge-both" : "badge-paxi"}`}>
                          {row.kind === "mod"
                            ? lang === "zh"
                              ? ".jar 模組"
                              : ".jar Mod"
                            : lang === "zh"
                              ? ".zip 資源包"
                              : ".zip Resource Pack"}
                        </span>
                        {modInspect?.version && <span className="version-tag">{modInspect.version}</span>}
                        <span className="muted-xs">
                          {(row.file.size / (1024 * 1024)).toFixed(1)} MB
                        </span>
                        {Object.keys(row.touchedFields).length > 0 && (
                          <span className="badge badge-neutral">
                            {lang === "zh" ? "已手動微調" : "Edited"}
                          </span>
                        )}
                        {row.status !== "ready" && (
                          <span className={`badge ${row.status === "done" ? "badge-ok" : row.status === "error" ? "badge-danger" : "badge-neutral"}`}>
                            {row.statusMsg || row.status}
                          </span>
                        )}
                      </div>
                      <div className="muted-xs mono break-word">
                        {row.file.name}
                        {modInspect?.modId ? ` · id=${modInspect.modId}` : ""}
                        {row.sha512 ? ` · sha512=${row.sha512.slice(0, 12)}…` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-nowrap"
                      disabled={batchUploadRunning}
                      onClick={() => removeBatchRow(row.id)}
                    >
                      {lang === "zh" ? "移除" : "Remove"}
                    </button>
                  </div>

                  {/* 4-Layer Collision Alerts */}
                  <div className="batch-alerts stack-xs">
                    {row.modrinthMatch && row.status !== "done" && (
                      <div className="alert alert-ok alert-inline row-between wrap-row">
                        <span>
                          {lang === "zh"
                            ? `Modrinth 有官方源：${row.modrinthMatch.projectTitle} (${row.modrinthMatch.versionNumber})`
                            : `Official Modrinth match: ${row.modrinthMatch.projectTitle} (${row.modrinthMatch.versionNumber})`}
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs btn-primary btn-nowrap"
                          disabled={batchUploadRunning}
                          onClick={() => handleUseOfficialModrinthSource(row)}
                        >
                          {lang === "zh" ? "一鍵改用官方源" : "Use Official Source"}
                        </button>
                      </div>
                    )}

                    {row.existingMatch && (
                      <div className="alert alert-warn alert-inline row-between wrap-row">
                        <span>
                          {lang === "zh"
                            ? `與${row.existingMatch.source === "pack" ? "現有整合包" : "待發佈清單"}「${row.existingMatch.label}」重複（${row.existingMatch.reason}）`
                            : `Matches ${row.existingMatch.source === "pack" ? "existing pack" : "publish queue"} "${row.existingMatch.label}" (${row.existingMatch.reason})`}
                        </span>
                        <select
                          className="input input-sm"
                          style={{ width: "auto" }}
                          value={row.conflictAction}
                          onChange={(e) =>
                            patchBatchRow(row.id, {
                              conflictAction: e.target.value as "overwrite" | "skip"
                            })
                          }
                        >
                          <option value="overwrite">{lang === "zh" ? "覆寫更新" : "Overwrite"}</option>
                          <option value="skip">{lang === "zh" ? "跳過" : "Skip"}</option>
                        </select>
                      </div>
                    )}

                    {row.duplicateInQueue && (
                      <div className="alert alert-danger alert-inline">
                        {lang === "zh"
                          ? "隊列內部重複 Mod ID！請移除或改為跳過此項目後再開始上傳。"
                          : "Duplicate Mod ID inside queue! Remove or skip before uploading."}
                      </div>
                    )}

                    {modInspect?.warningZh && (
                      <div className="alert alert-warn alert-inline">
                        {lang === "zh" ? modInspect.warningZh : modInspect.warningEn}
                      </div>
                    )}
                    {rpInspect?.warningZh && (
                      <div className="alert alert-warn alert-inline">
                        {lang === "zh" ? rpInspect.warningZh : rpInspect.warningEn}
                      </div>
                    )}
                  </div>

                  {/* Per-row overrides */}
                  <div className="batch-row-controls">
                    {row.kind === "mod" ? (
                      <>
                        <select
                          className="input input-sm"
                          value={row.jarSide}
                          aria-label={lang === "zh" ? "安裝環境" : "Environment"}
                          onChange={(e) =>
                            patchBatchRow(
                              row.id,
                              { jarSide: e.target.value as ModSide },
                              "jarSide"
                            )
                          }
                        >
                          <option value="both">{t.sideBoth}</option>
                          <option value="client">{t.sideClient}</option>
                          <option value="server">{t.sideServer}</option>
                        </select>
                        <select
                          className="input input-sm"
                          value={row.jarInstallMode}
                          aria-label={lang === "zh" ? "安裝方式" : "Install mode"}
                          onChange={(e) =>
                            patchBatchRow(
                              row.id,
                              { jarInstallMode: e.target.value as "auto" | "direct" },
                              "jarInstallMode"
                            )
                          }
                        >
                          <option value="auto">{lang === "zh" ? "標準同步（推薦）" : "Standard sync (Recommended)"}</option>
                          <option value="direct">{lang === "zh" ? "直連" : "Direct link"}</option>
                        </select>
                      </>
                    ) : (
                      <select
                        className="input input-sm"
                        value={row.rpMode}
                        aria-label={lang === "zh" ? "資源包模式" : "Pack mode"}
                        onChange={(e) =>
                          patchBatchRow(row.id, { rpMode: e.target.value as RpMode }, "rpMode")
                        }
                      >
                        <option value="auto">{lang === "zh" ? "進遊戲自動套用" : "Auto-apply on launch"}</option>
                        <option value="optional">{lang === "zh" ? "遊戲內手動啟用" : "Manual enable in-game"}</option>
                      </select>
                    )}
                    <select
                      className="input input-sm"
                      value={row.categoryId}
                      aria-label={lang === "zh" ? "類別" : "Category"}
                      onChange={(e) => patchBatchRow(row.id, { categoryId: e.target.value }, "categoryId")}
                    >
                      <option value="">{lang === "zh" ? "未分類" : "Uncategorized"}</option>
                      {packCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {lang === "zh" ? c.nameZh : c.nameEn}
                        </option>
                      ))}
                    </select>
                    {row.kind === "mod" && row.jarSide === "server" ? (
                      <span className="muted-xs">{serverOnlyInstallNote(lang)}</span>
                    ) : (
                      <label className="check-inline muted-xs">
                        <input
                          type="checkbox"
                          checked={row.isOptional}
                          onChange={(e) => patchBatchRow(row.id, { isOptional: e.target.checked }, "isOptional")}
                        />
                        <span>{lang === "zh" ? "同步時可選下載" : "Optional on sync"}</span>
                      </label>
                    )}
                    {row.kind === "mod" && row.jarSide === "both" && row.isOptional && (
                      <span className="muted-xs">{bothOptionalWarning(lang)}</span>
                    )}
                    <label className="check-inline muted-xs">
                      <input
                        type="checkbox"
                        checked={row.asDraft}
                        onChange={(e) => patchBatchRow(row.id, { asDraft: e.target.checked }, "asDraft")}
                      />
                      <span>{lang === "zh" ? "存草稿" : "Draft"}</span>
                    </label>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <details className="card vis-sub-accordion">
        <summary className="vis-sub-summary">
          <ChevronDownIcon size={14} className="vis-accordion-chevron" />
          <span>{lang === "zh" ? "進階：單檔即時檢查上傳（備用）" : "Advanced: Single-file upload (fallback)"}</span>
        </summary>
        <div className="vis-sub-body stack-sm">
          <h3 className="section-title-sm">{t.uploadZipTitle}</h3>
          <p className="muted-note">{t.uploadZipHint}</p>

          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="upload-zip-mode">
                {lang === "zh" ? ".zip 資源包套用方式" : ".zip Resource Pack Mode"}
              </label>
              <select
                id="upload-zip-mode"
                className="input"
                value={zipMode}
                onChange={(e) => setZipMode(e.target.value as RpMode)}
              >
                <option value="auto">{t.rpAuto}</option>
                <option value="optional">{t.rpOptional}</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="upload-jar-side">
                {lang === "zh" ? ".jar 自訂模組安裝環境" : ".jar Custom Mod Environment"}
              </label>
              <select
                id="upload-jar-side"
                className="input"
                value={jarSide}
                onChange={(e) => {
                  const next = e.target.value as ModSide;
                  setJarSide(next);
                  setJarOptional(next === "client");
                }}
              >
                <option value="both">{t.sideBoth}</option>
                <option value="client">{t.sideClient}</option>
                <option value="server">{t.sideServer}</option>
              </select>
            </div>
          </div>

          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="upload-zip-opt">
                {lang === "zh" ? ".zip 資源包同步狀態" : ".zip Resource Pack Sync State"}
              </label>
              <select
                id="upload-zip-opt"
                className="input"
                value={zipOptional ? "optional" : "required"}
                onChange={(e) => setZipOptional(e.target.value === "optional")}
              >
                <option value="required">{t.installModeRequired}</option>
                <option value="optional">{t.installModeOptional}</option>
              </select>
            </div>

            {jarSide === "server" ? (
              <div className="field">
                <span className="muted-sm">{serverOnlyInstallNote(lang)}</span>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="upload-jar-install-mode">
                  {lang === "zh" ? ".jar 模組安裝方式" : ".jar Mod Install Mode"}
                </label>
                <select
                  id="upload-jar-install-mode"
                  className="input"
                  value={jarOptional ? "optional" : "required"}
                  onChange={(e) => setJarOptional(e.target.value === "optional")}
                >
                  <option value="optional">{t.installModeOptional}</option>
                  <option value="required">{t.installModeRequired}</option>
                </select>
              </div>
            )}
          </div>

          {(zipOptional || (jarSide !== "server" && jarOptional)) && (
            <div className="optional-box stack-sm">
              {jarSide === "both" && jarOptional && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={uploadOptDefault}
                  onChange={(e) => setUploadOptDefault(e.target.checked)}
                />
                <span>{t.optionalDefaultLabel}</span>
              </label>
              <input
                type="text"
                className="input input-sm"
                value={uploadOptDesc}
                onChange={(e) => setUploadOptDesc(e.target.value)}
                placeholder={t.optionalDescLabel}
                maxLength={200}
              />
            </div>
          )}

          <div className="optional-box stack-sm">
            <label className="check-inline">
              <input
                type="checkbox"
                checked={uploadAsDraft}
                onChange={(e) => setUploadAsDraft(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "暫存為未決定草稿（上傳至 suggestion-uploads 並存入 KV 草稿區，不進入待發佈隊列）"
                  : "Save upload as Undecided Draft (stages to suggestion-uploads & KV Drafts, skips publish queue)"}
              </span>
            </label>
            {uploadAsDraft && isOwner && (
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={uploadDraftOwnerOnly}
                  onChange={(e) => setUploadDraftOwnerOnly(e.target.checked)}
                />
                <span className="muted-sm">
                  {lang === "zh"
                    ? "此暫存草稿設為「僅 Owner 可見」"
                    : "Mark staged draft as Owner-only"}
                </span>
              </label>
            )}
          </div>

          <label
            className={`dropzone ${dragOver ? "dropzone-active" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleLocalFileDropOrPick(e.dataTransfer.files?.[0]);
            }}
          >
            <input
              type="file"
              className="sr-only"
              disabled={uploadingZip || checkingUploadHash}
              onChange={(e) => {
                void handleLocalFileDropOrPick(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <span className="dropzone-inner">
              <UploadIcon size={18} />
              <span>
                {checkingUploadHash
                  ? lang === "zh"
                    ? "正在計算 SHA-512 指紋並向 Modrinth 反查..."
                    : "Computing SHA-512 & checking Modrinth..."
                  : uploadingZip
                    ? lang === "zh"
                      ? "正在串流上傳檔案至 GitHub Releases..."
                      : "Streaming file to GitHub Releases..."
                    : lang === "zh"
                      ? "點此選擇或拖拉 .zip 資源包或 .jar 模組到此（上限 95 MB 串流直傳）"
                      : "Click or drag & drop a .zip resource pack or .jar mod here (max 95 MB streaming upload)"}
              </span>
            </span>
          </label>

          {uploadInspectError && (
            <div className="alert alert-danger" role="alert">
              {uploadInspectError}
            </div>
          )}

          {/* File.slice() Instant Metadata Preview Card */}
          {uploadInspect && (
            <div className="upload-inspect-card">
              {uploadInspect.iconDataUrl ? (
                <img src={uploadInspect.iconDataUrl} alt="" className="upload-inspect-thumb" />
              ) : (
                <div className="upload-inspect-thumb" style={{ display: "grid", placeItems: "center" }}>
                  <PackageIcon size={20} />
                </div>
              )}
              <div className="upload-inspect-body">
                <div className="row-gap wrap-row">
                  <strong>{uploadInspect.name}</strong>
                  {uploadInspect.kind === "mod" && uploadInspect.version && (
                    <span className="version-tag">{uploadInspect.version}</span>
                  )}
                  <span className="badge badge-neutral">
                    {(uploadInspect.fileSize / (1024 * 1024)).toFixed(1)} MB
                  </span>
                  {uploadInspect.kind === "mod" && uploadInspect.mc1194Compat === "compatible" && (
                    <span className="badge badge-client">MC 1.19.4 ✓</span>
                  )}
                  {uploadInspect.kind === "resourcepack" && uploadInspect.isPackFormat13 && (
                    <span className="badge badge-client">pack_format 13 ✓</span>
                  )}
                </div>
                {uploadInspect.description && (
                  <p className="muted-sm line-clamp-2" style={{ margin: 0 }}>
                    {uploadInspect.description}
                  </p>
                )}
                {(uploadInspect.warningZh || uploadInspect.warningEn) && (
                  <div className="alert alert-warn" style={{ marginTop: "0.25rem", padding: "0.4rem 0.6rem" }}>
                    <AlertIcon size={14} className="alert-icon" />
                    <span>{lang === "zh" ? uploadInspect.warningZh : uploadInspect.warningEn}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* >95 MB Unified Limit Guide */}
          {uploadInspect?.exceedsDirectLimit && (
            <div className="upload-limit-guide" role="alert">
              <strong>
                {lang === "zh"
                  ? `檔案超過免費直傳上限（${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB）`
                  : `File exceeds free direct upload cap (${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB)`}
              </strong>
              <p style={{ margin: "0.3rem 0 0" }}>
                {lang === "zh"
                  ? "已自動讀取並預填下方表單名稱與類型！此檔案超過網站免費直傳上限（95 MB），請貼上外部雲端分享連結並點擊下方「背景拉取並匯入（GitHub Actions）」（支援自動拉取：直連網址、GitHub Release、Google Drive 公開連結、Dropbox、Pixeldrain；百度網盤等需登入網盤需手動處理）。"
                  : 'Metadata has been auto-filled into the External URL form below! Because this file exceeds the 95 MB free direct upload cap, paste an external cloud link below and click "Background Import (GitHub Actions)" (auto-fetch supports: Direct URL, GitHub Release, public Google Drive, Dropbox, Pixeldrain; login-walled drives like Baidu Netdisk require manual handling).'}
              </p>
            </div>
          )}

          {/* Pre-upload SHA-512 & Name/Version Comparison Result Panel */}
          {pendingUploadCheck && (
            <div
              className={`alert stack-sm ${
                pendingUploadCheck.lookup.status === "local_newer"
                  ? "alert-warn"
                  : "alert-ok"
              }`}
              role="status"
            >
              <div className="alert-title-row">
                <AlertIcon size={16} className="alert-icon" />
                <div className="min-w-0">
                  <strong>
                    {pendingUploadCheck.lookup.status === "local_newer"
                      ? lang === "zh"
                        ? "手上版本可能較新／Modrinth 未收錄，建議照常上傳"
                        : "Local version appears newer / not on Modrinth — recommended to upload as-is"
                      : lang === "zh"
                        ? "Modrinth 反查命中相容來源"
                        : "Matching Modrinth Project Found"}
                  </strong>
                  <p>
                    {lang === "zh"
                      ? pendingUploadCheck.lookup.messageZh
                      : pendingUploadCheck.lookup.messageEn}
                  </p>
                </div>
              </div>

              <div className="muted-sm mono break-word">
                {pendingUploadCheck.file.name} · SHA-512: {pendingUploadCheck.sha512.slice(0, 16)}…
                {pendingUploadCheck.lookup.project && (
                  <>
                    {" · "}
                    <a
                      href={
                        pendingUploadCheck.lookup.recommendedVersion?.url ||
                        pendingUploadCheck.lookup.latestCompatibleVersion?.url ||
                        pendingUploadCheck.lookup.project.pageUrl
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="text-link"
                    >
                      <span>
                        {pendingUploadCheck.lookup.project.title}
                        {pendingUploadCheck.lookup.latestCompatibleVersion
                          ? ` (${pendingUploadCheck.lookup.latestCompatibleVersion.version_number})`
                          : ""}
                      </span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  </>
                )}
              </div>

              <div className="row-gap wrap-row">
                {pendingUploadCheck.lookup.status === "local_newer" ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      disabled={uploadingZip}
                      onClick={() =>
                        void uploadLocalFileToReleaseAndQueue(pendingUploadCheck.file, uploadInspect?.name)
                      }
                    >
                      <UploadIcon size={13} />
                      <span>{t.uploadAnywayBtn}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-nowrap"
                      disabled={uploadingZip}
                      onClick={() => setPendingUploadCheck(null)}
                    >
                      {t.cancel}
                    </button>
                  </>
                ) : (
                  <>
                    {pendingUploadCheck.lookup.canSwitchToModrinth &&
                      pendingUploadCheck.lookup.recommendedVersion && (
                        <button
                          type="button"
                          className="btn btn-sm btn-success btn-nowrap"
                          disabled={uploadingZip}
                          onClick={handleUseModrinthFromUploadCheck}
                        >
                          <CheckIcon size={13} />
                          <span>{t.switchToModrinthBtn}</span>
                        </button>
                      )}
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary btn-nowrap"
                      disabled={uploadingZip}
                      onClick={() =>
                        void uploadLocalFileToReleaseAndQueue(pendingUploadCheck.file, uploadInspect?.name)
                      }
                    >
                      <UploadIcon size={13} />
                      <span>{t.uploadAnywayBtn}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-nowrap"
                      disabled={uploadingZip}
                      onClick={() => setPendingUploadCheck(null)}
                    >
                      {t.cancel}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
