import React from "react";
import type {
  AdminPackItemVisibilityEntry,
  Lang,
  PackCategory,
  PackModItem,
  PackResourcePackItem,
  PackSortMode,
  PinnedNoticeBanner,
  PublicUser,
  VisibilityRole
} from "../../../shared/types";
import { LockIcon, SlidersIcon, SparklesIcon, TrashIcon } from "../Icons";
import { PackDisplayControls } from "./PackDisplayControls";
import { PackItemVisibilityCard } from "./PackItemVisibilityCard";
import type {
  BackfillProgressState,
  DirectRemoveItemTarget,
  DragDropTarget,
  EditDescTarget
} from "./visibilityTypes";

export interface PackItemsManagementPanelProps {
  lang: Lang;
  writeDisabled: boolean;
  isDevMode: boolean;
  isDisplaySettingsDirty: boolean;
  totalDisplayDirtyCount: number;
  dirtyPackItems: AdminPackItemVisibilityEntry[];
  dirtyItemKeySet: Set<string>;
  packItems: AdminPackItemVisibilityEntry[];
  filteredPackItems: AdminPackItemVisibilityEntry[];
  itemFilterKind: "mod" | "resourcepack";
  setItemFilterKind: React.Dispatch<React.SetStateAction<"mod" | "resourcepack">>;
  sortMode: PackSortMode;
  setSortMode: React.Dispatch<React.SetStateAction<PackSortMode>>;
  mergeAdjacentLocked: boolean;
  setMergeAdjacentLocked: React.Dispatch<React.SetStateAction<boolean>>;
  mergedTemplateZh: string;
  setMergedTemplateZh: React.Dispatch<React.SetStateAction<string>>;
  mergedTemplateEn: string;
  setMergedTemplateEn: React.Dispatch<React.SetStateAction<string>>;
  pinnedNoticeMods: PinnedNoticeBanner;
  setPinnedNoticeMods: React.Dispatch<React.SetStateAction<PinnedNoticeBanner>>;
  pinnedNoticeRps: PinnedNoticeBanner;
  setPinnedNoticeRps: React.Dispatch<React.SetStateAction<PinnedNoticeBanner>>;
  syncingSummaryTarget: "mods" | "rps" | null;
  handleSyncLatestSummary: (target: "mods" | "rps") => Promise<void>;
  categories: PackCategory[];
  newCatZh: string;
  setNewCatZh: React.Dispatch<React.SetStateAction<string>>;
  newCatEn: string;
  setNewCatEn: React.Dispatch<React.SetStateAction<string>>;
  addCategory: () => void;
  renameCategory: (id: string, field: "nameZh" | "nameEn", value: string) => void;
  moveCategoryOrder: (id: string, dir: -1 | 1) => void;
  removeCategory: (id: string) => void;
  handleAutoInferCategories: () => void;
  backfillingDesc?: boolean;
  backfillProgress?: BackfillProgressState | null;
  onBackfillMissingDescriptions?: () => void;
  onStopBackfill?: () => void;
  selectedRemoveCount: number;
  selectedRemovePaths?: Record<string, boolean>;
  onToggleRemovePath?: (path: string, checked: boolean) => void;
  onBatchRemove?: () => void;
  onEditDesc?: (target: EditDescTarget) => void;
  onMoveRpMode?: (rp: PackResourcePackItem) => void;
  onDirectRemoveItem?: (item: DirectRemoveItemTarget) => void;
  saveAllItemsButton: React.ReactNode;
  availableRoles: readonly VisibilityRole[];
  assignableUsers: PublicUser[];
  userNameById: Map<string, PublicUser>;
  modByPath: Map<string, PackModItem>;
  rpByPath: Map<string, PackResourcePackItem>;
  itemMemberPicker: Record<string, string>;
  setItemMemberPicker: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setItemResetPending: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  savingItemPath: string | null;
  patchPackItemLocal: (
    itemPath: string,
    updater: (cur: AdminPackItemVisibilityEntry) => AdminPackItemVisibilityEntry
  ) => void;
  handleSavePackItem: (entry: AdminPackItemVisibilityEntry) => Promise<void>;
  dragPath: string | null;
  dragOffsetY: number;
  dropTarget: DragDropTarget | null;
  sortAnnouncement: string;
  itemRowRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
  moveItemOrder: (path: string, action: "up" | "down" | "top") => void;
  handleDragHandlePointerDown: (event: React.PointerEvent<HTMLButtonElement>, itemPath: string) => void;
  handleDragHandlePointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandlePointerUp: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandlePointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandleKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, itemPath: string) => void;
}

