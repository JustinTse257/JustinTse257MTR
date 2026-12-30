import React, { useState } from "react";
import type { BatchOperation, Lang, PackInventory } from "../../../shared/types";
import { formatUnsupOptionDescription } from "../../../shared/mtr3";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../../shared/sideOptional";
import { api } from "../../api";
import { getDict } from "../../i18n";
import { AlertIcon, ExternalLinkIcon, PackageIcon, RocketIcon } from "../Icons";
import { findDuplicateMatch } from "./adminHelpers";
import type { ExternalAddKind, ExternalPrefillPayload, ModSide, RpMode } from "./adminTypes";

export interface UseAdminExternalAddArgs {
  lang: Lang;
  isOwner: boolean;
  pushQueue: (ops: BatchOperation[]) => void;
  onSetSavingDraft: (saving: boolean) => void;
  onSetImportingExternal: (busy: boolean) => void;
  onSetImportWorkflowUrl: (url: string | null) => void;
  onReloadDrafts: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminExternalAdd({
  lang,
  isOwner,
  pushQueue,
  onSetSavingDraft,
  onSetImportingExternal,
  onSetImportWorkflowUrl,
  onReloadDrafts,
  onToast
}: UseAdminExternalAddArgs) {
  const [extKind, setExtKind] = useState<ExternalAddKind>("rp_auto");
  const [extUrl, setExtUrl] = useState("");
  const [extName, setExtName] = useState("");
  const [extOptional, setExtOptional] = useState(false);
  const [extOptDefault, setExtOptDefault] = useState(true);
  const [extOptDesc, setExtOptDesc] = useState("");
  const [extDraftOwnerOnly, setExtDraftOwnerOnly] = useState(false);

  const prefillExternal = (payload: ExternalPrefillPayload) => {
    setExtName(payload.name);
    setExtKind(payload.kind);
    if (payload.optional !== undefined) {
      setExtOptional(payload.optional);
    }
  };

  const handleAddExternal = (e: React.FormEvent) => {
    e.preventDefault();
    const url = extUrl.trim();
    if (!url) return;
    const name = extName.trim() || undefined;
    const isRp = extKind === "rp_auto" || extKind === "rp_optional";
    const formattedOptDesc = extOptional
      ? formatUnsupOptionDescription({
          kind: isRp ? "resourcepack" : "mod",
          rpMode: extKind === "rp_optional" ? "optional" : "auto",
          baseDescription: extOptDesc.trim() || name || ""
        })
      : undefined;
    const optPayload = extOptional
      ? {
          optional: true as const,
          optional_default: extOptDefault,
          optional_description: formattedOptDesc || undefined
        }
      : {};
    let op: BatchOperation;
    if (extKind === "rp_auto") op = { op: "url_add_rp_auto", url, name, ...optPayload };
    else if (extKind === "rp_optional") op = { op: "url_add_rp_optional", url, name, ...optPayload };
    else if (extKind === "curseforge") op = { op: "curseforge_add", url, name, side: "both" };
    else if (extKind === "mod_client") {
      op = {
        op: "url_add_mod",
        url,
        name,
        side: "client",
        ...optPayload
      };
    } else if (extKind === "mod_server") {
      op = { op: "url_add_mod", url, name, side: "server" };
    } else {
      op = { op: "url_add_mod", url, name, side: "both", ...optPayload };
    }
    pushQueue([op]);
    setExtUrl("");
    setExtName("");
    setExtOptional(extKind === "mod_client");
    setExtOptDesc("");
  };

  const handleSaveExternalAsDraft = async () => {
    const url = extUrl.trim();
    const name = extName.trim();
    if (!name && !url) {
      onToast(lang === "zh" ? "請先填寫項目名稱或連結再暫存草稿" : "Enter a name or URL before saving as draft", "err");
      return;
    }
    const isMod =
      extKind === "mod_both" || extKind === "mod_client" || extKind === "mod_server" || extKind === "curseforge";
    onSetSavingDraft(true);
    try {
      await api.adminCreateDraft({
        kind: isMod ? "mod" : "resourcepack",
        name: name || url,
        sourceType: extKind === "curseforge" ? "curseforge" : "url",
        url,
        side: isMod ? (extKind === "mod_client" ? "client" : extKind === "mod_server" ? "server" : "both") : undefined,
        rpMode: !isMod ? (extKind === "rp_optional" ? "optional" : "auto") : undefined,
        optionDefault: extOptDefault,
        optionDescription: extOptDesc.trim() || undefined,
        ownerOnly: isOwner ? extDraftOwnerOnly : false
      });
      onToast(
        lang === "zh"
          ? "已暫存為未決定草稿（僅存於 PORTAL_KV，不會寫入倉庫或待發佈隊列）"
          : "Saved as undecided draft (PORTAL_KV only, isolated from publish queue)",
        "ok"
      );
      setExtUrl("");
      setExtName("");
      setExtOptDesc("");
      setExtDraftOwnerOnly(false);
      void onReloadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save draft", "err");
    } finally {
      onSetSavingDraft(false);
    }
  };

  const handleBackgroundImportExternal = async () => {
    const cleanUrl = extUrl.trim();
    if (!cleanUrl) {
      onToast(lang === "zh" ? "請先貼上外部雲端下載連結" : "Please paste an external download URL first", "err");
      return;
    }
    const isMod =
      extKind === "mod_both" || extKind === "mod_client" || extKind === "mod_server" || extKind === "curseforge";
    const assetType: "mod" | "resourcepack" = isMod ? "mod" : "resourcepack";
    const side: ModSide = extKind === "mod_client" ? "client" : extKind === "mod_server" ? "server" : "both";
    const rpMode: RpMode = extKind === "rp_optional" ? "optional" : "auto";
    const rawStem = extName.trim();
    const targetFilename = rawStem
      ? rawStem.endsWith(".jar") || rawStem.endsWith(".zip")
        ? rawStem
        : `${rawStem}.${isMod ? "jar" : "zip"}`
      : undefined;

    onSetImportingExternal(true);
    try {
      const res = await api.adminImportExternalAsset({
        assetUrl: cleanUrl,
        assetType,
        targetFilename,
        rpMode,
        side,
        optional: assetType === "resourcepack" ? extOptional : side !== "server" ? extOptional : false,
        optionDefault: extOptDefault,
        optionDescription: extOptDesc.trim() || undefined
      });
      onSetImportWorkflowUrl(res.workflowUrl);
      setExtUrl("");
      setExtName("");
      onToast(
        lang === "zh"
          ? "已觸發 GitHub Actions 背景拉取與驗檔，完成後將自動匯入並推送！"
          : "GitHub Actions background import triggered! It will validate and commit automatically.",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Background import failed", "err");
    } finally {
      onSetImportingExternal(false);
    }
  };

  return {
    extKind,
    setExtKind,
    extUrl,
    setExtUrl,
    extName,
    setExtName,
    extOptional,
    setExtOptional,
    extOptDefault,
    setExtOptDefault,
    extOptDesc,
    setExtOptDesc,
    extDraftOwnerOnly,
    setExtDraftOwnerOnly,
    prefillExternal,
    handleAddExternal,
    handleSaveExternalAsDraft,
    handleBackgroundImportExternal
  };
}

export type AdminExternalAddState = ReturnType<typeof useAdminExternalAdd>;

interface AdminExternalAddTabProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  hidden: boolean;
  savingDraft: boolean;
  importingExternal: boolean;
  importWorkflowUrl: string | null;
  pack: PackInventory | null;
  queue: BatchOperation[];
  state: AdminExternalAddState;
}

export function AdminExternalAddTab({
  lang,
  isOwner,
  isOffline,
  hidden,
  savingDraft,
  importingExternal,
  importWorkflowUrl,
  pack,
  queue,
  state
}: AdminExternalAddTabProps) {
  const t = getDict(lang);
  const {
    extKind,
    setExtKind,
    extUrl,
    setExtUrl,
    extName,
    setExtName,
    extOptional,
    setExtOptional,
    extOptDefault,
    setExtOptDefault,
    extOptDesc,
    setExtOptDesc,
    extDraftOwnerOnly,
    setExtDraftOwnerOnly,
    handleAddExternal,
    handleSaveExternalAsDraft,
    handleBackgroundImportExternal
  } = state;

  return (
    <div
      role="tabpanel"
      aria-labelledby="add-tab-external"
      hidden={hidden}
      className="stack-md"
    >
      <section className="card stack-sm">
        <h2 className="section-title">{t.externalUrlTitle}</h2>
        <p className="muted-sm" style={{ margin: 0 }}>
          {lang === "zh"
            ? "支援自動背景拉取超大檔案（>95 MB）：直連網址、GitHub Release、Google Drive 公開連結、Dropbox、Pixeldrain（百度網盤等需登入網盤需手動處理）。"
            : "Supports background auto-fetch for large files (>95 MB): Direct URL, GitHub Release, public Google Drive, Dropbox, Pixeldrain (login-walled drives require manual handling)."}
        </p>
        {(() => {
          const extDup = findDuplicateMatch(pack, queue, lang, extName, extUrl);
          return extDup ? (
            <div className="alert alert-warn alert-inline" role="status">
              <AlertIcon size={14} />
              <span>{extDup}</span>
            </div>
          ) : null;
        })()}
        <form className="stack-sm" onSubmit={handleAddExternal}>
          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="ext-kind-select">{lang === "zh" ? "加入類型" : "Operation Type"}</label>
              <select
                id="ext-kind-select"
                className="input"
                value={extKind}
                onChange={(e) => {
                  const v = e.target.value as ExternalAddKind;
                  setExtKind(v);
                  setExtOptional(v === "mod_client");
                }}
              >
                <option value="rp_auto">{t.rpAuto} (.zip URL)</option>
                <option value="rp_optional">{t.rpOptional} (.zip URL)</option>
                <option value="mod_both">{lang === "zh" ? "外部直鏈模組（客戶端及伺服器端）" : "Direct Mod URL (Client & Server)"}</option>
                <option value="mod_client">{lang === "zh" ? "外部直鏈模組（客戶端）" : "Direct Mod URL (Client)"}</option>
                <option value="mod_server">{lang === "zh" ? "外部直鏈模組（伺服器端／免玩家下載）" : "Direct Mod URL (Server / No Client Download)"}</option>
                <option value="curseforge">CurseForge Mod URL</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ext-name-input">{lang === "zh" ? "顯示名稱（可留空自動產生）" : "Display Name (optional)"}</label>
              <input
                id="ext-name-input"
                type="text"
                className="input"
                value={extName}
                onChange={(e) => setExtName(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ext-url-input">URL</label>
            <input
              id="ext-url-input"
              type="url"
              className="input"
              value={extUrl}
              onChange={(e) => setExtUrl(e.target.value)}
              placeholder={
                lang === "zh"
                  ? "https://drive.google.com/file/d/... 或 https://github.com/..."
                  : "https://drive.google.com/file/d/... or https://github.com/..."
              }
              required
            />
          </div>
          {extKind === "mod_server" && <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>}
          {(extKind === "mod_client" ||
            extKind === "mod_both" ||
            extKind === "rp_auto" ||
            extKind === "rp_optional") && (
            <div className="optional-box stack-sm">
              {extKind === "mod_both" && extOptional && (
                <p className="muted-sm">{bothOptionalWarning(lang)}</p>
              )}
              <div className="field">
                <label htmlFor="ext-install-mode">{t.installModeLabel}</label>
                <select
                  id="ext-install-mode"
                  className="input"
                  value={extOptional ? "optional" : "required"}
                  onChange={(e) => setExtOptional(e.target.value === "optional")}
                >
                  <option value="optional">{t.installModeOptional}</option>
                  <option value="required">{t.installModeRequired}</option>
                </select>
              </div>
              {extOptional && (
                <>
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={extOptDefault}
                      onChange={(e) => setExtOptDefault(e.target.checked)}
                    />
                    <span>{t.optionalDefaultLabel}</span>
                  </label>
                  <input
                    type="text"
                    className="input input-sm"
                    value={extOptDesc}
                    onChange={(e) => setExtOptDesc(e.target.value)}
                    placeholder={t.optionalDescLabel}
                    maxLength={200}
                  />
                </>
              )}
            </div>
          )}
          {isOwner && (
            <label className="check-inline">
              <input
                type="checkbox"
                checked={extDraftOwnerOnly}
                onChange={(e) => setExtDraftOwnerOnly(e.target.checked)}
              />
              <span className="muted-sm">
                {lang === "zh"
                  ? "暫存草稿時設為「僅 Owner 可見」"
                  : "Mark as Owner-only when saving as draft"}
              </span>
            </label>
          )}
          <div className="row-gap wrap-row">
            <button type="submit" className="btn btn-primary btn-nowrap">
              + {t.addToQueue}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-nowrap"
              disabled={savingDraft || isOffline || (!extName.trim() && !extUrl.trim())}
              onClick={() => void handleSaveExternalAsDraft()}
            >
              <PackageIcon size={14} />
              <span>
                {savingDraft
                  ? lang === "zh"
                    ? "暫存中..."
                    : "Saving..."
                  : lang === "zh"
                    ? "暫存為未決定草稿"
                    : "Save as Undecided Draft"}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-nowrap"
              disabled={importingExternal || isOffline}
              onClick={() => void handleBackgroundImportExternal()}
            >
              <RocketIcon size={14} />
              <span>
                {importingExternal
                  ? lang === "zh"
                    ? "觸發背景拉取中..."
                    : "Triggering Import..."
                  : lang === "zh"
                    ? "背景拉取並匯入（GitHub Actions）"
                    : "Background Import (GitHub Actions)"}
              </span>
            </button>
          </div>
          {importWorkflowUrl && (
            <div className="alert alert-ok">
              <a href={importWorkflowUrl} target="_blank" rel="noreferrer" className="text-link">
                <span>
                  {lang === "zh"
                    ? "已觸發背景拉取工作流，點此查看 GitHub Actions 進度"
                    : "Background import workflow triggered — view GitHub Actions run"}
                </span>
                <ExternalLinkIcon size={12} />
              </a>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
