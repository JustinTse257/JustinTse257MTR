import { useState } from "react";
import type {
  BatchOperation,
  CustomFileScanFinding,
  DismissedCustomScanRecord,
  Lang,
  ModUpdateCheckItem
} from "../../../shared/types";
import { api } from "../../api";
import { getDict } from "../../i18n";
import {
  getCachedAdminDismissedScans,
  getRamCacheEpoch,
  setCachedAdminDismissedScans
} from "../../ramCache";
import {
  AlertIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  LinkSyncIcon,
  RefreshIcon,
  SparklesIcon
} from "../Icons";
import { detectModrinthSide } from "./adminHelpers";

export interface UseAdminPackToolsArgs {
  lang: Lang;
  isOffline: boolean;
  isPreviewing: boolean;
  pushQueue: (ops: BatchOperation[]) => void;
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminPackTools({
  lang,
  isOffline,
  isPreviewing,
  pushQueue,
  onRefreshAll,
  onToast
}: UseAdminPackToolsArgs) {
  const [backfillingDesc, setBackfillingDesc] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateItems, setUpdateItems] = useState<ModUpdateCheckItem[]>([]);

  // Custom files scan & cross-device KV dismiss/restore state
  const [scanningCustom, setScanningCustom] = useState(false);
  const [customScannedOnce, setCustomScannedOnce] = useState(false);
  const [customTotalCount, setCustomTotalCount] = useState(0);
  const [customFindings, setCustomFindings] = useState<CustomFileScanFinding[]>([]);
  const [dismissedScans, setDismissedScans] = useState<DismissedCustomScanRecord[]>(
    () => getCachedAdminDismissedScans() || []
  );
  const [dismissBusyPath, setDismissBusyPath] = useState<string | null>(null);

  const loadDismissedScans = async () => {
    const reqEpoch = getRamCacheEpoch();
    try {
      const res = await api.adminListDismissedCustomScans();
      if (getRamCacheEpoch() !== reqEpoch) return;
      const dismissed = res.dismissed || [];
      setCachedAdminDismissedScans(dismissed, reqEpoch);
      setDismissedScans(dismissed);
    } catch {
      // non-fatal
    }
  };

