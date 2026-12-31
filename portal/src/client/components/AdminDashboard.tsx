import { useEffect, useMemo, useState } from "react";
import type { BatchOperation, PackCategory, PackDraftItem } from "../../shared/types";
import { DEFAULT_PACK_CATEGORIES } from "../../shared/visibilityDefaults";
import { api } from "../api";
import { getDict } from "../i18n";
import { getRamCacheEpoch, setCachedAdminDrafts } from "../ramCache";
import { AdminDraftsPanel } from "./AdminDraftsPanel";
import { AdminSiteContentPanel } from "./AdminSiteContentPanel";
import { AdminVisibilityPanel } from "./AdminVisibilityPanel";
import {
  BookOpenIcon,
  InboxIcon,
  ListIcon,
  PackageIcon,
  ServerIcon,
  ShieldIcon,
  UsersIcon,
  WrenchIcon
} from "./Icons";
import { AdminAddPanel } from "./admin/AdminAddPanel";
import { AdminAuditLogPanel, useAdminAuditLog } from "./admin/AdminAuditLogPanel";
import { useAdminExternalAdd } from "./admin/AdminExternalAddTab";
import { AdminItemEditorModal, useAdminItemEditor } from "./admin/AdminItemEditorModal";
import { AdminMembersModals, AdminMembersPanel, useAdminMembers } from "./admin/AdminMembersPanel";
import { AdminPackToolsPanel, useAdminPackTools } from "./admin/AdminPackToolsPanel";
import { AdminPublishQueue } from "./admin/AdminPublishQueue";
import { AdminReviewModals } from "./admin/AdminReviewModals";
import { AdminReviewPanel, useAdminReview } from "./admin/AdminReviewPanel";
import { AdminServerInfoPanel, useAdminServerInfo } from "./admin/AdminServerInfoPanel";
import { AdminTrashConfirmModal, useAdminTrash } from "./admin/AdminTrashBinSection";
import type {
  AdminAddTab,
  AdminDashboardProps,
  AdminSubTab,
  AternosResultState
} from "./admin/adminTypes";
import { useAdminBatchUpload } from "./admin/useAdminBatchUpload";
import { useAdminModrinthAdd } from "./admin/useAdminModrinthAdd";

