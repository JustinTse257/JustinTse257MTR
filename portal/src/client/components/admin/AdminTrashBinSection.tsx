import { useState } from "react";
import type { Lang, TrashedSuggestionRecord } from "../../../shared/types";
import { api } from "../../api";
import { getDict } from "../../i18n";
import { getCachedAdminTrash, getRamCacheEpoch, setCachedAdminTrash } from "../../ramCache";
import { RefreshIcon, TrashIcon } from "../Icons";
import { ModalDialog } from "../ModalDialog";
import type { TrashedSuggestionItem } from "./adminTypes";

export interface UseAdminTrashArgs {
  lang: Lang;
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminTrash({ lang, onRefreshAll, onToast }: UseAdminTrashArgs) {
  // 7-Day Soft-Delete Trash Bin state
  const [trashItems, setTrashItems] = useState<TrashedSuggestionItem[]>(
    () => getCachedAdminTrash() || []
  );
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashBusyIssue, setTrashBusyIssue] = useState<number | "purge" | null>(null);
  const [trashConfirmDelete, setTrashConfirmDelete] = useState<TrashedSuggestionRecord | null>(null);

  const loadTrash = async () => {
    const reqEpoch = getRamCacheEpoch();
    setTrashLoading(true);
    try {
      const res = await api.adminListTrash();
      if (getRamCacheEpoch() !== reqEpoch) return;
      const items = res.items || [];
      setCachedAdminTrash(items, reqEpoch);
      setTrashItems(items);
    } catch {
      // non-fatal
    } finally {
      setTrashLoading(false);
    }
  };

  const handleRestoreTrash = async (rec: TrashedSuggestionRecord) => {
    setTrashBusyIssue(rec.issueNumber);
    try {
      await api.adminRestoreTrash(rec.issueNumber);
      onToast(
        lang === "zh"
          ? `已將建議 #${rec.issueNumber}「${rec.targetName}」還原回待審核（pending）`
          : `Restored suggestion #${rec.issueNumber} "${rec.targetName}" back to pending`,
        "ok"
      );
      await loadTrash();
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Restore failed", "err");
    } finally {
      setTrashBusyIssue(null);
    }
  };

  const handlePermanentDeleteTrash = async (rec: TrashedSuggestionRecord) => {
    setTrashBusyIssue(rec.issueNumber);
    try {
      const res = await api.adminPermanentDeleteTrash(rec.issueNumber);
      setTrashConfirmDelete(null);
      onToast(
        lang === "zh"
          ? `已永久刪除 #${rec.issueNumber}${res.deletedAsset ? " 並清理暫存附件" : ""}`
          : `Permanently deleted #${rec.issueNumber}${res.deletedAsset ? " and removed staging asset" : ""}`,
        "ok"
      );
      await loadTrash();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Permanent delete failed", "err");
    } finally {
      setTrashBusyIssue(null);
    }
  };

  const handlePurgeExpiredTrash = async () => {
    setTrashBusyIssue("purge");
    try {
      const res = await api.adminPurgeExpiredTrash();
      onToast(
        lang === "zh"
          ? `已清理 ${res.purgedCount} 項超過 7 日的過期項目`
          : `Purged ${res.purgedCount} expired item(s) older than 7 days`,
        "ok"
      );
      await loadTrash();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Purge failed", "err");
    } finally {
      setTrashBusyIssue(null);
    }
  };

  return {
    trashItems,
    trashLoading,
    trashBusyIssue,
    trashConfirmDelete,
    setTrashConfirmDelete,
    loadTrash,
    handleRestoreTrash,
    handlePermanentDeleteTrash,
    handlePurgeExpiredTrash
  };
}

export type AdminTrashState = ReturnType<typeof useAdminTrash>;

interface AdminTrashBinSectionProps {
  lang: Lang;
  state: AdminTrashState;
}

