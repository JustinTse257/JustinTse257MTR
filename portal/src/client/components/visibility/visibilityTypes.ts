import type {
  Lang,
  PackInventory,
  PackResourcePackItem,
  PublicUser,
  VisibilityMap
} from "../../../shared/types";

export type OsTerminalSectionKey =
  | "install_sync_windows"
  | "install_sync_macos"
  | "install_sync_linux";

export interface DragDropTarget {
  path: string;
  position: "before" | "after";
}

export interface EditDescTarget {
  path: string;
  name: string;
  filename: string;
  kind: "mod" | "resourcepack";
  side?: "both" | "client" | "server";
  rpMode?: "auto" | "optional";
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
}

export interface EditOptionalTarget {
  path: string;
  name: string;
  kind: "mod" | "resourcepack";
  side?: "both" | "client" | "server";
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
}

export interface DirectRemoveItemTarget {
  path: string;
  name: string;
  kind: "mod" | "resourcepack";
  side?: "both" | "client" | "server";
}

export interface BackfillProgressState {
  processed: number;
  remaining: number | null;
  failed: number;
  stopping: boolean;
}

export interface AdminVisibilityPanelProps {
  lang: Lang;
  isOwner: boolean;
  users: PublicUser[];
  isOffline?: boolean;
  isPreviewing?: boolean;
  onlineSyncVersion?: number;
  mode?: "all" | "sections_only" | "items_only";
  onGoManageItems?: () => void;
  onPreviewDraftVisibility?: (role: string, label: string, draftMap: VisibilityMap) => void;
  pack?: PackInventory | null;
  isDevMode?: boolean;
  selectedRemovePaths?: Record<string, boolean>;
  onToggleRemovePath?: (path: string, checked: boolean) => void;
  onBatchRemove?: () => void;
  onDirectRemoveItem?: (item: DirectRemoveItemTarget) => void;
  onEditDesc?: (target: EditDescTarget) => void;
  onEditOptional?: (target: EditOptionalTarget) => void;
  onMoveRpMode?: (rp: PackResourcePackItem) => void;
  backfillingDesc?: boolean;
  backfillProgress?: BackfillProgressState | null;
  onBackfillMissingDescriptions?: () => void;
  onStopBackfill?: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onVisibilityChanged: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}