  const handleBackfillMissingDescriptions = async () => {
    if (isOffline || isPreviewing || backfillingDesc) return;
    setBackfillingDesc(true);
    try {
      const res = await api.adminBackfillMissingDescriptions({ limit: 10 });
      onToast(
        lang === "zh"
          ? res.processed > 0
            ? `已補齊 ${res.processed} 項缺少簡介（尚餘 ${res.remaining} 項）`
            : "所有項目皆已有雙語簡介！"
          : res.processed > 0
            ? `Backfilled ${res.processed} missing description(s) (${res.remaining} remaining)`
            : "All items already have descriptions!",
        "ok"
      );
      if (res.processed > 0) {
        onRefreshAll();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Backfill failed", "err");
    } finally {
      setBackfillingDesc(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const res = await api.adminCheckUpdates();
      setUpdateItems(res.updates);
      onToast(
        lang === "zh"
          ? `已檢查 ${res.updates.length} 個 Modrinth 模組`
          : `Checked ${res.updates.length} Modrinth mods`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update check failed", "err");
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleScanCustomFiles = async (silent = false) => {
    setScanningCustom(true);
    try {
      const res = await api.adminScanCustomFiles();
      setCustomScannedOnce(true);
      setCustomTotalCount(res.totalCustomFiles);
      setCustomFindings(res.findings || []);
      setDismissedScans(res.dismissed || []);
      if (!silent) {
        onToast(
          lang === "zh"
            ? `已掃描 ${res.totalCustomFiles} 個自訂檔案，找到 ${res.findings.length} 條提示`
            : `Scanned ${res.totalCustomFiles} custom file(s): ${res.findings.length} finding(s)`,
          "ok"
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Custom file scan failed", "err");
    } finally {
      setScanningCustom(false);
    }
  };

  const handleDismissCustomFinding = async (finding: CustomFileScanFinding) => {
    setDismissBusyPath(finding.path);
    try {
      const res = await api.adminDismissCustomScan({
        path: finding.path,
        name: finding.name,
        kind: finding.kind,
        reason: lang === "zh" ? finding.lookup.messageZh : finding.lookup.messageEn
      });
      setCustomFindings((prev) => prev.filter((f) => f.path !== finding.path));
      setDismissedScans(res.dismissed || []);
      onToast(
        lang === "zh" ? `已略過「${finding.name}」的提示（跨裝置同步）` : `Dismissed alert for "${finding.name}"`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Dismiss failed", "err");
    } finally {
      setDismissBusyPath(null);
    }
  };

  const handleRestoreDismissedScan = async (rec: DismissedCustomScanRecord) => {
    setDismissBusyPath(rec.path);
    try {
      const res = await api.adminRestoreCustomScan(rec.path);
      setDismissedScans(res.dismissed || []);
      onToast(
        lang === "zh" ? `已恢復「${rec.name}」的提示` : `Restored alert for "${rec.name}"`,
        "ok"
      );
      if (customScannedOnce) {
        await handleScanCustomFiles(true);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Restore failed", "err");
    } finally {
      setDismissBusyPath(null);
    }
  };

  const handleSwitchCustomFindingToModrinth = (finding: CustomFileScanFinding) => {
    const ver = finding.lookup.recommendedVersion || finding.lookup.latestCompatibleVersion;
    const proj = finding.lookup.project;
    if (!ver || !proj) return;

    const ops: BatchOperation[] = [
      {
        op: "remove",
        path: finding.path,
        name: finding.name,
        side: finding.side,
        kind: finding.kind
      }
    ];

    if (finding.kind === "mod") {
      const detected = detectModrinthSide(proj);
      const side: "both" | "client" | "server" =
        finding.side === "server" || detected === "server"
          ? "server"
          : finding.side === "client" || detected === "client"
            ? "client"
            : "both";
      const isOpt =
        side === "client"
          ? finding.optional !== undefined
            ? finding.optional
            : true
          : side === "both"
            ? Boolean(finding.optional)
            : false;
      ops.push({
        op: "modrinth_add",
        url: ver.url,
        name: proj.title || finding.name,
        side,
        meta_folder: "mods",
        mtr4Risk: ver.isMtr4Risk,
        ...(isOpt ? { optional: true, optional_default: true } : {})
      });
    } else {
      ops.push({
        op: "modrinth_add",
        url: ver.url,
        name: proj.title || finding.name,
        meta_folder: finding.rpMode === "optional" ? "resourcepacks" : "config/paxi/resourcepacks",
        mtr4Risk: ver.isMtr4Risk
      });
    }

    pushQueue(ops);
  };

  return {
    backfillingDesc,
    checkingUpdates,
    updateItems,
    scanningCustom,
    customScannedOnce,
    customTotalCount,
    customFindings,
    dismissedScans,
    dismissBusyPath,
    loadDismissedScans,
    handleBackfillMissingDescriptions,
    handleCheckUpdates,
    handleScanCustomFiles,
    handleDismissCustomFinding,
    handleRestoreDismissedScan,
    handleSwitchCustomFindingToModrinth
  };
}

export type AdminPackToolsState = ReturnType<typeof useAdminPackTools>;

interface AdminPackToolsPanelProps {
  lang: Lang;
  isDevMode: boolean;
  isOffline: boolean;
  isPreviewing: boolean;
  state: AdminPackToolsState;
  pushQueue: (ops: BatchOperation[]) => void;
}

export function AdminPackToolsPanel({
  lang,
  isDevMode,
  isOffline,
  isPreviewing,
  state,
  pushQueue
}: AdminPackToolsPanelProps) {
  const t = getDict(lang);
  const {
    backfillingDesc,
    checkingUpdates,
    updateItems,
    scanningCustom,
    customScannedOnce,
    customTotalCount,
    customFindings,
    dismissedScans,
    dismissBusyPath,
    handleBackfillMissingDescriptions,
    handleCheckUpdates,
    handleScanCustomFiles,
    handleDismissCustomFinding,
    handleRestoreDismissedScan,
    handleSwitchCustomFindingToModrinth
  } = state;

  return (
    <section className="card stack-sm">
      <div className="section-toolbar">
        <h2 className="section-title icon-heading">
          <RefreshIcon size={16} />
          <span>{t.checkUpdatesBtn}</span>
        </h2>
        <div className="row-gap wrap-row">
          <button
            type="button"
            className="btn btn-primary btn-sm btn-nowrap"
            onClick={handleCheckUpdates}
            disabled={checkingUpdates}
          >
            {checkingUpdates ? t.checkingUpdates : t.checkUpdatesBtn}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-nowrap"
            onClick={() => void handleScanCustomFiles(false)}
            disabled={scanningCustom}
          >
            <LinkSyncIcon size={13} />
            <span>{scanningCustom ? t.scanningCustomFiles : t.scanCustomFilesBtn}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-nowrap"
            onClick={() => void handleBackfillMissingDescriptions()}
            disabled={backfillingDesc || isOffline || isPreviewing}
          >
            <SparklesIcon size={13} />
            <span>
              {backfillingDesc
                ? lang === "zh"
                  ? "AI 補齊中…"
                  : "Backfilling…"
                : lang === "zh"
                  ? "✨ 一鍵補齊缺少簡介"
                  : "✨ Auto-Fill Missing Descriptions"}
            </span>
          </button>
        </div>
      </div>
      <p className="muted-xs scan-custom-hint">{t.scanCustomFilesHint}</p>

      {updateItems.length > 0 && (
        <div className="update-list">
          {updateItems.map((u) => (
            <div key={u.path} className="update-row">
              <div className="update-row-info">
                <div className="row-gap wrap-row">
                  <strong>{u.name}</strong>
                  <span
                    className={`badge ${
                      u.side === "client" ? "badge-client" : u.side === "server" ? "badge-server" : "badge-both"
                    }`}
                  >
                    {u.side === "client" ? t.sideClient : u.side === "server" ? t.sideServerShort : t.sideBoth}
                  </span>
                </div>
                <div className="muted-sm mono break-word">
                  {u.currentVersionLabel} → {u.latestVersionNumber || "?"}
                </div>
                {isDevMode && (
                  <div className="dev-meta-line mono break-word">
                    {u.path} · side=&quot;{u.side}&quot;
                  </div>
                )}
              </div>
              <div className="row-gap wrap-row">
                {u.latestIsMtr4Risk && (
                  <span className="badge badge-danger">
                    <AlertIcon size={12} />
                    <span>{t.mtr4RiskBadge}</span>
                  </span>
                )}
                {u.hasSafeUpdate && u.safeUpdateVersionUrl ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-success btn-nowrap"
                    onClick={() =>
                      pushQueue([
                        {
                          op: "modrinth_update",
                          path: u.path,
                          name: u.name,
                          url: u.safeUpdateVersionUrl!,
                          side: u.side,
                          currentVersion: u.currentVersionLabel,
                          newVersion: u.safeUpdateVersionNumber
                        }
                      ])
                    }
                  >
                    <ArrowUpIcon size={13} />
                    <span>
                      {t.safeUpdateAvailable} ({u.safeUpdateVersionNumber})
                    </span>
                  </button>
                ) : u.hasAnyNewer && u.latestIsMtr4Risk ? (
                  <span className="badge badge-warn-subtle">{t.onlyMtr4Newer}</span>
                ) : (
                  <span className="badge badge-neutral">
                    <CheckIcon size={12} />
                    <span>{t.upToDate}</span>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Custom / External Files Modrinth Reverse-Lookup Results */}
      {customScannedOnce && (
        <div className="stack-sm custom-scan-section">
          <hr className="divider" />
          <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
            <strong className="section-title-sm">
              {lang === "zh"
                ? `自訂檔案反查結果（共掃描 ${customTotalCount} 項，顯示 ${customFindings.length} 條提示）`
                : `Custom File Scan Results (${customTotalCount} scanned, ${customFindings.length} alert(s))`}
            </strong>
          </div>

          {customFindings.length === 0 ? (
            <p className="muted-sm">
              {lang === "zh"
                ? "目前沒有未忽略的自訂檔案對應提示。"
                : "No active Modrinth matches or alerts for custom files."}
            </p>
          ) : (
            <div className="update-list">
              {customFindings.map((f) => {
                const isLocalNewer = f.lookup.status === "local_newer";
                const targetVer = f.lookup.recommendedVersion || f.lookup.latestCompatibleVersion;
                return (
                  <div
                    key={f.path}
                    className={`update-row ${isLocalNewer ? "custom-finding-warn" : ""}`}
                  >
                    <div className="update-row-info">
                      <div className="row-gap wrap-row">
                        <strong>{f.name}</strong>
                        <span className="badge badge-neutral">
                          {f.kind === "mod" ? t.tabMods : t.tabRps}
                        </span>
                        <span className={`badge ${isLocalNewer ? "badge-warn-subtle" : "badge-both"}`}>
                          {f.lookup.matchedBy === "sha512"
                            ? "SHA-512"
                            : lang === "zh"
                              ? "名稱比對"
                              : "Name Match"}
                        </span>
                        {targetVer?.isMtr4Risk && (
                          <span className="badge badge-danger">
                            <AlertIcon size={12} />
                            <span>{t.mtr4RiskBadge}</span>
                          </span>
                        )}
                      </div>
                      <p className="muted-sm" style={{ margin: "0.25rem 0 0" }}>
                        {lang === "zh" ? f.lookup.messageZh : f.lookup.messageEn}
                      </p>
                      {f.lookup.project && (
                        <div className="muted-sm" style={{ marginTop: "0.2rem" }}>
                          <a
                            href={targetVer?.url || f.lookup.project.pageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link"
                          >
                            <span>
                              Modrinth: {f.lookup.project.title}
                              {targetVer ? ` (${targetVer.version_number})` : ""}
                            </span>
                            <ExternalLinkIcon size={12} />
                          </a>
                        </div>
                      )}
                      {isDevMode && (
                        <div className="dev-meta-line mono break-word">
                          {f.path} · {f.filename}
                          {f.hash ? ` · sha512=${f.hash.slice(0, 12)}…` : ""}
                        </div>
                      )}
                    </div>

                    <div className="row-gap wrap-row">
                      {!isLocalNewer && f.lookup.canSwitchToModrinth && targetVer && (
                        <button
                          type="button"
                          className="btn btn-sm btn-success btn-nowrap"
                          onClick={() => handleSwitchCustomFindingToModrinth(f)}
                        >
                          <CheckIcon size={13} />
                          <span>{t.switchToModrinthBtn}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-nowrap"
                        disabled={dismissBusyPath === f.path}
                        onClick={() => void handleDismissCustomFinding(f)}
                      >
                        {t.dismissAlertBtn}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Cross-Device Dismissed Items List (Collapsed by default) */}
      <details className="dismissed-disclosure">
        <summary className="dismissed-summary">
          <span>
            {t.dismissedItemsLabel} ({dismissedScans.length})
          </span>
          <ChevronDownIcon size={15} className="details-chevron" />
        </summary>
        <div className="dismissed-body">
          {dismissedScans.length === 0 ? (
            <p className="muted-sm" style={{ margin: 0 }}>
              {lang === "zh" ? "目前沒有已忽略的提示項目。" : "No dismissed items."}
            </p>
          ) : (
            <div className="update-list">
              {dismissedScans.map((rec) => (
                <div key={rec.path} className="update-row">
                  <div className="update-row-info">
                    <div className="row-gap wrap-row">
                      <strong>{rec.name}</strong>
                      <span className="badge badge-neutral">
                        {rec.kind === "mod" ? t.tabMods : t.tabRps}
                      </span>
                    </div>
                    <div className="muted-sm mono break-word">
                      {rec.path} · {rec.dismissedBy} · {new Date(rec.dismissedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={dismissBusyPath === rec.path}
                    onClick={() => void handleRestoreDismissedScan(rec)}
                  >
                    {t.restoreAlertBtn}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
