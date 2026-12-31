import React, { useEffect, useState } from "react";
import type { Lang, PortalConfig, ServerConnectionResponse } from "../../../shared/types";
import { api } from "../../api";
import { AlertIcon, CheckIcon, ServerIcon } from "../Icons";
import { AdminLauncherStatusCard } from "./AdminLauncherStatusCard";

export interface UseAdminServerInfoArgs {
  lang: Lang;
  serverInfo: ServerConnectionResponse | null;
  isOffline: boolean;
  onServerInfoChange: (info: ServerConnectionResponse) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminServerInfo({
  lang,
  serverInfo,
  isOffline,
  onServerInfoChange,
  onToast
}: UseAdminServerInfoArgs) {
  // Server connection info editor state (synced with App offline status — never stored in localStorage)
  const [srvAddress, setSrvAddress] = useState(serverInfo?.address ?? "");
  const [srvBackupAddress, setSrvBackupAddress] = useState(serverInfo?.backupAddress ?? "");
  const [srvNoteZh, setSrvNoteZh] = useState(serverInfo?.noteZh ?? "");
  const [srvNoteEn, setSrvNoteEn] = useState(serverInfo?.noteEn ?? "");
  const [srvHelperUrl, setSrvHelperUrl] = useState(serverInfo?.helperUrl ?? "");
  const [srvSaving, setSrvSaving] = useState(false);
  const [srvError, setSrvError] = useState("");
  const isOnline = !isOffline;

  const isSrvInfoDirty = Boolean(
    serverInfo?.authorized &&
      (srvAddress.trim() !== (serverInfo.address ?? "").trim() ||
        srvBackupAddress.trim() !== (serverInfo.backupAddress ?? "").trim() ||
        srvNoteZh.trim() !== (serverInfo.noteZh ?? "").trim() ||
        srvNoteEn.trim() !== (serverInfo.noteEn ?? "").trim() ||
        srvHelperUrl.trim() !== (serverInfo.helperUrl ?? "").trim())
  );

  useEffect(() => {
    if (serverInfo?.authorized) {
      setSrvAddress(serverInfo.address ?? "");
      setSrvBackupAddress(serverInfo.backupAddress ?? "");
      setSrvNoteZh(serverInfo.noteZh ?? "");
      setSrvNoteEn(serverInfo.noteEn ?? "");
      setSrvHelperUrl(serverInfo.helperUrl ?? "");
    }
  }, [serverInfo]);

  const handleSaveServerInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const msg =
        lang === "zh"
          ? "目前處於離線狀態，無法儲存伺服器連線設定，請恢復網絡後再試。"
          : "You are currently offline. Reconnect to save server connection settings.";
      setSrvError(msg);
      onToast(msg, "err");
      return;
    }
    setSrvError("");
    setSrvSaving(true);
    try {
      const res = await api.adminUpdateServerInfo({
        address: srvAddress.trim(),
        backupAddress: srvBackupAddress.trim(),
        noteZh: srvNoteZh.trim(),
        noteEn: srvNoteEn.trim(),
        helperUrl: srvHelperUrl.trim()
      });
      onServerInfoChange(res.serverInfo);
      onToast(
        lang === "zh"
          ? "伺服器連線設定已儲存，並已寫入操作審計紀錄！"
          : "Server connection settings saved and logged to Audit Log!",
        "ok"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save server info";
      setSrvError(msg);
      onToast(msg, "err");
    } finally {
      setSrvSaving(false);
    }
  };

  return {
    srvAddress,
    setSrvAddress,
    srvBackupAddress,
    setSrvBackupAddress,
    srvNoteZh,
    setSrvNoteZh,
    srvNoteEn,
    setSrvNoteEn,
    srvHelperUrl,
    setSrvHelperUrl,
    srvSaving,
    srvError,
    isOnline,
    isSrvInfoDirty,
    handleSaveServerInfo
  };
}

export type AdminServerInfoState = ReturnType<typeof useAdminServerInfo>;

