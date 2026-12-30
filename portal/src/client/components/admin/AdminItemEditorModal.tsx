import React, { useState } from "react";
import type { BatchOperation, Lang, PackInventory } from "../../../shared/types";
import { formatUnsupOptionDescription, stripUnsupPrefix } from "../../../shared/mtr3";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../../shared/sideOptional";
import { api } from "../../api";
import { getDict } from "../../i18n";
import { RefreshIcon, SparklesIcon } from "../Icons";
import { ModalDialog } from "../ModalDialog";
import type { EditItemInput, EditItemTarget, RpMode } from "./adminTypes";

export interface UseAdminItemEditorArgs {
  lang: Lang;
  pack: PackInventory | null;
  pushQueue: (ops: BatchOperation[]) => void;
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminItemEditor({
  lang,
  pack,
  pushQueue,
  onRefreshAll,
  onToast
}: UseAdminItemEditorArgs) {
  const t = getDict(lang);

  // Unified full-field item editor modal (bilingual description + AI regenerate + optional settings + RP mode)
  const [editItemTarget, setEditItemTarget] = useState<EditItemTarget | null>(null);
  const [descZh, setDescZh] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descSaving, setDescSaving] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiNotice, setAiNotice] = useState("");
  const [optEnabled, setOptEnabled] = useState(false);
  const [optDefault, setOptDefault] = useState(true);
  const [optDesc, setOptDesc] = useState("");
  const [editRpMode, setEditRpMode] = useState<RpMode>("auto");

  const openUnifiedEditor = (item: EditItemInput) => {
    const packMatch =
      item.kind === "mod"
        ? pack?.mods.find((m) => m.path === item.path)
        : pack?.resourcePacks.find((r) => r.path === item.path);
    const resolvedSide = item.side ?? (packMatch && "side" in packMatch ? packMatch.side : undefined);
    const resolvedRpMode =
      item.rpMode ?? (packMatch && "mode" in packMatch ? packMatch.mode : undefined);
    const resolvedOpt = item.optional ?? Boolean(packMatch?.optional);
    const resolvedOptDefault = item.optionalDefault ?? (packMatch?.optionalDefault !== false);
    const resolvedOptDesc = item.optionalDescription ?? packMatch?.optionalDescription ?? "";
    const resolvedDescZh = item.descriptionZh ?? packMatch?.descriptionZh ?? "";
    const resolvedDescEn = item.descriptionEn ?? packMatch?.descriptionEn ?? "";
    const resolvedFilename = item.filename || packMatch?.filename || item.name;

    setEditItemTarget({
      path: item.path,
      name: item.name,
      filename: resolvedFilename,
      kind: item.kind,
      side: resolvedSide,
      rpMode: resolvedRpMode,
      modrinthProjectId: item.modrinthProjectId ?? packMatch?.modrinthProjectId,
      modrinthVersionId: item.modrinthVersionId ?? packMatch?.modrinthVersionId,
      initialOptional: resolvedOpt,
      initialOptDefault: resolvedOptDefault,
      initialOptDesc: resolvedOptDesc,
      initialRpMode: resolvedRpMode
    });
    setDescZh(resolvedDescZh);
    setDescEn(resolvedDescEn);
    setOptEnabled(resolvedOpt);
    setOptDefault(resolvedOptDefault);
    setOptDesc(stripUnsupPrefix(resolvedOptDesc));
    setEditRpMode(resolvedRpMode || "auto");
    setAiNotice("");
  };

  const handleAiGenerateDescription = async (regenerate = false) => {
    if (!editItemTarget) return;
    setAiGenerating(true);
    setAiNotice("");
    try {
      const res = await api.adminGenerateDescription({
        path: editItemTarget.path,
        name: editItemTarget.name,
        filename: editItemTarget.filename,
        kind: editItemTarget.kind,
        modrinthProjectId: editItemTarget.modrinthProjectId,
        modrinthVersionId: editItemTarget.modrinthVersionId,
        existingZh: regenerate ? undefined : descZh.trim() || undefined,
        existingEn: regenerate ? undefined : descEn.trim() || undefined,
        regenerate,
        save: false
      });
      if (res.zh) setDescZh(res.zh);
      if (res.en) setDescEn(res.en);
      const depInfo =
        res.requiredDependencies && res.requiredDependencies.length > 0
          ? lang === "zh"
            ? `（已參考必要前置：${res.requiredDependencies.join("、")}）`
            : ` (Required deps: ${res.requiredDependencies.join(", ")})`
          : "";
      if (!res.usedAi && res.fallbackReason) {
        setAiNotice(`${res.fallbackReason}${depInfo}`);
      } else {
        setAiNotice(
          lang === "zh"
            ? `已${regenerate ? "重新" : "自動"}生成雙語簡介${depInfo}，請檢查後點擊儲存。`
            : `${regenerate ? "Regenerated" : "Generated"} bilingual summary${depInfo} — review and click Save.`
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI generation failed", "err");
    } finally {
      setAiGenerating(false);
    }
  };

  const handleSaveUnifiedEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItemTarget) return;
    if (editItemTarget.kind === "mod" && optEnabled && editItemTarget.side === "server") {
      onToast(t.optionalBothBlocked, "err");
      return;
    }

    setDescSaving(true);
    try {
      // 1) Save bilingual descriptions directly to KV
      await api.adminSaveDescription({
        path: editItemTarget.path,
        zh: descZh.trim(),
        en: descEn.trim()
      });

      // 2) Queue packwiz optional / resource pack mode changes if modified
      const queuedOps: BatchOperation[] = [];
      const baseOptDesc =
        optDesc.trim() ||
        (descZh.trim() && descEn.trim()
          ? `${descZh.trim()} / ${descEn.trim()}`
          : descZh.trim() || descEn.trim() || editItemTarget.name);
      const formattedOptDesc = optEnabled
        ? formatUnsupOptionDescription({
            kind: editItemTarget.kind,
            rpMode: editItemTarget.kind === "resourcepack" ? editRpMode : undefined,
            baseDescription: baseOptDesc
          })
        : "";

      const optChanged =
        editItemTarget.side !== "server" &&
        (optEnabled !== editItemTarget.initialOptional ||
          (optEnabled &&
            (optDefault !== editItemTarget.initialOptDefault ||
              formattedOptDesc !== editItemTarget.initialOptDesc)));

      if (optChanged) {
        queuedOps.push({
          op: "set_optional",
          path: editItemTarget.path,
          name: editItemTarget.name,
          kind: editItemTarget.kind,
          side: editItemTarget.side,
          optional: optEnabled,
          default: optDefault,
          description: formattedOptDesc || undefined
        });
      }

      if (
        editItemTarget.kind === "resourcepack" &&
        editItemTarget.initialRpMode &&
        editRpMode !== editItemTarget.initialRpMode
      ) {
        queuedOps.push({
          op: "move_rp",
          from: editItemTarget.path,
          to_mode: editRpMode,
          name: editItemTarget.name
        });
      }

      if (queuedOps.length > 0) {
        pushQueue(queuedOps);
      }

      onToast(
        lang === "zh"
          ? queuedOps.length > 0
            ? `已儲存「${editItemTarget.name}」簡介，並將整合包變更加入待發佈隊列`
            : `已儲存「${editItemTarget.name}」設定與簡介`
          : queuedOps.length > 0
            ? `Saved description for ${editItemTarget.name} and queued pack changes`
            : `Saved settings for ${editItemTarget.name}`,
        "ok"
      );
      setEditItemTarget(null);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save item settings failed", "err");
    } finally {
      setDescSaving(false);
    }
  };

  return {
    editItemTarget,
    setEditItemTarget,
    descZh,
    setDescZh,
    descEn,
    setDescEn,
    descSaving,
    aiGenerating,
    aiNotice,
    optEnabled,
    setOptEnabled,
    optDefault,
    setOptDefault,
    optDesc,
    setOptDesc,
    editRpMode,
    setEditRpMode,
    openUnifiedEditor,
    handleAiGenerateDescription,
    handleSaveUnifiedEditor
  };
}