export function AdminTrashBinSection({ lang, state }: AdminTrashBinSectionProps) {
  const t = getDict(lang);
  const {
    trashItems,
    trashLoading,
    trashBusyIssue,
    setTrashConfirmDelete,
    loadTrash,
    handleRestoreTrash,
    handlePurgeExpiredTrash
  } = state;

  return (
    <div className="trash-section-box">
      <div className="section-toolbar">
        <h3 className="section-title-sm icon-heading">
          <TrashIcon size={15} />
          <span>
            {lang === "zh"
              ? `回收桶（7 日內可還原）(${trashItems.length})`
              : `Trash Bin (7-Day Recovery) (${trashItems.length})`}
          </span>
        </h3>
        <div className="row-gap wrap-row">
          <button
            type="button"
            className="btn btn-xs btn-ghost btn-nowrap"
            disabled={trashLoading}
            onClick={() => void loadTrash()}
          >
            <RefreshIcon size={12} />
            <span>{t.refresh}</span>
          </button>
          <button
            type="button"
            className="btn btn-xs btn-danger btn-nowrap"
            disabled={trashBusyIssue === "purge" || !trashItems.some((item) => item.expired)}
            onClick={() => void handlePurgeExpiredTrash()}
          >
            <TrashIcon size={12} />
            <span>
              {lang === "zh" ? "清理超過 7 日過期項目" : "Purge Expired (>7 Days)"}
            </span>
          </button>
        </div>
      </div>
      <p className="muted-sm" style={{ margin: 0 }}>
        {lang === "zh"
          ? "被拒絕的建議與暫存附件會先保留 7 日反悔期，不會立即刪檔。一鍵還原會將建議救回「待審核（pending）」狀態，絕不自動批准發佈。"
          : 'Declined suggestions and their staging attachments are kept for 7 days before deletion. Restoring returns them to "pending" (never auto-published).'}
      </p>

      {trashItems.length === 0 ? (
        <p className="muted-note" style={{ margin: 0 }}>
          {lang === "zh" ? "回收桶目前為空。" : "Trash bin is empty."}
        </p>
      ) : (
        <div className="stack-sm">
          {trashItems.map((rec) => (
            <article
              key={rec.issueNumber}
              className={`trash-card ${rec.expired ? "trash-card-expired" : ""}`}
            >
              <div className="board-item-head">
                <div className="row-gap wrap-row">
                  <strong>
                    #{rec.issueNumber} {rec.targetName}
                  </strong>
                  <span className={`badge ${rec.expired ? "badge-danger" : "badge-warn-subtle"}`}>
                    {rec.expired
                      ? lang === "zh"
                        ? "已超過 7 日（可清理）"
                        : "Expired (>7d)"
                      : lang === "zh"
                        ? `尚餘 ${rec.remainingDays} 日`
                        : `${rec.remainingDays}d left`}
                  </span>
                  {rec.attachmentAssetName && (
                    <span className="badge badge-neutral">
                      {lang === "zh" ? "含暫存附件" : "Has Staging File"}: {rec.attachmentAssetName}
                    </span>
                  )}
                </div>
                <span className="muted-xs">
                  {rec.trashedBy} · {new Date(rec.trashedAt).toLocaleString()}
                </span>
              </div>
              {rec.declineReason && (
                <p className="muted-sm" style={{ margin: 0 }}>
                  {t.declineReasonLabel} {rec.declineReason}
                </p>
              )}
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  disabled={trashBusyIssue !== null}
                  onClick={() => void handleRestoreTrash(rec)}
                >
                  <RefreshIcon size={12} />
                  <span>
                    {lang === "zh" ? "一鍵還原（回待審核）" : "Restore to Pending"}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-nowrap"
                  disabled={trashBusyIssue !== null}
                  onClick={() => setTrashConfirmDelete(rec)}
                >
                  <TrashIcon size={12} />
                  <span>{lang === "zh" ? "永久刪除" : "Delete Permanently"}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

interface AdminTrashConfirmModalProps {
  lang: Lang;
  state: AdminTrashState;
}

export function AdminTrashConfirmModal({ lang, state }: AdminTrashConfirmModalProps) {
  const t = getDict(lang);
  const { trashConfirmDelete, setTrashConfirmDelete, trashBusyIssue, handlePermanentDeleteTrash } = state;

  return (
    <ModalDialog
      open={Boolean(trashConfirmDelete)}
      title={lang === "zh" ? "確認永久刪除回收桶項目？" : "Permanently Delete Trashed Item?"}
      onClose={() => setTrashConfirmDelete(null)}
      closeLabel={t.close}
    >
      {trashConfirmDelete && (
        <div className="stack-md">
          <div className="alert alert-danger" role="alert">
            <strong>
              {lang === "zh"
                ? `即將永久刪除建議 #${trashConfirmDelete.issueNumber}「${trashConfirmDelete.targetName}」`
                : `About to permanently delete suggestion #${trashConfirmDelete.issueNumber} "${trashConfirmDelete.targetName}"`}
            </strong>
            <p style={{ margin: "0.35rem 0 0" }}>
              {trashConfirmDelete.attachmentAssetId
                ? lang === "zh"
                  ? `此操作會同時刪除 GitHub Release 暫存附件（${trashConfirmDelete.attachmentAssetName || `#${trashConfirmDelete.attachmentAssetId}`}），刪除後無法再還原，並會寫入審計紀錄。`
                  : `This will permanently delete the GitHub Release staging asset (${trashConfirmDelete.attachmentAssetName || `#${trashConfirmDelete.attachmentAssetId}`}) and cannot be undone. This action is recorded in the Audit Log.`
                : lang === "zh"
                  ? "此操作會將該項目自 7 日回收桶永久移除，且會寫入審計紀錄。"
                  : "This will permanently remove this record from the 7-day Trash Bin and log the action."}
            </p>
          </div>
          <div className="row-gap wrap-row">
            <button
              type="button"
              className="btn btn-secondary btn-nowrap"
              autoFocus
              onClick={() => setTrashConfirmDelete(null)}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-nowrap"
              disabled={trashBusyIssue !== null}
              onClick={() => void handlePermanentDeleteTrash(trashConfirmDelete)}
            >
              <TrashIcon size={14} />
              <span>{lang === "zh" ? "確認永久刪除" : "Confirm Permanent Delete"}</span>
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