export function AdminDashboard({
  lang,
  currentUser,
  config,
  pack,
  serverInfo,
  suggestions,
  initialTab = "members",
  isOffline = false,
  isPreviewing = false,
  onlineSyncVersion = 0,
  queue: controlledQueue,
  onQueueChange,
  onPreviewDraftVisibility,
  onRefreshAll,
  onServerInfoChange,
  onToggleDevMode,
  onToast,
  onCopy,
  onPendingCountChange,
  onUnsavedChangesChange
}: AdminDashboardProps) {
  const t = getDict(lang);
  const isOwner = currentUser.role === "owner";
  const isDevMode = isOwner && Boolean(currentUser.devMode);
  const [subTab, setSubTab] = useState<AdminSubTab>(
    initialTab === "external" ? "modrinth" : initialTab
  );
  const [addTab, setAddTab] = useState<AdminAddTab>(
    initialTab === "external" ? "upload" : "modrinth"
  );

  const packCategories: PackCategory[] = useMemo(
    () =>
      Array.isArray(pack?.categories) && pack.categories.length > 0
        ? pack.categories
        : DEFAULT_PACK_CATEGORIES.map((c, idx) => ({ ...c, order: idx })),
    [pack?.categories]
  );

  const [siteContentDirty, setSiteContentDirty] = useState(false);
  const [launcherStatusDirty, setLauncherStatusDirty] = useState(false);
  const [visSectionsDirty, setVisSectionsDirty] = useState(false);
  const [visItemsDirty, setVisItemsDirty] = useState(false);

  // Undecided Drafts (isolated in PORTAL_KV)
  const [drafts, setDrafts] = useState<PackDraftItem[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // Top-level persisted pending queue (falls back to local state if rendered standalone)
  const [localQueue, setLocalQueue] = useState<BatchOperation[]>([]);
  const queue = controlledQueue ?? localQueue;
  const setQueue = (
    updater: BatchOperation[] | ((prev: BatchOperation[]) => BatchOperation[]),
    immediate = false
  ) => {
    if (onQueueChange) {
      onQueueChange(updater, immediate);
    } else {
      setLocalQueue(updater);
    }
  };
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [queueUndoSnapshot, setQueueUndoSnapshot] = useState<BatchOperation[] | null>(null);
  const [aternosResult, setAternosResult] = useState<AternosResultState | null>(null);
  const [whatsappModal, setWhatsappModal] = useState<string | null>(null);

  // GitHub Actions multi-cloud background import state (shared across External Add & Review)
  const [importingExternal, setImportingExternal] = useState(false);
  const [importWorkflowUrl, setImportWorkflowUrl] = useState<string | null>(null);

  // Batch remove selection for Pack Items view
  const [selectedRemovePaths, setSelectedRemovePaths] = useState<Record<string, boolean>>({});

  const loadDrafts = async () => {
    const reqEpoch = getRamCacheEpoch();
    setDraftsLoading(true);
    try {
      const res = await api.adminListDrafts();
      if (getRamCacheEpoch() !== reqEpoch) return;
      const items = res.items || [];
      setCachedAdminDrafts(items, reqEpoch);
      setDrafts(items);
    } catch {
      // non-fatal
    } finally {
      setDraftsLoading(false);
    }
  };

  const pushQueue = (ops: BatchOperation[]) => {
    setQueueUndoSnapshot(null);
    setQueue((prev) => [...prev, ...ops]);
    onToast(
      lang === "zh" ? `已加入 ${ops.length} 項到待發佈隊列` : `Added ${ops.length} item(s) to batch queue`,
      "ok"
    );
  };

  const removeQueueAt = (idx: number) => {
    setQueue((prev) => {
      setQueueUndoSnapshot(prev);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const clearQueueWithUndo = () => {
    setQueue((prev) => {
      if (prev.length > 0) setQueueUndoSnapshot(prev);
      return [];
    });
  };

  const undoQueueRemoval = () => {
    if (!queueUndoSnapshot) return;
    setQueue(queueUndoSnapshot);
    setQueueUndoSnapshot(null);
    onToast(lang === "zh" ? "已還原待發佈隊列" : "Restored batch queue", "ok");
  };

  const handleDirectRemoveItem = (item: {
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
  }) => {
    pushQueue([
      {
        op: "remove",
        path: item.path,
        name: item.name,
        kind: item.kind,
        side: item.side
      }
    ]);
  };

  const queueBatchRemovals = () => {
    const ops: BatchOperation[] = [];
    for (const m of pack?.mods || []) {
      if (selectedRemovePaths[m.path]) {
        ops.push({ op: "remove", path: m.path, name: m.name, side: m.side, kind: "mod" });
      }
    }
    for (const rp of pack?.resourcePacks || []) {
      if (selectedRemovePaths[rp.path]) {
        ops.push({ op: "remove", path: rp.path, name: rp.name, kind: "resourcepack" });
      }
    }
    if (ops.length > 0) {
      pushQueue(ops);
      setSelectedRemovePaths({});
    }
  };

  const handlePublishBatch = async () => {
    if (queue.length === 0) return;
    setPublishing(true);
    try {
      const res = await api.adminBatchSync(queue, { clearQueue: true });
      setQueue([], true);
      setMobileQueueOpen(false);
      setAternosResult({ workflowUrl: res.workflowUrl, aternosTodos: res.aternosTodos });
      onToast(
        lang === "zh" ? "已送出全部變更，正在背景自動同步！" : "Changes submitted and syncing in the background!",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Publish failed", "err");
    } finally {
      setPublishing(false);
    }
  };

  // Domain state hooks (kept mounted across sub-tab switches to preserve unsaved/cache/search state)
  const serverInfoState = useAdminServerInfo({
    lang,
    serverInfo,
    isOffline,
    onServerInfoChange,
    onToast
  });

  const auditLogState = useAdminAuditLog(onToast);

  const membersState = useAdminMembers({
    lang,
    onPendingCountChange,
    onToast
  });

  const modrinthState = useAdminModrinthAdd({
    lang,
    isOwner,
    pushQueue,
    onSetSavingDraft: setSavingDraft,
    onReloadDrafts: loadDrafts,
    onToast
  });

  const externalState = useAdminExternalAdd({
    lang,
    isOwner,
    pushQueue,
    onSetSavingDraft: setSavingDraft,
    onSetImportingExternal: setImportingExternal,
    onSetImportWorkflowUrl: setImportWorkflowUrl,
    onReloadDrafts: loadDrafts,
    onToast
  });

  const batchUploadState = useAdminBatchUpload({
    lang,
    isOwner,
    isOffline,
    isPreviewing,
    pack,
    packCategories,
    queue,
    pushQueue,
    onPrefillExternal: externalState.prefillExternal,
    onReloadDrafts: loadDrafts,
    onToast
  });

  const packToolsState = useAdminPackTools({
    lang,
    isOffline,
    isPreviewing,
    pushQueue,
    onRefreshAll,
    onToast
  });

  const itemEditorState = useAdminItemEditor({
    lang,
    pack,
    pushQueue,
    onRefreshAll,
    onToast
  });

  const trashState = useAdminTrash({
    lang,
    onRefreshAll,
    onToast
  });

  const reviewState = useAdminReview({
    lang,
    isOwner,
    pushQueue,
    onSetWhatsappModal: setWhatsappModal,
    onSetImportingExternal: setImportingExternal,
    onSetImportWorkflowUrl: setImportWorkflowUrl,
    onReloadDrafts: loadDrafts,
    onReloadTrash: trashState.loadTrash,
    onRefreshAll,
    onToast
  });

  useEffect(() => {
    onUnsavedChangesChange?.(
      serverInfoState.isSrvInfoDirty ||
        siteContentDirty ||
        launcherStatusDirty ||
        visSectionsDirty ||
        visItemsDirty
    );
  }, [
    serverInfoState.isSrvInfoDirty,
    onUnsavedChangesChange,
    siteContentDirty,
    launcherStatusDirty,
    visItemsDirty,
    visSectionsDirty
  ]);

  useEffect(() => {
    return () => {
      onUnsavedChangesChange?.(false);
    };
  }, [onUnsavedChangesChange]);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    membersState.loadUsers();
    loadDrafts();
    packToolsState.loadDismissedScans();
    trashState.loadTrash();
  }, []);

  const pendingSuggestions = useMemo(() => suggestions.filter((s) => s.status === "pending"), [suggestions]);
  const showQueueSidebar =
    subTab === "modrinth" ||
    subTab === "external" ||
    subTab === "manage" ||
    subTab === "drafts" ||
    subTab === "review";

  return (
    <div className={`admin-layout ${showQueueSidebar ? "" : "admin-layout-no-queue"}`}>
      <div className="admin-main stack-md">
        {/* Owner-only cross-device Developer Mode toggle bar */}
        {isOwner && (
          <div className="card devmode-bar">
            <label className="devmode-toggle-row">
              <div className="min-w-0">
                <div className="row-gap wrap-row">
                  <strong>{t.devModeLabel}</strong>
                  <span className={`badge ${isDevMode ? "badge-danger" : "badge-neutral"}`}>
                    {isDevMode ? "ON" : "OFF"}
                  </span>
                </div>
                <p className="muted-sm">{t.devModeHint}</p>
              </div>
              <input
                type="checkbox"
                className="switch-input"
                checked={isDevMode}
                onChange={(e) => onToggleDevMode(e.target.checked)}
              />
            </label>
          </div>
        )}

        {/* Admin Sub-tabs */}
        <div className="card tab-bar-card">
          <div className="tablist wrap-tabs" role="tablist" aria-label="Admin sections">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "members"}
              className={`tab-btn ${subTab === "members" ? "active" : ""}`}
              onClick={() => setSubTab("members")}
            >
              <UsersIcon size={15} />
              <span>{t.adminTabMembers}</span>
              {membersState.pendingCount > 0 && (
                <span className="red-dot-badge">{membersState.pendingCount}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "modrinth" || subTab === "external"}
              className={`tab-btn ${subTab === "modrinth" || subTab === "external" ? "active" : ""}`}
              onClick={() => setSubTab("modrinth")}
            >
              <PackageIcon size={15} />
              <span>{lang === "zh" ? "新增模組／資源包" : "Add Mods / Packs"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "manage"}
              className={`tab-btn ${subTab === "manage" ? "active" : ""}`}
              onClick={() => setSubTab("manage")}
            >
              <WrenchIcon size={15} />
              <span>{lang === "zh" ? "整合包項目管理" : "Pack Items"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "drafts"}
              className={`tab-btn ${subTab === "drafts" ? "active" : ""}`}
              onClick={() => {
                setSubTab("drafts");
                void loadDrafts();
              }}
            >
              <PackageIcon size={15} />
              <span>{lang === "zh" ? "草稿區" : "Drafts"}</span>
              {drafts.length > 0 && <span className="count-pill">{drafts.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "review"}
              className={`tab-btn ${subTab === "review" ? "active" : ""}`}
              onClick={() => setSubTab("review")}
            >
              <InboxIcon size={15} />
              <span>{t.adminTabReview}</span>
              {pendingSuggestions.length > 0 && <span className="count-pill">{pendingSuggestions.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "server"}
              className={`tab-btn ${subTab === "server" ? "active" : ""}`}
              onClick={() => setSubTab("server")}
            >
              <ServerIcon size={15} />
              <span>{lang === "zh" ? "伺服器連線" : "Server Info"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "site_content"}
              className={`tab-btn ${subTab === "site_content" ? "active" : ""}`}
              onClick={() => setSubTab("site_content")}
            >
              <BookOpenIcon size={15} />
              <span>{lang === "zh" ? "網站內容" : "Site Content"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "visibility"}
              className={`tab-btn ${subTab === "visibility" ? "active" : ""}`}
              onClick={() => setSubTab("visibility")}
            >
              <ShieldIcon size={15} />
              <span>{lang === "zh" ? "頁面可見度" : "Visibility"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "audit"}
              className={`tab-btn ${subTab === "audit" ? "active" : ""}`}
              onClick={() => {
                setSubTab("audit");
                auditLogState.loadAuditLogs(0, false);
              }}
            >
              <ListIcon size={15} />
              <span>{lang === "zh" ? "操作紀錄" : "Audit Log"}</span>
            </button>
          </div>
        </div>

        {/* 1. Members Management */}
        {subTab === "members" && (
          <AdminMembersPanel
            lang={lang}
            isOwner={isOwner}
            isOffline={isOffline}
            state={membersState}
            onCopy={onCopy}
          />
        )}

        {/* 2. Unified Add Mods / Resource Packs (3 Tabs: Modrinth Search, Local Batch Upload, External URL) */}
        {(subTab === "modrinth" || subTab === "external") && (
          <AdminAddPanel
            lang={lang}
            isOwner={isOwner}
            isOffline={isOffline}
            isPreviewing={isPreviewing}
            addTab={addTab}
            onSetAddTab={setAddTab}
            savingDraft={savingDraft}
            importingExternal={importingExternal}
            importWorkflowUrl={importWorkflowUrl}
            pack={pack}
            packCategories={packCategories}
            queue={queue}
            pushQueue={pushQueue}
            modrinthState={modrinthState}
            batchUploadState={batchUploadState}
            externalState={externalState}
          />
        )}

        {/* 4. Existing Inventory + Check Mod Updates + Scan Custom Files */}
        {subTab === "manage" && (
          <div className="stack-md">
            <AdminPackToolsPanel
              lang={lang}
              isDevMode={isDevMode}
              state={packToolsState}
              pushQueue={pushQueue}
            />

            <AdminVisibilityPanel
              mode="items_only"
              lang={lang}
              isOwner={isOwner}
              users={membersState.users}
              isOffline={isOffline}
              isPreviewing={isPreviewing}
              onlineSyncVersion={onlineSyncVersion}
              pack={pack}
              isDevMode={isDevMode}
              selectedRemovePaths={selectedRemovePaths}
              onToggleRemovePath={(itemPath, checked) =>
                setSelectedRemovePaths((prev) => ({ ...prev, [itemPath]: checked }))
              }
              onBatchRemove={queueBatchRemovals}
              onDirectRemoveItem={handleDirectRemoveItem}
              onEditDesc={(target) => itemEditorState.openUnifiedEditor(target)}
              onEditOptional={(target) => itemEditorState.openUnifiedEditor(target)}
              onMoveRpMode={(rp) =>
                pushQueue([
                  {
                    op: "move_rp",
                    from: rp.path,
                    to_mode: rp.mode === "auto" ? "optional" : "auto",
                    name: rp.name
                  }
                ])
              }
              backfillingDesc={packToolsState.backfillingDesc}
              backfillProgress={packToolsState.backfillProgress}
              onBackfillMissingDescriptions={() => void packToolsState.handleBackfillMissingDescriptions()}
              onStopBackfill={packToolsState.handleStopBackfill}
              onToast={onToast}
              onVisibilityChanged={onRefreshAll}
              onDirtyChange={setVisItemsDirty}
            />
          </div>
        )}

        {/* 4b. Undecided / Drafts Staging Area */}
        {subTab === "drafts" && (
          <AdminDraftsPanel
            lang={lang}
            isOwner={isOwner}
            drafts={drafts}
            loading={draftsLoading}
            isOffline={isOffline || isPreviewing}
            onRefresh={() => void loadDrafts()}
            onPushQueue={pushQueue}
            onToast={onToast}
          />
        )}

        {/* 5. Review Player Suggestions & 7-Day Trash Bin */}
        {subTab === "review" && (
          <AdminReviewPanel
            lang={lang}
            isOffline={isOffline}
            importingExternal={importingExternal}
            pendingSuggestions={pendingSuggestions}
            reviewState={reviewState}
            trashState={trashState}
          />
        )}

        {/* 5b. Server Connection Settings & 28-Launcher Verification Status */}
        {subTab === "server" && (
          <AdminServerInfoPanel
            lang={lang}
            config={config}
            serverInfo={serverInfo}
            isOffline={isOffline}
            isPreviewing={isPreviewing}
            state={serverInfoState}
            onRefreshAll={onRefreshAll}
            onSiteContentDirtyChange={setLauncherStatusDirty}
            onToast={onToast}
          />
        )}

        {/* 5b2. Independent Site Content Panel (Announcements / Map / FAQ / Server Rules + AI Translate) */}
        {subTab === "site_content" && (
          <AdminSiteContentPanel
            lang={lang}
            config={config}
            isOffline={isOffline}
            isPreviewing={isPreviewing}
            onSaved={onRefreshAll}
            onDirtyChange={setSiteContentDirty}
            onToast={onToast}
          />
        )}

        {/* 5c. Page & Section Visibility Settings */}
        {subTab === "visibility" && (
          <AdminVisibilityPanel
            mode="sections_only"
            onGoManageItems={() => setSubTab("manage")}
            onPreviewDraftVisibility={onPreviewDraftVisibility}
            lang={lang}
            isOwner={isOwner}
            users={membersState.users}
            isOffline={isOffline}
            isPreviewing={isPreviewing}
            onlineSyncVersion={onlineSyncVersion}
            onToast={onToast}
            onVisibilityChanged={onRefreshAll}
            onDirtyChange={setVisSectionsDirty}
          />
        )}

        {/* 6. Immutable Admin Audit Log */}
        {subTab === "audit" && (
          <AdminAuditLogPanel
            lang={lang}
            isDevMode={isDevMode}
            auditLogs={auditLogState.auditLogs}
            auditTotal={auditLogState.auditTotal}
            auditHasMore={auditLogState.auditHasMore}
            auditLoading={auditLogState.auditLoading}
            onLoadAuditLogs={auditLogState.loadAuditLogs}
          />
        )}
      </div>

      {/* Persistent Batch Publish Queue Sidebar, Mobile Bar & Publish Modals */}
      <AdminPublishQueue
        lang={lang}
        config={config}
        isOwner={isOwner}
        isDevMode={isDevMode}
        isOffline={isOffline}
        isPreviewing={isPreviewing}
        showQueueSidebar={showQueueSidebar}
        queue={queue}
        queueUndoSnapshot={queueUndoSnapshot}
        mobileQueueOpen={mobileQueueOpen}
        publishing={publishing}
        aternosResult={aternosResult}
        whatsappModal={whatsappModal}
        onSetMobileQueueOpen={setMobileQueueOpen}
        onRemoveQueueAt={removeQueueAt}
        onClearQueueWithUndo={clearQueueWithUndo}
        onUndoQueueRemoval={undoQueueRemoval}
        onPublishBatch={handlePublishBatch}
        onCloseAternosResult={() => setAternosResult(null)}
        onCloseWhatsappModal={() => setWhatsappModal(null)}
        onCopy={onCopy}
      />

      {/* Decline & Pre-Approval Tweak Modals */}
      <AdminReviewModals
        lang={lang}
        isOwner={isOwner}
        isOffline={isOffline}
        declineTarget={reviewState.declineTarget}
        declineReason={reviewState.declineReason}
        onSetDeclineTarget={reviewState.setDeclineTarget}
        onSetDeclineReason={reviewState.setDeclineReason}
        onConfirmDecline={reviewState.handleConfirmDecline}
        approveTarget={reviewState.approveTarget}
        approveSide={reviewState.approveSide}
        approveOptional={reviewState.approveOptional}
        approveRpMode={reviewState.approveRpMode}
        approveRpOptional={reviewState.approveRpOptional}
        approveOptDefault={reviewState.approveOptDefault}
        approveOptDesc={reviewState.approveOptDesc}
        approveDraftOwnerOnly={reviewState.approveDraftOwnerOnly}
        approveDescZh={reviewState.approveDescZh}
        approveDescEn={reviewState.approveDescEn}
        approveAiLoading={reviewState.approveAiLoading}
        approveSubmitting={reviewState.approveSubmitting}
        onSetApproveTarget={reviewState.setApproveTarget}
        onSetApproveSide={reviewState.setApproveSide}
        onSetApproveOptional={reviewState.setApproveOptional}
        onSetApproveRpMode={reviewState.setApproveRpMode}
        onSetApproveRpOptional={reviewState.setApproveRpOptional}
        onSetApproveOptDefault={reviewState.setApproveOptDefault}
        onSetApproveOptDesc={reviewState.setApproveOptDesc}
        onSetApproveDraftOwnerOnly={reviewState.setApproveDraftOwnerOnly}
        onSetApproveDescZh={reviewState.setApproveDescZh}
        onSetApproveDescEn={reviewState.setApproveDescEn}
        onGenerateApproveDesc={reviewState.handleGenerateApproveDesc}
        onSaveApproveAsDraft={reviewState.handleSaveApproveAsDraft}
        onConfirmApprove={reviewState.handleConfirmApprove}
      />

      {/* Owner-only Member Modals (Reset Password, Direct Create Account, Direct Edit Member) */}
      <AdminMembersModals
        lang={lang}
        isOwner={isOwner}
        isOffline={isOffline}
        state={membersState}
        onRefreshAll={onRefreshAll}
        onToast={onToast}
      />

      {/* Unified Full-Field Item Editor Modal (Bilingual Desc + AI Regenerate + Optional / unsup Prefix + RP Mode) */}
      <AdminItemEditorModal
        lang={lang}
        isDevMode={isDevMode}
        isOffline={isOffline}
        state={itemEditorState}
      />

      {/* Permanent Trash Delete Second-Confirmation Modal */}
      <AdminTrashConfirmModal lang={lang} state={trashState} />
    </div>
  );
}