export type AdminItemEditorState = ReturnType<typeof useAdminItemEditor>;

interface AdminItemEditorModalProps {
  lang: Lang;
  isDevMode: boolean;
  isOffline: boolean;
  state: AdminItemEditorState;
}

export function AdminItemEditorModal({
  lang,
  isDevMode,
  isOffline,
  state
}: AdminItemEditorModalProps) {
  const t = getDict(lang);
  const {
    editItemTarget,
    setEditItemTarget,
    descZh,
    setDescZh,
    descEn,
    setDescEn,
    descSaving,
    aiGenerating,
    aiNotice,
    optEnabled,
    setOptEnabled,
    optDefault,
    setOptDefault,
    optDesc,
    setOptDesc,
    editRpMode,
    setEditRpMode,
    handleAiGenerateDescription,
    handleSaveUnifiedEditor
  } = state;

  return (
    <ModalDialog
      open={Boolean(editItemTarget)}
      title={lang === "zh" ? "編輯項目設定與簡介" : "Edit Item Settings & Description"}
      onClose={() => setEditItemTarget(null)}
      closeLabel={t.close}
    >
      {editItemTarget && (() => {
        const previewBase =
          optDesc.trim() ||
          (descZh.trim() && descEn.trim()
            ? `${descZh.trim()} / ${descEn.trim()}`
            : descZh.trim() || descEn.trim() || editItemTarget.name);
        const unsupPreview = optEnabled
          ? formatUnsupOptionDescription({
              kind: editItemTarget.kind,
              rpMode: editItemTarget.kind === "resourcepack" ? editRpMode : undefined,
              baseDescription: previewBase
            })
          : "";
        return (
          <form className="stack-md" onSubmit={handleSaveUnifiedEditor}>
            <div className="section-toolbar">
              <div className="min-w-0">
                <strong>{editItemTarget.name}</strong>
                {isDevMode && (
                  <div className="dev-meta-line mono break-word">
                    {editItemTarget.path} · {editItemTarget.filename}
                    {editItemTarget.side ? ` · side="${editItemTarget.side}"` : ""}
                  </div>
                )}
              </div>
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap"
                  onClick={() => void handleAiGenerateDescription(false)}
                  disabled={aiGenerating || isOffline}
                >
                  <SparklesIcon size={14} />
                  <span>{aiGenerating ? t.aiGenerating : t.aiGenerateBtn}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  onClick={() => void handleAiGenerateDescription(true)}
                  disabled={aiGenerating || isOffline}
                >
                  <RefreshIcon size={13} />
                  <span>{lang === "zh" ? "AI 重生" : "AI Regenerate"}</span>
                </button>
              </div>
            </div>

            {aiNotice && <div className="alert alert-ok">{aiNotice}</div>}

            <div className="field">
              <label htmlFor="edit-desc-zh">{t.descZhLabel}</label>
              <input
                id="edit-desc-zh"
                type="text"
                className="input"
                maxLength={200}
                value={descZh}
                onChange={(e) => setDescZh(e.target.value)}
                placeholder={lang === "zh" ? "留空則使用預設簡介" : "Leave empty for default summary"}
              />
            </div>

            <div className="field">
              <label htmlFor="edit-desc-en">{t.descEnLabel}</label>
              <input
                id="edit-desc-en"
                type="text"
                className="input"
                maxLength={200}
                value={descEn}
                onChange={(e) => setDescEn(e.target.value)}
                placeholder="Leave empty for default summary"
              />
            </div>

            {editItemTarget.kind === "resourcepack" && (
              <div className="field">
                <label htmlFor="edit-rp-mode">
                  {lang === "zh" ? "資源包套用模式（變更將加入待發佈隊列）" : "Resource Pack Mode (queued on change)"}
                </label>
                <select
                  id="edit-rp-mode"
                  className="input"
                  value={editRpMode}
                  onChange={(e) => setEditRpMode(e.target.value as "auto" | "optional")}
                >
                  <option value="auto">{t.rpAuto}</option>
                  <option value="optional">{t.rpOptional}</option>
                </select>
              </div>
            )}

            {editItemTarget.side === "server" ? (
              <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>
            ) : (
              <div className="optional-box stack-sm">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={optEnabled}
                    onChange={(e) => setOptEnabled(e.target.checked)}
                  />
                  <span>{t.optionalEnableLabel}</span>
                </label>
                {editItemTarget.side === "both" && optEnabled && (
                  <p className="muted-xs" style={{ margin: 0 }}>{bothOptionalWarning(lang)}</p>
                )}
                {optEnabled && (
                  <>
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={optDefault}
                        onChange={(e) => setOptDefault(e.target.checked)}
                      />
                      <span>{t.optionalDefaultLabel}</span>
                    </label>
                    <div className="field">
                      <label htmlFor="opt-mod-desc">{t.optionalDescLabel}</label>
                      <input
                        id="opt-mod-desc"
                        type="text"
                        className="input input-sm"
                        maxLength={200}
                        value={optDesc}
                        onChange={(e) => setOptDesc(e.target.value)}
                        placeholder={
                          lang === "zh"
                            ? "留空將自動套用上方雙語簡介並加上前綴"
                            : "Leave empty to use bilingual description with prefix"
                        }
                      />
                    </div>
                    {unsupPreview && (
                      <div className="unsup-preview-box">
                        <span className="muted-xs">
                          {lang === "zh" ? "更新器選項說明預覽：" : "Updater option preview:"}
                        </span>
                        <div className="mono muted-xs break-word">{unsupPreview}</div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={descSaving || isOffline}>
                {descSaving ? "..." : lang === "zh" ? "儲存設定與簡介" : "Save Settings & Description"}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setEditItemTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        );
      })()}
    </ModalDialog>
  );
}
