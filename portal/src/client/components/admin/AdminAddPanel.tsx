import type { BatchOperation, Lang, PackCategory, PackInventory } from "../../../shared/types";
import { ArrowUpIcon, ExternalLinkIcon, PackageIcon, SearchIcon } from "../Icons";
import type { AdminAddTab } from "./adminTypes";
import { AdminBatchUploadTab } from "./AdminBatchUploadTab";
import { AdminExternalAddTab, type AdminExternalAddState } from "./AdminExternalAddTab";
import { AdminModrinthAddTab } from "./AdminModrinthAddTab";
import type { AdminBatchUploadState } from "./useAdminBatchUpload";
import type { AdminModrinthAddState } from "./useAdminModrinthAdd";

interface AdminAddPanelProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  isPreviewing: boolean;
  addTab: AdminAddTab;
  onSetAddTab: (tab: AdminAddTab) => void;
  savingDraft: boolean;
  importingExternal: boolean;
  importWorkflowUrl: string | null;
  pack: PackInventory | null;
  packCategories: PackCategory[];
  queue: BatchOperation[];
  pushQueue: (ops: BatchOperation[]) => void;
  modrinthState: AdminModrinthAddState;
  batchUploadState: AdminBatchUploadState;
  externalState: AdminExternalAddState;
}

export function AdminAddPanel({
  lang,
  isOwner,
  isOffline,
  isPreviewing,
  addTab,
  onSetAddTab,
  savingDraft,
  importingExternal,
  importWorkflowUrl,
  pack,
  packCategories,
  queue,
  pushQueue,
  modrinthState,
  batchUploadState,
  externalState
}: AdminAddPanelProps) {
  return (
    <div className="stack-md">
      <section className="card add-item-tabs-card">
        <div className="section-toolbar">
          <h2 className="section-title icon-heading">
            <PackageIcon size={17} />
            <span>{lang === "zh" ? "新增模組／資源包" : "Add Mods / Resource Packs"}</span>
          </h2>
        </div>
        <div
          className="add-tablist"
          role="tablist"
          aria-label={lang === "zh" ? "新增方式" : "Add method"}
          onKeyDown={(e) => {
            const order: Array<AdminAddTab> = ["modrinth", "upload", "external"];
            const curIdx = order.indexOf(addTab);
            if (e.key === "ArrowRight") {
              e.preventDefault();
              onSetAddTab(order[(curIdx + 1) % order.length]);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              onSetAddTab(order[(curIdx - 1 + order.length) % order.length]);
            } else if (e.key === "Home") {
              e.preventDefault();
              onSetAddTab(order[0]);
            } else if (e.key === "End") {
              e.preventDefault();
              onSetAddTab(order[order.length - 1]);
            }
          }}
        >
          <button
            type="button"
            id="add-tab-modrinth"
            role="tab"
            aria-selected={addTab === "modrinth"}
            className="add-tab-btn"
            onClick={() => onSetAddTab("modrinth")}
          >
            <SearchIcon size={14} />
            <span>{lang === "zh" ? "Modrinth 搜尋" : "Modrinth Search"}</span>
          </button>
          <button
            type="button"
            id="add-tab-upload"
            role="tab"
            aria-selected={addTab === "upload"}
            className="add-tab-btn"
            onClick={() => onSetAddTab("upload")}
          >
            <ArrowUpIcon size={14} />
            <span>
              {lang === "zh" ? "本地批量上傳" : "Local Batch Upload"}
              {batchUploadState.resolvedBatchRows.length > 0 ? ` (${batchUploadState.resolvedBatchRows.length})` : ""}
            </span>
          </button>
          <button
            type="button"
            id="add-tab-external"
            role="tab"
            aria-selected={addTab === "external"}
            className="add-tab-btn"
            onClick={() => onSetAddTab("external")}
          >
            <ExternalLinkIcon size={14} />
            <span className="hide-mobile">
              {lang === "zh" ? "外部連結／大檔拉取" : "External URL / Large File"}
            </span>
            <span className="show-mobile">{lang === "zh" ? "外部連結" : "External"}</span>
          </button>
        </div>
      </section>

      <AdminModrinthAddTab
        lang={lang}
        isOwner={isOwner}
        isOffline={isOffline}
        hidden={addTab !== "modrinth"}
        savingDraft={savingDraft}
        pack={pack}
        queue={queue}
        state={modrinthState}
        pushQueue={pushQueue}
      />

      {/* Tab 2: Local Batch Upload Queue (multiple, no accept attr for Android compat) */}
      <AdminBatchUploadTab
        lang={lang}
        isOwner={isOwner}
        isOffline={isOffline}
        isPreviewing={isPreviewing}
        hidden={addTab !== "upload"}
        packCategories={packCategories}
        state={batchUploadState}
      />

      {/* Tab 3: External URL & Large File Background Import */}
      <AdminExternalAddTab
        lang={lang}
        isOwner={isOwner}
        isOffline={isOffline}
        hidden={addTab !== "external"}
        savingDraft={savingDraft}
        importingExternal={importingExternal}
        importWorkflowUrl={importWorkflowUrl}
        pack={pack}
        queue={queue}
        state={externalState}
      />
    </div>
  );
}