export function PackItemsManagementPanel({
  lang,
  writeDisabled,
  isDevMode,
  isDisplaySettingsDirty,
  totalDisplayDirtyCount,
  dirtyPackItems,
  dirtyItemKeySet,
  packItems,
  filteredPackItems,
  itemFilterKind,
  setItemFilterKind,
  sortMode,
  setSortMode,
  mergeAdjacentLocked,
  setMergeAdjacentLocked,
  mergedTemplateZh,
  setMergedTemplateZh,
  mergedTemplateEn,
  setMergedTemplateEn,
  pinnedNoticeMods,
  setPinnedNoticeMods,
  pinnedNoticeRps,
  setPinnedNoticeRps,
  syncingSummaryTarget,
  handleSyncLatestSummary,
  categories,
  newCatZh,
  setNewCatZh,
  newCatEn,
  setNewCatEn,
  addCategory,
  renameCategory,
  moveCategoryOrder,
  removeCategory,
  handleAutoInferCategories,
  backfillingDesc = false,
  backfillProgress = null,
  onBackfillMissingDescriptions,
  onStopBackfill,
  selectedRemoveCount,
  selectedRemovePaths,
  onToggleRemovePath,
  onBatchRemove,
  onEditDesc,
  onMoveRpMode,
  onDirectRemoveItem,
  saveAllItemsButton,
  availableRoles,
  assignableUsers,
  userNameById,
  modByPath,
  rpByPath,
  itemMemberPicker,
  setItemMemberPicker,
  setItemResetPending,
  savingItemPath,
  patchPackItemLocal,
  handleSavePackItem,
  dragPath,
  dragOffsetY,
  dropTarget,
  sortAnnouncement,
  itemRowRefs,
  moveItemOrder,
  handleDragHandlePointerDown,
  handleDragHandlePointerMove,
  handleDragHandlePointerUp,
  handleDragHandlePointerCancel,
  handleDragHandleKeyDown
}: PackItemsManagementPanelProps) {
  const backfillLabel = (() => {
    if (!backfillingDesc) {
      return lang === "zh" ? "一鍵補齊缺少簡介" : "Auto-Fill Missing Descriptions";
    }
    if (backfillProgress && backfillProgress.remaining !== null) {
      return lang === "zh"
        ? `補齊中：已補 ${backfillProgress.processed}，尚餘 ${backfillProgress.remaining}…`
        : `Backfilling: ${backfillProgress.processed} filled, ${backfillProgress.remaining} left…`;
    }
    return lang === "zh" ? "AI 補齊中…" : "Backfilling…";
  })();

  return (
    <section
      className={`card stack-md ${isDisplaySettingsDirty ? "vis-admin-card-dirty" : ""}`}
      aria-labelledby="vis-items-heading"
    >
      <div className="section-toolbar">
        <div className="row-gap wrap-row">
          <h2 id="vis-items-heading" className="section-title icon-heading">
            <LockIcon size={16} />
            <span>
              {lang === "zh"
                ? "整合包項目管理（排序／類別／遮蓋）"
                : "Pack Items Management (Sort / Categories / Mask)"}
            </span>
          </h2>
          {isDisplaySettingsDirty && (
            <span className="badge badge-warn-subtle vis-dirty-badge">
              {lang === "zh" ? "未儲存" : "Unsaved"}
            </span>
          )}
        </div>
        <div className="row-gap wrap-row">
          <button
            type="button"
            className="btn btn-sm btn-secondary btn-nowrap"
            disabled={writeDisabled || packItems.length === 0}
            onClick={handleAutoInferCategories}
            title={
              lang === "zh"
                ? "依據現有項目的元資料與名稱自動填入建議類別（不立即強制寫入，微調後按儲存生效）"
                : "Auto-fill suggested categories from item metadata/names (does not persist until you click Save)"
            }
          >
            <SlidersIcon size={13} />
            <span>{lang === "zh" ? "自動推測現有項目類別" : "Auto-Infer Categories"}</span>
          </button>
          {onBackfillMissingDescriptions && (
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-nowrap"
              disabled={backfillingDesc || writeDisabled}
              onClick={onBackfillMissingDescriptions}
            >
              <SparklesIcon size={13} />
              <span>{backfillLabel}</span>
            </button>
          )}
          {onBackfillMissingDescriptions && backfillingDesc && onStopBackfill && (
            <button
              type="button"
              className="btn btn-sm btn-danger btn-nowrap"
              onClick={onStopBackfill}
              disabled={Boolean(backfillProgress?.stopping)}
            >
              {backfillProgress?.stopping
                ? lang === "zh"
                  ? "停止中…"
                  : "Stopping…"
                : lang === "zh"
                  ? "停止"
                  : "Stop"}
            </button>
          )}
          {onBatchRemove && selectedRemoveCount > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-danger btn-nowrap"
              disabled={writeDisabled}
              onClick={onBatchRemove}
            >
              <TrashIcon size={13} />
              <span>
                {lang === "zh"
                  ? `批次刪除 (${selectedRemoveCount})`
                  : `Remove Selected (${selectedRemoveCount})`}
              </span>
            </button>
          )}
          {saveAllItemsButton}
        </div>
      </div>

      <PackDisplayControls
        lang={lang}
        writeDisabled={writeDisabled}
        sortMode={sortMode}
        setSortMode={setSortMode}
        mergeAdjacentLocked={mergeAdjacentLocked}
        setMergeAdjacentLocked={setMergeAdjacentLocked}
        mergedTemplateZh={mergedTemplateZh}
        setMergedTemplateZh={setMergedTemplateZh}
        mergedTemplateEn={mergedTemplateEn}
        setMergedTemplateEn={setMergedTemplateEn}
        pinnedNoticeMods={pinnedNoticeMods}
        setPinnedNoticeMods={setPinnedNoticeMods}
        pinnedNoticeRps={pinnedNoticeRps}
        setPinnedNoticeRps={setPinnedNoticeRps}
        syncingSummaryTarget={syncingSummaryTarget}
        handleSyncLatestSummary={handleSyncLatestSummary}
        categories={categories}
        newCatZh={newCatZh}
        setNewCatZh={setNewCatZh}
        newCatEn={newCatEn}
        setNewCatEn={setNewCatEn}
        addCategory={addCategory}
        renameCategory={renameCategory}
        moveCategoryOrder={moveCategoryOrder}
        removeCategory={removeCategory}
      />

      <div className="seg-control seg-sm" role="tablist" aria-label={lang === "zh" ? "項目類型" : "Item kind"}>
        <button
          type="button"
          role="tab"
          aria-selected={itemFilterKind === "mod"}
          className={`seg-btn ${itemFilterKind === "mod" ? "active" : ""}`}
          onClick={() => setItemFilterKind("mod")}
        >
          {lang === "zh" ? "模組" : "Mods"} ({packItems.filter((i) => i.kind === "mod").length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={itemFilterKind === "resourcepack"}
          className={`seg-btn ${itemFilterKind === "resourcepack" ? "active" : ""}`}
          onClick={() => setItemFilterKind("resourcepack")}
        >
          {lang === "zh" ? "資源包" : "Resource Packs"} (
          {packItems.filter((i) => i.kind === "resourcepack").length})
        </button>
      </div>

      {filteredPackItems.length === 0 ? (
        <p className="muted-note">
          {lang === "zh" ? "目前沒有可設定的項目。" : "No items available to configure."}
        </p>
      ) : (
        <div className="vis-admin-list">
          <div className="sr-only" role="status" aria-live="polite">
            {sortAnnouncement}
          </div>
          {filteredPackItems.map((entry, idx) => (
            <PackItemVisibilityCard
              key={entry.path}
              entry={entry}
              idx={idx}
              totalFilteredCount={filteredPackItems.length}
              lang={lang}
              writeDisabled={writeDisabled}
              isDevMode={isDevMode}
              sortMode={sortMode}
              availableRoles={availableRoles}
              assignableUsers={assignableUsers}
              userNameById={userNameById}
              categories={categories}
              modMeta={entry.kind === "mod" ? modByPath.get(entry.path) : undefined}
              rpMeta={entry.kind === "resourcepack" ? rpByPath.get(entry.path) : undefined}
              picked={itemMemberPicker[entry.path] || ""}
              isItemDirty={dirtyItemKeySet.has(entry.path)}
              savingItemPath={savingItemPath}
              selectedRemovePaths={selectedRemovePaths}
              onToggleRemovePath={onToggleRemovePath}
              onEditDesc={onEditDesc}
              onMoveRpMode={onMoveRpMode}
              onDirectRemoveItem={onDirectRemoveItem}
              setItemMemberPicker={setItemMemberPicker}
              setItemResetPending={setItemResetPending}
              patchPackItemLocal={patchPackItemLocal}
              handleSavePackItem={handleSavePackItem}
              dragPath={dragPath}
              dragOffsetY={dragOffsetY}
              dropTarget={dropTarget}
              itemRowRefs={itemRowRefs}
              moveItemOrder={moveItemOrder}
              handleDragHandlePointerDown={handleDragHandlePointerDown}
              handleDragHandlePointerMove={handleDragHandlePointerMove}
              handleDragHandlePointerUp={handleDragHandlePointerUp}
              handleDragHandlePointerCancel={handleDragHandlePointerCancel}
              handleDragHandleKeyDown={handleDragHandleKeyDown}
            />
          ))}
        </div>
      )}

      <div className="vis-batch-footer">
        <span className="muted-sm">
          {totalDisplayDirtyCount > 0
            ? lang === "zh"
              ? dirtyPackItems.length > 0 && isDisplaySettingsDirty
                ? `尚有設定變更與 ${dirtyPackItems.length} 個項目未儲存`
                : isDisplaySettingsDirty
                  ? "尚有排列／類別／置頂公告設定未儲存"
                  : `尚有 ${dirtyPackItems.length} 個項目未儲存`
              : dirtyPackItems.length > 0 && isDisplaySettingsDirty
                ? `Unsaved display settings & ${dirtyPackItems.length} item(s)`
                : isDisplaySettingsDirty
                  ? "Unsaved sorting / categories / pinned notice changes"
                  : `${dirtyPackItems.length} item(s) have unsaved changes`
            : lang === "zh"
              ? "所有項目與設定已同步"
              : "All items and display settings saved"}
        </span>
        {saveAllItemsButton}
      </div>
    </section>
  );
}
