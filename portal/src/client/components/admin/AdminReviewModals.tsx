import React from "react";
import type { Lang, SuggestionItem } from "../../../shared/types";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../../shared/sideOptional";
import { DECLINE_PRESETS, getDict } from "../../i18n";
import { PackageIcon, SparklesIcon } from "../Icons";
import { ModalDialog } from "../ModalDialog";
import type { ModSide, RpMode } from "./adminTypes";

export interface AdminReviewModalsProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  declineTarget: SuggestionItem | null;
  declineReason: string;
  onSetDeclineTarget: (s: SuggestionItem | null) => void;
  onSetDeclineReason: (reason: string) => void;
  onConfirmDecline: (e: React.FormEvent) => void;
  approveTarget: SuggestionItem | null;
  approveSide: ModSide;
  approveOptional: boolean;
  approveRpMode: RpMode;
  approveRpOptional: boolean;
  approveOptDefault: boolean;
  approveOptDesc: string;
  approveDraftOwnerOnly: boolean;
  approveDescZh: string;
  approveDescEn: string;
  approveAiLoading: boolean;
  approveSubmitting: boolean;
  onSetApproveTarget: (s: SuggestionItem | null) => void;
  onSetApproveSide: (side: ModSide) => void;
  onSetApproveOptional: (opt: boolean) => void;
  onSetApproveRpMode: (mode: RpMode) => void;
  onSetApproveRpOptional: (opt: boolean) => void;
  onSetApproveOptDefault: (val: boolean) => void;
  onSetApproveOptDesc: (val: string) => void;
  onSetApproveDraftOwnerOnly: (val: boolean) => void;
  onSetApproveDescZh: (val: string) => void;
  onSetApproveDescEn: (val: string) => void;
  onGenerateApproveDesc: () => void;
  onSaveApproveAsDraft: () => void;
  onConfirmApprove: (e: React.FormEvent) => void;
}

