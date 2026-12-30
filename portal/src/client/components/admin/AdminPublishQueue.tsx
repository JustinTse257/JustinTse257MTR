import type { BatchOperation, Lang, PortalConfig } from "../../../shared/types";
import { getDict } from "../../i18n";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  ExternalLinkIcon,
  ListIcon,
  RefreshIcon,
  RocketIcon
} from "../Icons";
import { ModalDialog } from "../ModalDialog";
import { describeBatchOp } from "./adminHelpers";
import type { AternosResultState } from "./adminTypes";

interface AdminPublishQueueProps {
  lang: Lang;
  config: PortalConfig;
  isOwner: boolean;
  isDevMode: boolean;
  isOffline: boolean;
  isPreviewing: boolean;
  showQueueSidebar: boolean;
  queue: BatchOperation[];
  queueUndoSnapshot: BatchOperation[] | null;
  mobileQueueOpen: boolean;
  publishing: boolean;
  aternosResult: AternosResultState | null;
  whatsappModal: string | null;
  onSetMobileQueueOpen: (open: boolean) => void;
  onRemoveQueueAt: (idx: number) => void;
  onClearQueueWithUndo: () => void;
  onUndoQueueRemoval: () => void;
  onPublishBatch: () => void;
  onCloseAternosResult: () => void;
  onCloseWhatsappModal: () => void;
  onCopy: (text: string, label?: string) => void;
}

