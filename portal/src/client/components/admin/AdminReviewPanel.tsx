import React, { useState } from "react";
import type { BatchOperation, Lang, SuggestionItem } from "../../../shared/types";
import { formatUnsupOptionDescription } from "../../../shared/mtr3";
import { api } from "../../api";
import { DECLINE_PRESETS, getDict } from "../../i18n";
import { Avatar } from "../Avatar";
import { ArrowUpIcon, CheckIcon, ExternalLinkIcon, InboxIcon, RocketIcon } from "../Icons";
import type { ModSide, RpMode } from "./adminTypes";
import { AdminTrashBinSection, type AdminTrashState } from "./AdminTrashBinSection";

export interface UseAdminReviewArgs {
  lang: Lang;
  isOwner: boolean;
  pushQueue: (ops: BatchOperation[]) => void;
  onSetWhatsappModal: (msg: string | null) => void;
  onSetImportingExternal: (busy: boolean) => void;
  onSetImportWorkflowUrl: (url: string | null) => void;
  onReloadDrafts: () => Promise<void>;
  onReloadTrash: () => Promise<void>;
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminReview({
  lang,
  isOwner,
  pushQueue,
  onSetWhatsappModal,
  onSetImportingExternal,
  onSetImportWorkflowUrl,
  onReloadDrafts,
  onReloadTrash,
  onRefreshAll,
  onToast
}: UseAdminReviewArgs) {
  // Pre-approval tweak modal for suggestions (never overwrites formal description with player notes)
  const [approveTarget, setApproveTarget] = useState<SuggestionItem | null>(null);
  const [approveSide, setApproveSide] = useState<ModSide>("both");
  const [approveOptional, setApproveOptional] = useState(false);
  const [approveRpMode, setApproveRpMode] = useState<RpMode>("auto");
  const [approveRpOptional, setApproveRpOptional] = useState(false);
  const [approveOptDefault, setApproveOptDefault] = useState(true);
  const [approveOptDesc, setApproveOptDesc] = useState("");
  const [approveDraftOwnerOnly, setApproveDraftOwnerOnly] = useState(false);
  const [approveDescZh, setApproveDescZh] = useState("");
  const [approveDescEn, setApproveDescEn] = useState("");
  const [approveAiLoading, setApproveAiLoading] = useState(false);
  const [approveSubmitting, setApproveSubmitting] = useState(false);

  const [declineTarget, setDeclineTarget] = useState<SuggestionItem | null>(null);
  const [declineReason, setDeclineReason] = useState(DECLINE_PRESETS[0].bilingual);

  const openApproveModal = (s: SuggestionItem) => {
    setApproveTarget(s);
    const initialSide: ModSide =
      s.suggestedSide === "client" ? "client" : s.suggestedSide === "server" ? "server" : "both";
    setApproveSide(initialSide);
    setApproveOptional(
      initialSide === "client"
        ? s.suggestedOptional !== undefined
          ? Boolean(s.suggestedOptional)
          : true
        : initialSide === "both"
          ? Boolean(s.suggestedOptional)
          : false
    );
    setApproveRpMode(s.suggestedRpMode === "optional" ? "optional" : "auto");
    setApproveRpOptional(s.suggestedRpMode === "optional");
    setApproveOptDefault(true);
    setApproveOptDesc("");
    setApproveDraftOwnerOnly(false);
    setApproveDescZh("");
    setApproveDescEn("");
  };

  const handleGenerateApproveDesc = async () => {
    if (!approveTarget) return;
    setApproveAiLoading(true);
    try {
      const res = await api.adminGenerateDescription({
        name: approveTarget.targetName,
        kind: approveTarget.type === "resourcepack" ? "resourcepack" : "mod",
        existingZh: approveDescZh.trim() || undefined,
        existingEn: approveDescEn.trim() || undefined,
        save: false
      });
      if (res.zh) setApproveDescZh(res.zh);
      if (res.en) setApproveDescEn(res.en);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI generation failed", "err");
    } finally {
      setApproveAiLoading(false);
    }
  };

  const handleSaveApproveAsDraft = async () => {
    if (!approveTarget) return;
    const s = approveTarget;
    setApproveSubmitting(true);
    try {
      const isRp = s.type === "resourcepack";
      await api.adminCreateDraft({
        kind: isRp ? "resourcepack" : "mod",
        name: s.targetName,
        sourceType: s.targetUrl?.includes("modrinth.com/")
          ? "modrinth"
          : s.targetUrl?.includes("curseforge.com/")
            ? "curseforge"
            : s.attachmentAssetId
              ? "upload"
              : "url",
        url: s.targetUrl || "",
        side: !isRp ? approveSide : undefined,
        rpMode: isRp ? approveRpMode : undefined,
        optionDefault: approveOptDefault,
        optionDescription:
          approveOptDesc.trim() ||
          (approveDescZh.trim() && approveDescEn.trim()
            ? `${approveDescZh.trim()} / ${approveDescEn.trim()}`
            : approveDescZh.trim() || approveDescEn.trim() || undefined),
        descriptionZh: approveDescZh.trim() || undefined,
        descriptionEn: approveDescEn.trim() || undefined,
        notes: s.notes ? `建議 #${s.issueNumber}：${s.notes}` : `源自建議 #${s.issueNumber}`,
        attachmentAssetId: s.attachmentAssetId,
        attachmentAssetName: s.attachmentAssetName,
        attachmentReleaseTag: s.attachmentReleaseTag,
        ownerOnly: isOwner ? approveDraftOwnerOnly : false
      });
      setApproveTarget(null);
      onToast(
        lang === "zh"
          ? `已將建議 #${s.issueNumber} 暫存至未決定草稿區（不寫入倉庫亦不入待發佈隊列）`
          : `Saved suggestion #${s.issueNumber} to Undecided Drafts (isolated from publish queue)`,
        "ok"
      );
      void onReloadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save draft failed", "err");
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    const s = approveTarget;
    const decision = s.type === "mod-update" ? "updated" : "approved";
    setApproveSubmitting(true);
    try {
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, { decision });
      const rawFormalDesc =
        approveOptDesc.trim() ||
        (approveDescZh.trim() && approveDescEn.trim()
          ? `${approveDescZh.trim()} / ${approveDescEn.trim()}`
          : approveDescZh.trim() || approveDescEn.trim() || s.targetName);
      const isOptionalMod = approveSide !== "server" && approveOptional;
      const isOptionalRp = approveRpOptional;
      const formattedModDesc = isOptionalMod
        ? formatUnsupOptionDescription({ kind: "mod", baseDescription: rawFormalDesc })
        : undefined;
      const formattedRpDesc = isOptionalRp
        ? formatUnsupOptionDescription({
            kind: "resourcepack",
            rpMode: approveRpMode,
            baseDescription: rawFormalDesc
          })
        : undefined;

      if (s.targetUrl) {
        if (s.type === "mod-update" && s.modFile && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_update",
              path: s.modFile,
              name: s.targetName,
              url: s.targetUrl,
              side: approveSide
            }
          ]);
        } else if (s.type === "mod" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_add",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              meta_folder: "mods",
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "mod" && s.targetUrl.includes("curseforge.com/")) {
          pushQueue([
            {
              op: "curseforge_add",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "mod") {
          pushQueue([
            {
              op: "url_add_mod",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "resourcepack" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_add",
              url: s.targetUrl,
              name: s.targetName,
              meta_folder: approveRpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
              ...(isOptionalRp
                ? {
                    optional: true,
                    optional_default: approveOptDefault,
                    optional_description: formattedRpDesc
                  }
                : {})
            }
          ]);
        } else if (s.type === "resourcepack") {
          pushQueue([
            {
              op: approveRpMode === "auto" ? "url_add_rp_auto" : "url_add_rp_optional",
              url: s.targetUrl,
              name: s.targetName,
              ...(isOptionalRp
                ? {
                    optional: true,
                    optional_default: approveOptDefault,
                    optional_description: formattedRpDesc
                  }
                : {})
            }
          ]);
        }
      }
      setApproveTarget(null);
      onSetWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Resolve failed", "err");
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleApproveSuggestion = async (s: SuggestionItem, addToQueueAlso: boolean) => {
    if (addToQueueAlso) {
      openApproveModal(s);
      return;
    }
    const decision = s.type === "mod-update" ? "updated" : "approved";
    try {
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, { decision });
      onSetWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Resolve failed", "err");
    }
  };

  const handleApproveAndBackgroundImport = async (s: SuggestionItem) => {
    if (!s.targetUrl) {
      onToast(lang === "zh" ? "此建議未提供外部連結" : "This suggestion has no external URL", "err");
      return;
    }
    const assetType: "mod" | "resourcepack" = s.type === "resourcepack" ? "resourcepack" : "mod";
    const cleanStem = s.targetName.replace(/[/\\:*?"<>|]+/g, "_").trim();
    const targetFilename = cleanStem
      ? cleanStem.endsWith(".jar") || cleanStem.endsWith(".zip")
        ? cleanStem
        : `${cleanStem}.${assetType === "mod" ? "jar" : "zip"}`
      : undefined;
    const side: ModSide =
      s.suggestedSide === "client" ? "client" : s.suggestedSide === "server" ? "server" : "both";
    const optional =
      side === "client"
        ? s.suggestedOptional !== undefined
          ? s.suggestedOptional
          : true
        : side === "both"
          ? Boolean(s.suggestedOptional)
          : false;
    const rpMode: RpMode = s.suggestedRpMode === "optional" ? "optional" : "auto";

    onSetImportingExternal(true);
    try {
      const dispatchRes = await api.adminImportExternalAsset({
        assetUrl: s.targetUrl,
        assetType,
        targetFilename,
        suggestionId: s.issueNumber,
        rpMode,
        side,
        optional,
        skipAudit: true
      });
      onSetImportWorkflowUrl(dispatchRes.workflowUrl);
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, {
        decision: s.type === "mod-update" ? "updated" : "approved"
      });
      onSetWhatsappModal(res.whatsappMessage);
      onToast(
        lang === "zh"
          ? `已批准 #${s.issueNumber} 並觸發 GitHub Actions 背景拉取！`
          : `Approved #${s.issueNumber} and triggered GitHub Actions background import!`,
        "ok"
      );
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Background import failed", "err");
    } finally {
      onSetImportingExternal(false);
    }
  };

  const handleConfirmDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget || !declineReason.trim()) return;
    try {
      const res = await api.adminResolveSuggestion(declineTarget.id || declineTarget.issueNumber, {
        decision: "declined",
        reason: declineReason.trim()
      });
      setDeclineTarget(null);
      onSetWhatsappModal(res.whatsappMessage);
      onToast(
        lang === "zh"
          ? "已拒絕建議並移入 7 日回收桶（暫存附件保留 7 天，可隨時還原）"
          : "Suggestion declined and moved to 7-day Trash Bin (attachments kept for 7 days)",
        "ok"
      );
      void onReloadTrash();
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Decline failed", "err");
    }
  };

  return {
    approveTarget,
    setApproveTarget,
    approveSide,
    setApproveSide,
    approveOptional,
    setApproveOptional,
    approveRpMode,
    setApproveRpMode,
    approveRpOptional,
    setApproveRpOptional,
    approveOptDefault,
    setApproveOptDefault,
    approveOptDesc,
    setApproveOptDesc,
    approveDraftOwnerOnly,
    setApproveDraftOwnerOnly,
    approveDescZh,
    setApproveDescZh,
    approveDescEn,
    setApproveDescEn,
    approveAiLoading,
    approveSubmitting,
    declineTarget,
    setDeclineTarget,
    declineReason,
    setDeclineReason,
    handleGenerateApproveDesc,
    handleSaveApproveAsDraft,
    handleConfirmApprove,
    handleApproveSuggestion,
    handleApproveAndBackgroundImport,
    handleConfirmDecline
  };
}

export type AdminReviewState = ReturnType<typeof useAdminReview>;

interface AdminReviewPanelProps {
  lang: Lang;
  isOffline: boolean;
  importingExternal: boolean;
  pendingSuggestions: SuggestionItem[];
  reviewState: AdminReviewState;
  trashState: AdminTrashState;
}

export function AdminReviewPanel({
  lang,
  isOffline,
  importingExternal,
  pendingSuggestions,
  reviewState,
  trashState
}: AdminReviewPanelProps) {
  const t = getDict(lang);
  const {
    setDeclineTarget,
    setDeclineReason,
    handleApproveSuggestion,
    handleApproveAndBackgroundImport
  } = reviewState;

  return (
    <section className="card stack-md">
      <h2 className="section-title icon-heading">
        <InboxIcon size={17} />
        <span>
          {t.adminTabReview} ({pendingSuggestions.length})
        </span>
      </h2>
      {pendingSuggestions.length === 0 ? (
        <p className="muted-note">{lang === "zh" ? "目前沒有待審核嘅玩家建議。" : "No pending suggestions."}</p>
      ) : (
        <div className="board-list">
          {pendingSuggestions.map((s) => {
            const isFeedback = s.type === "feedback";
            const itemKey = s.id || String(s.issueNumber);
            return (
              <article key={itemKey} className="board-item">
                <div className="board-item-head">
                  <div className="board-item-title-row">
                    <span className="badge badge-neutral">
                      {s.type === "mod"
                        ? t.typeNewMod
                        : s.type === "resourcepack"
                          ? t.typeNewRp
                          : s.type === "mod-update"
                            ? t.typeModUpdate
                            : t.typeFeedback}
                    </span>
                    {s.subType && <span className="badge badge-both">{s.subType}</span>}
                    {s.privateToAdmins && (
                      <span className="badge badge-warn-subtle">
                        {lang === "zh" ? "僅管理員可見" : "Admin Only"}
                      </span>
                    )}
                    {s.issueUrl ? (
                      <a href={s.issueUrl} target="_blank" rel="noreferrer" className="issue-link">
                        #{s.issueNumber} {s.targetName}
                      </a>
                    ) : (
                      <strong className="issue-link">{s.targetName}</strong>
                    )}
                    {s.upvotes > 0 && (
                      <span className="upvote-pill">
                        <ArrowUpIcon size={12} />
                        <span>+{s.upvotes}</span>
                      </span>
                    )}
                  </div>
                  <div className="submitter-mini">
                    <Avatar
                      name={s.submitterName}
                      color={s.submitterAvatarColor}
                      src={s.submitterAvatarUrl}
                      size={22}
                    />
                    <span>{s.submitterName}</span>
                  </div>
                </div>
                {s.targetUrl && (
                  <p className="board-meta">
                    <a href={s.targetUrl} target="_blank" rel="noreferrer" className="text-link">
                      <span>{s.targetUrl}</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  </p>
                )}
                {s.notes && <p className="board-notes">{s.notes}</p>}
                {Array.isArray(s.kvAttachments) && s.kvAttachments.length > 0 && (
                  <div className="row-gap wrap-row">
                    {s.kvAttachments.map((att) => (
                      <a
                        key={att.id}
                        href={`/api/suggestions/attachments/${encodeURIComponent(att.id)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="badge badge-category text-link"
                      >
                        <span>{att.fileName}</span>
                        <ExternalLinkIcon size={11} />
                      </a>
                    ))}
                  </div>
                )}
                <div className="row-gap wrap-row">
                  {!isFeedback && (
                    <button
                      type="button"
                      className="btn btn-sm btn-success btn-nowrap"
                      onClick={() => handleApproveSuggestion(s, true)}
                    >
                      <CheckIcon size={13} />
                      <span>{lang === "zh" ? "批核並加入隊列" : "Approve & Queue"}</span>
                    </button>
                  )}
                  {!isFeedback && s.targetUrl && s.type !== "mod-update" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      disabled={importingExternal || isOffline}
                      onClick={() => void handleApproveAndBackgroundImport(s)}
                    >
                      <RocketIcon size={13} />
                      <span>
                        {lang === "zh"
                          ? "批准並背景拉取（GitHub Actions）"
                          : "Approve & Background Import (Actions)"}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    onClick={() => handleApproveSuggestion(s, false)}
                  >
                    <CheckIcon size={13} />
                    <span>
                      {isFeedback
                        ? lang === "zh"
                          ? "標記已處理"
                          : "Mark Resolved"
                        : lang === "zh"
                          ? "僅標記通過／已更新"
                          : "Mark Resolved Only"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger btn-nowrap"
                    onClick={() => {
                      setDeclineTarget(s);
                      setDeclineReason(DECLINE_PRESETS[0].bilingual);
                    }}
                  >
                    {lang === "zh" ? "拒絕（移入回收桶）" : "Decline (Move to Trash)"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 7-Day Soft-Delete Trash Bin */}
      <AdminTrashBinSection lang={lang} state={trashState} />
    </section>
  );
}