export function AdminReviewModals({
  lang,
  isOwner,
  isOffline,
  declineTarget,
  declineReason,
  onSetDeclineTarget,
  onSetDeclineReason,
  onConfirmDecline,
  approveTarget,
  approveSide,
  approveOptional,
  approveRpMode,
  approveRpOptional,
  approveOptDefault,
  approveOptDesc,
  approveDraftOwnerOnly,
  approveDescZh,
  approveDescEn,
  approveAiLoading,
  approveSubmitting,
  onSetApproveTarget,
  onSetApproveSide,
  onSetApproveOptional,
  onSetApproveRpMode,
  onSetApproveRpOptional,
  onSetApproveOptDefault,
  onSetApproveOptDesc,
  onSetApproveDraftOwnerOnly,
  onSetApproveDescZh,
  onSetApproveDescEn,
  onGenerateApproveDesc,
  onSaveApproveAsDraft,
  onConfirmApprove
}: AdminReviewModalsProps) {
  const t = getDict(lang);

  return (
    <>
      {/* Decline Suggestion Modal */}
      <ModalDialog
        open={Boolean(declineTarget)}
        title={t.declineModalTitle}
        onClose={() => onSetDeclineTarget(null)}
        closeLabel={t.close}
      >
        {declineTarget && (
          <form className="stack-md" onSubmit={onConfirmDecline}>
            <p>
              {declineTarget.issueNumber ? `#${declineTarget.issueNumber} ` : ""}
              <strong>{declineTarget.targetName}</strong>
            </p>
            <div className="preset-chips">
              {DECLINE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => onSetDeclineReason(p.bilingual)}
                >
                  {lang === "zh" ? p.zh : p.en}
                </button>
              ))}
            </div>
            <textarea
              className="input textarea"
              rows={3}
              value={declineReason}
              onChange={(e) => onSetDeclineReason(e.target.value)}
              required
            />
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-danger btn-nowrap" disabled={isOffline}>
                {t.confirmDecline}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => onSetDeclineTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Pre-Approval Tweak Modal: configure side / optional / RP mode & formal bilingual description */}
      <ModalDialog
        open={Boolean(approveTarget)}
        title={lang === "zh" ? "批核並設定參數" : "Approve & Configure Parameters"}
        onClose={() => onSetApproveTarget(null)}
        closeLabel={t.close}
      >
        {approveTarget && (
          <form className="stack-md" onSubmit={onConfirmApprove}>
            <div>
              <strong>
                #{approveTarget.issueNumber} {approveTarget.targetName}
              </strong>
              {approveTarget.notes && (
                <p className="muted-sm" style={{ marginTop: "0.3rem" }}>
                  {lang === "zh" ? "玩家建議理由（僅供參考，不會覆蓋正式描述）：" : "Player note (reference only): "}
                  {approveTarget.notes}
                </p>
              )}
            </div>

            {approveTarget.type !== "resourcepack" ? (
              <>
                <div className="field">
                  <label htmlFor="approve-side">{lang === "zh" ? "模組安裝環境" : "Mod Environment"}</label>
                  <select
                    id="approve-side"
                    className="input"
                    value={approveSide}
                    onChange={(e) => {
                      const next = e.target.value as ModSide;
                      onSetApproveSide(next);
                      onSetApproveOptional(next === "client");
                    }}
                  >
                    <option value="both">{t.sideBoth}</option>
                    <option value="client">{t.sideClient}</option>
                    <option value="server">{t.sideServer}</option>
                  </select>
                </div>

                {approveTarget.type === "mod" && (
                  <>
                    {approveSide === "server" ? (
                      <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>
                    ) : (
                      <div className="field">
                        <label htmlFor="approve-install-mode">{t.installModeLabel}</label>
                        <select
                          id="approve-install-mode"
                          className="input"
                          value={approveOptional ? "optional" : "required"}
                          onChange={(e) => onSetApproveOptional(e.target.value === "optional")}
                        >
                          <option value="optional">{t.installModeOptional}</option>
                          <option value="required">{t.installModeRequired}</option>
                        </select>
                      </div>
                    )}
                    {approveSide !== "server" && approveOptional && (
                      <div className="optional-box stack-sm">
                        {approveSide === "both" && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={approveOptDefault}
                            onChange={(e) => onSetApproveOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={approveOptDesc}
                          onChange={(e) => onSetApproveOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="approve-rp-mode">{lang === "zh" ? "資源包套用模式" : "Resource Pack Mode"}</label>
                    <select
                      id="approve-rp-mode"
                      className="input"
                      value={approveRpMode}
                      onChange={(e) => onSetApproveRpMode(e.target.value as RpMode)}
                    >
                      <option value="auto">{t.rpAuto}</option>
                      <option value="optional">{t.rpOptional}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="approve-rp-opt">
                      {lang === "zh" ? "同步狀態（必定 / 可選）" : "Sync State (Required / Optional)"}
                    </label>
                    <select
                      id="approve-rp-opt"
                      className="input"
                      value={approveRpOptional ? "optional" : "required"}
                      onChange={(e) => onSetApproveRpOptional(e.target.value === "optional")}
                    >
                      <option value="required">{t.installModeRequired}</option>
                      <option value="optional">{t.installModeOptional}</option>
                    </select>
                  </div>
                </div>
                {approveRpOptional && (
                  <div className="optional-box stack-sm">
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={approveOptDefault}
                        onChange={(e) => onSetApproveOptDefault(e.target.checked)}
                      />
                      <span>{t.optionalDefaultLabel}</span>
                    </label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={approveOptDesc}
                      onChange={(e) => onSetApproveOptDesc(e.target.value)}
                      placeholder={t.optionalDescLabel}
                      maxLength={200}
                    />
                  </div>
                )}
              </>
            )}

            <div className="stack-sm">
              <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
                <span className="muted-sm">
                  {lang === "zh"
                    ? "正式繁／英用途描述（可選項目若未自訂 unsup 說明會自動帶入）"
                    : "Formal bilingual description (fallback for unsup optional prompt)"}
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  disabled={approveAiLoading}
                  onClick={onGenerateApproveDesc}
                >
                  <SparklesIcon size={13} />
                  <span>
                    {approveAiLoading
                      ? lang === "zh"
                        ? "AI 生成中..."
                        : "Generating..."
                      : lang === "zh"
                        ? "AI 預填正式描述"
                        : "AI Prefill Description"}
                  </span>
                </button>
              </div>
              <input
                type="text"
                className="input"
                placeholder={lang === "zh" ? "繁體中文正式用途描述（選填）" : "Traditional Chinese description (optional)"}
                value={approveDescZh}
                onChange={(e) => onSetApproveDescZh(e.target.value)}
                maxLength={200}
              />
              <input
                type="text"
                className="input"
                placeholder={lang === "zh" ? "English formal purpose description (optional)" : "English formal description (optional)"}
                value={approveDescEn}
                onChange={(e) => onSetApproveDescEn(e.target.value)}
                maxLength={200}
              />
            </div>

            {isOwner && approveTarget.type !== "mod-update" && (
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={approveDraftOwnerOnly}
                  onChange={(e) => onSetApproveDraftOwnerOnly(e.target.checked)}
                />
                <span className="muted-sm">
                  {lang === "zh"
                    ? "暫存為草稿時設為「僅 Owner 可見」"
                    : "Mark as Owner-only when saving as draft"}
                </span>
              </label>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={approveSubmitting || isOffline}>
                {approveSubmitting
                  ? "..."
                  : lang === "zh"
                    ? "確認批核並加入隊列"
                    : "Confirm Approve & Queue"}
              </button>
              {approveTarget.type !== "mod-update" && (
                <button
                  type="button"
                  className="btn btn-secondary btn-nowrap"
                  disabled={approveSubmitting || isOffline}
                  onClick={() => void onSaveApproveAsDraft()}
                >
                  <PackageIcon size={14} />
                  <span>{lang === "zh" ? "暫存為未決定草稿" : "Save as Draft"}</span>
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => onSetApproveTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </>
  );
}