export function AdminPublishQueue({
  lang,
  config,
  isOwner,
  isDevMode,
  isOffline,
  isPreviewing,
  showQueueSidebar,
  queue,
  queueUndoSnapshot,
  mobileQueueOpen,
  publishing,
  aternosResult,
  whatsappModal,
  onSetMobileQueueOpen,
  onRemoveQueueAt,
  onClearQueueWithUndo,
  onUndoQueueRemoval,
  onPublishBatch,
  onCloseAternosResult,
  onCloseWhatsappModal,
  onCopy
}: AdminPublishQueueProps) {
  const t = getDict(lang);

  return (
    <>
      {/* Persistent Batch Publish Queue Sidebar (Desktop sticky, only on pack-related tabs) */}
      {showQueueSidebar && (
        <aside className="card queue-sidebar queue-sidebar-sticky">
          <div className="section-toolbar">
            <h3 className="section-title-sm icon-heading">
              <ListIcon size={15} />
              <span>
                {t.queueTitle} ({queue.length})
              </span>
            </h3>
            <div className="row-gap wrap-row">
              {queueUndoSnapshot && (
                <button type="button" className="btn btn-xs btn-secondary btn-nowrap" onClick={onUndoQueueRemoval}>
                  <RefreshIcon size={12} />
                  <span>{lang === "zh" ? "撤銷移除" : "Undo"}</span>
                </button>
              )}
              {queue.length > 0 && (
                <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={onClearQueueWithUndo}>
                  {t.clearQueue}
                </button>
              )}
            </div>
          </div>

          {queue.length === 0 ? (
            <p className="muted-note">{t.queueEmpty}</p>
          ) : (
            <ul className="queue-list">
              {queue.map((op, i) => (
                <li key={i} className="queue-item">
                  <span className="queue-label">{describeBatchOp(op, lang, isDevMode)}</span>
                  <button
                    type="button"
                    className="btn-icon-sm"
                    onClick={() => onRemoveQueueAt(i)}
                    aria-label={lang === "zh" ? "從隊列移除" : "Remove from queue"}
                  >
                    <CloseIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={queue.length === 0 || publishing || isOffline || isPreviewing}
            onClick={onPublishBatch}
          >
            <RocketIcon size={15} />
            <span>{publishing ? t.publishing : t.publishAllBtn}</span>
          </button>
        </aside>
      )}

      {/* Mobile Bottom Floating Queue Bar (<768px, only shown when queue has items on pack tabs) */}
      {showQueueSidebar && queue.length > 0 && (
        <div className="mobile-queue-bar" role="region" aria-label={t.queueTitle}>
          <button
            type="button"
            className="mobile-queue-summary"
            onClick={() => onSetMobileQueueOpen(true)}
          >
            <ListIcon size={15} />
            <span>
              {t.queueTitle} ({queue.length})
            </span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm btn-nowrap"
            disabled={publishing || isOffline || isPreviewing}
            onClick={onPublishBatch}
          >
            <RocketIcon size={14} />
            <span>{publishing ? t.publishing : lang === "zh" ? "立即發佈" : "Publish"}</span>
          </button>
        </div>
      )}

      {/* Mobile Queue Detail Modal */}
      <ModalDialog
        open={mobileQueueOpen}
        title={`${t.queueTitle} (${queue.length})`}
        onClose={() => onSetMobileQueueOpen(false)}
        closeLabel={t.close}
      >
        <div className="stack-md">
          <div className="row-gap wrap-row" style={{ justifyContent: "flex-end" }}>
            {queueUndoSnapshot && (
              <button type="button" className="btn btn-xs btn-secondary btn-nowrap" onClick={onUndoQueueRemoval}>
                <RefreshIcon size={12} />
                <span>{lang === "zh" ? "撤銷移除" : "Undo"}</span>
              </button>
            )}
            {queue.length > 0 && (
              <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={onClearQueueWithUndo}>
                {t.clearQueue}
              </button>
            )}
          </div>
          {queue.length === 0 ? (
            <p className="muted-note">{t.queueEmpty}</p>
          ) : (
            <ul className="queue-list">
              {queue.map((op, i) => (
                <li key={i} className="queue-item">
                  <span className="queue-label">{describeBatchOp(op, lang, isDevMode)}</span>
                  <button
                    type="button"
                    className="btn-icon-sm"
                    onClick={() => onRemoveQueueAt(i)}
                    aria-label={lang === "zh" ? "從隊列移除" : "Remove from queue"}
                  >
                    <CloseIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={queue.length === 0 || publishing || isOffline || isPreviewing}
            onClick={onPublishBatch}
          >
            <RocketIcon size={15} />
            <span>{publishing ? t.publishing : t.publishAllBtn}</span>
          </button>
        </div>
      </ModalDialog>

      {/* Aternos Sync Checklist Modal */}
      <ModalDialog
        open={Boolean(aternosResult)}
        title={t.aternosModalTitle}
        onClose={onCloseAternosResult}
        closeLabel={t.close}
      >
        {aternosResult && (
          <div className="stack-md">
            {aternosResult.aternosTodos.length === 0 ? (
              <div className="alert alert-ok alert-inline">
                <CheckIcon size={16} />
                <span>{t.aternosNoChanges}</span>
              </div>
            ) : (
              <>
                <p>{t.aternosReminder}</p>
                <div className="aternos-list">
                  {aternosResult.aternosTodos.map((item, i) => (
                    <div key={i} className="aternos-row">
                      <div className="min-w-0">
                        <span className="badge badge-both">
                          {item.action === "add"
                            ? lang === "zh"
                              ? "新增"
                              : "ADD"
                            : item.action === "update"
                              ? lang === "zh"
                                ? "更新"
                                : "UPDATE"
                              : lang === "zh"
                                ? "移除"
                                : "REMOVE"}
                        </span>{" "}
                        <strong>{item.name}</strong>
                        <div className="muted-sm mono break-word">{item.detail}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost btn-nowrap"
                        onClick={() => onCopy(item.name)}
                      >
                        <CopyIcon size={12} />
                        <span>{t.copy}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="row-gap wrap-row">
              {isOwner && (
                <a
                  href={config.aternosModsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary btn-sm btn-nowrap"
                >
                  <span>{t.openAternos}</span>
                  <ExternalLinkIcon size={12} />
                </a>
              )}
              <a
                href={aternosResult.workflowUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm btn-nowrap"
              >
                <span>{t.openWorkflow}</span>
                <ExternalLinkIcon size={12} />
              </a>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* WhatsApp Bilingual Announcement Modal */}
      <ModalDialog
        open={Boolean(whatsappModal)}
        title={t.whatsappModalTitle}
        onClose={onCloseWhatsappModal}
        closeLabel={t.close}
      >
        {whatsappModal && (
          <div className="stack-md">
            <textarea className="input textarea mono" rows={8} readOnly value={whatsappModal} />
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-primary btn-nowrap"
                onClick={() => onCopy(whatsappModal, "WhatsApp")}
              >
                <CopyIcon size={14} />
                <span>{t.copy}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={onCloseWhatsappModal}>
                {t.close}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
}
