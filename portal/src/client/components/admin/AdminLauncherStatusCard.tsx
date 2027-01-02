import React, { useEffect, useMemo, useState } from "react";
import { LAUNCHER_GUIDES } from "../../../shared/launchers";
import type {
  Lang,
  LauncherVerifiedMap,
  LauncherVerifiedStatus,
  PortalConfig
} from "../../../shared/types";
import { api } from "../../api";
import { CheckIcon } from "../Icons";

interface AdminLauncherStatusCardProps {
  lang: Lang;
  config: PortalConfig;
  isOffline?: boolean;
  isPreviewing?: boolean;
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function AdminLauncherStatusCard({
  lang,
  config,
  isOffline = false,
  isPreviewing = false,
  onSaved,
  onDirtyChange,
  onToast
}: AdminLauncherStatusCardProps) {
  const writeLocked = isOffline || isPreviewing;

  const [launcherMap, setLauncherMap] = useState<LauncherVerifiedMap>(() => ({
    ...(config.launcherVerifiedStatus || {})
  }));
  const [launcherSearch, setLauncherSearch] = useState("");
  const [savingLaunchers, setSavingLaunchers] = useState(false);

  useEffect(() => {
    if (config.launcherVerifiedStatus) {
      setLauncherMap({ ...config.launcherVerifiedStatus });
    }
  }, [config.launcherVerifiedStatus]);

  const dirtyLauncherIds = useMemo(() => {
    const base = config.launcherVerifiedStatus || {};
    return LAUNCHER_GUIDES.filter((l) => (launcherMap[l.id] || "untested") !== (base[l.id] || "untested")).map(
      (l) => l.id
    );
  }, [config.launcherVerifiedStatus, launcherMap]);

  useEffect(() => {
    onDirtyChange?.(dirtyLauncherIds.length > 0);
  }, [dirtyLauncherIds.length, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const visibleLaunchers = useMemo(() => {
    const q = launcherSearch.trim().toLowerCase();
    if (!q) return LAUNCHER_GUIDES;
    return LAUNCHER_GUIDES.filter(
      (l) =>
        l.id.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.nameZh.toLowerCase().includes(q)
    );
  }, [launcherSearch]);

  const handleSaveLauncherStatuses = async () => {
    if (writeLocked || savingLaunchers || dirtyLauncherIds.length === 0) return;
    setSavingLaunchers(true);
    try {
      const patch: Record<string, LauncherVerifiedStatus> = {};
      for (const id of dirtyLauncherIds) {
        patch[id] = launcherMap[id] || "untested";
      }
      const res = await api.adminUpdateLauncherStatus({ statuses: patch });
      setLauncherMap(res.launcherVerifiedStatus);
      onToast(
        lang === "zh"
          ? `已更新 ${res.changedCount} 款啟動器實測狀態！`
          : `Updated ${res.changedCount} launcher status(es)!`,
        "ok"
      );
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update failed", "err");
    } finally {
      setSavingLaunchers(false);
    }
  };

  return (
    <section className={`card stack-md ${dirtyLauncherIds.length > 0 ? "vis-admin-card-dirty" : ""}`}>
      <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
        <div className="min-w-0">
          <div className="row-gap wrap-row">
            <h3 className="section-title-sm" style={{ margin: 0 }}>
              {lang === "zh"
                ? `啟動器實測狀態管理（${LAUNCHER_GUIDES.length} 款）`
                : `Launcher Verification Status (${LAUNCHER_GUIDES.length} Launchers)`}
            </h3>
            {dirtyLauncherIds.length > 0 && (
              <span className="badge badge-warn-subtle vis-dirty-badge">
                {lang === "zh" ? `未儲存 (${dirtyLauncherIds.length})` : `Unsaved (${dirtyLauncherIds.length})`}
              </span>
            )}
          </div>
          <p className="muted-sm" style={{ margin: "0.2rem 0 0" }}>
            {lang === "zh"
              ? "即時同步至首頁指南摘要列與各啟動器徽章（已實測 / 待實測 / 異常待修）。"
              : "Syncs directly to the Home guide summary and launcher badges (Verified / Untested / Degraded)."}
          </p>
        </div>
        <div className="row-gap wrap-row">
          <input
            type="search"
            className="input input-sm"
            style={{ width: "180px" }}
            value={launcherSearch}
            onChange={(e) => setLauncherSearch(e.target.value)}
            placeholder={lang === "zh" ? "篩選啟動器..." : "Filter launchers..."}
          />
          <button
            type="button"
            className="btn btn-sm btn-primary btn-nowrap"
            disabled={writeLocked || savingLaunchers || dirtyLauncherIds.length === 0}
            onClick={() => void handleSaveLauncherStatuses()}
          >
            <CheckIcon size={14} />
            <span>
              {savingLaunchers
                ? lang === "zh"
                  ? "儲存中..."
                  : "Saving..."
                : lang === "zh"
                  ? `儲存狀態變更${dirtyLauncherIds.length > 0 ? ` (${dirtyLauncherIds.length})` : ""}`
                  : `Save Statuses${dirtyLauncherIds.length > 0 ? ` (${dirtyLauncherIds.length})` : ""}`}
            </span>
          </button>
        </div>
      </div>

      <div className="launcher-status-admin-grid">
        {visibleLaunchers.map((l) => {
          const curStatus = launcherMap[l.id] || "untested";
          return (
            <div key={l.id} className="launcher-status-admin-row">
              <div className="min-w-0">
                <strong className="launcher-status-admin-name">
                  {lang === "zh" ? l.nameZh : l.name}
                </strong>
                <span className="muted-xs">
                  {l.category === "auto"
                    ? lang === "zh"
                      ? "全自動"
                      : "Auto"
                    : lang === "zh"
                      ? "多實例"
                      : "Multi-instance"}
                </span>
              </div>
              <select
                className={`input input-sm launcher-status-select status-${curStatus}`}
                value={curStatus}
                disabled={writeLocked}
                aria-label={`${l.name} status`}
                onChange={(e) =>
                  setLauncherMap((prev) => ({
                    ...prev,
                    [l.id]: e.target.value as LauncherVerifiedStatus
                  }))
                }
              >
                <option value="untested">{lang === "zh" ? "待實測" : "Untested"}</option>
                <option value="verified">{lang === "zh" ? "已實測" : "Verified"}</option>
                <option value="issue">{lang === "zh" ? "異常待修" : "Degraded"}</option>
              </select>
            </div>
          );
        })}
      </div>
    </section>
  );
}