interface AdminServerInfoPanelProps {
  lang: Lang;
  config: PortalConfig;
  serverInfo: ServerConnectionResponse | null;
  isOffline: boolean;
  isPreviewing: boolean;
  state: AdminServerInfoState;
  onRefreshAll: () => void;
  onSiteContentDirtyChange: (dirty: boolean) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function AdminServerInfoPanel({
  lang,
  config,
  serverInfo,
  isOffline,
  isPreviewing,
  state,
  onRefreshAll,
  onSiteContentDirtyChange,
  onToast
}: AdminServerInfoPanelProps) {
  const {
    srvAddress,
    setSrvAddress,
    srvBackupAddress,
    setSrvBackupAddress,
    srvNoteZh,
    setSrvNoteZh,
    srvNoteEn,
    setSrvNoteEn,
    srvHelperUrl,
    setSrvHelperUrl,
    srvSaving,
    srvError,
    isOnline,
    handleSaveServerInfo
  } = state;

  const isServerInfoDirty =
    srvAddress.trim() !== (serverInfo?.address ?? "").trim() ||
    srvBackupAddress.trim() !== (serverInfo?.backupAddress ?? "").trim() ||
    srvNoteZh.trim() !== (serverInfo?.noteZh ?? "").trim() ||
    srvNoteEn.trim() !== (serverInfo?.noteEn ?? "").trim() ||
    srvHelperUrl.trim() !== (serverInfo?.helperUrl ?? "").trim();

  return (
    <div className="stack-md">
      <section className={`card stack-md ${isServerInfoDirty ? "vis-admin-card-dirty" : ""}`}>
        <div className="section-toolbar">
          <div className="row-gap wrap-row">
            <h2 className="section-title icon-heading">
              <ServerIcon size={17} />
              <span>{lang === "zh" ? "伺服器連線設定 (Server IP)" : "Server Connection Settings"}</span>
            </h2>
            {isServerInfoDirty && (
              <span className="badge badge-warn-subtle vis-dirty-badge">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          {serverInfo?.updatedAt && (
            <span className="muted-sm">
              {lang === "zh" ? "最後更新：" : "Last updated: "}
              {new Date(serverInfo.updatedAt).toLocaleString(lang === "zh" ? "zh-HK" : "en-US")}
              {serverInfo.updatedBy ? ` · ${serverInfo.updatedBy}` : ""}
            </span>
          )}
        </div>
        <p className="muted-sm">
          {lang === "zh"
            ? "此處設定僅會於後端嚴格開放予「已批核會員」與管理員查看；訪客與待批核帳號絕不會收到任何真實 IP 或輔助連結。每次儲存均會寫入操作審計紀錄並通知私人管理員 Discord。"
            : "Strictly restricted on the backend to approved members and staff. Guests and pending accounts never receive any real IP or helper URL. Every save is recorded in the immutable Audit Log and sent to the private admin Discord webhook."}
        </p>

        {!isOnline && (
          <div className="alert alert-warn" role="alert">
            <div className="alert-title-row">
              <AlertIcon size={15} />
              <strong>
                {lang === "zh"
                  ? "目前處於離線狀態，暫不可儲存設定"
                  : "You are offline — saving is currently disabled"}
              </strong>
            </div>
            <p>
              {lang === "zh"
                ? "請確認網絡連線恢復後再點擊儲存。"
                : "Please reconnect to the internet before saving changes."}
            </p>
          </div>
        )}

        {srvError && (
          <div className="alert alert-danger" role="alert">
            {srvError}
          </div>
        )}

        <form className="stack-md" onSubmit={handleSaveServerInfo}>
          <label className="field">
            <span>
              {lang === "zh"
                ? "主連線位址（可留空；留空時首頁顯示「管理員尚未設定主連線位址」）"
                : 'Primary Server Address (optional; leave blank to show "Server address has not been configured yet.")'}
            </span>
            <input
              className="input mono"
              type="text"
              maxLength={200}
              value={srvAddress}
              onChange={(e) => setSrvAddress(e.target.value)}
              placeholder="play.example.com"
            />
          </label>

          <label className="field">
            <span>
              {lang === "zh"
                ? "備用／動態位址含 Port（可選，留空時前端完全隱藏）"
                : "Backup / Dynamic Address with Port (optional; hidden when empty)"}
            </span>
            <input
              className="input mono"
              type="text"
              maxLength={200}
              value={srvBackupAddress}
              onChange={(e) => setSrvBackupAddress(e.target.value)}
              placeholder="node.example.com:25565"
            />
          </label>

          <div className="two-col-grid">
            <label className="field">
              <span>
                {lang === "zh"
                  ? "中文連線備註／開服提示（可清空）"
                  : "Chinese Connection Note (optional, clear to hide)"}
              </span>
              <textarea
                className="input"
                rows={3}
                maxLength={400}
                value={srvNoteZh}
                onChange={(e) => setSrvNoteZh(e.target.value)}
                placeholder={
                  lang === "zh"
                    ? "伺服器按需開啟，如顯示離線請於 Discord 通知管理員開服"
                    : "Optional Traditional Chinese note shown in Chinese mode"
                }
              />
            </label>

            <label className="field">
              <span>
                {lang === "zh"
                  ? "英文連線備註／開服提示（可清空）"
                  : "English Connection Note (optional, clear to hide)"}
              </span>
              <textarea
                className="input"
                rows={3}
                maxLength={400}
                value={srvNoteEn}
                onChange={(e) => setSrvNoteEn(e.target.value)}
                placeholder="Server starts on demand. If offline, ping an admin on Discord."
              />
            </label>
          </div>

          <label className="field">
            <span>
              {lang === "zh"
                ? "輔助開服／狀態連結（可選 https:// 網址，留空時前端完全隱藏）"
                : "Optional Status / Start Helper URL (https://..., hidden when empty)"}
            </span>
            <input
              className="input mono"
              type="url"
              maxLength={500}
              value={srvHelperUrl}
              onChange={(e) => setSrvHelperUrl(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <div className="row-gap wrap-row">
            <button
              type="submit"
              className="btn btn-primary btn-nowrap"
              disabled={srvSaving || !isOnline || isPreviewing || !isServerInfoDirty}
            >
              <CheckIcon size={14} />
              <span>
                {srvSaving
                  ? lang === "zh"
                    ? "儲存中..."
                    : "Saving..."
                  : !isOnline
                    ? lang === "zh"
                      ? "離線中（不可儲存）"
                      : "Offline (Cannot Save)"
                    : lang === "zh"
                      ? "儲存伺服器連線設定"
                      : "Save Server Connection"}
              </span>
            </button>
          </div>
        </form>
      </section>

      <AdminLauncherStatusCard
        lang={lang}
        config={config}
        isOffline={isOffline}
        isPreviewing={isPreviewing}
        onSaved={onRefreshAll}
        onDirtyChange={onSiteContentDirtyChange}
        onToast={onToast}
      />
    </div>
  );
}
