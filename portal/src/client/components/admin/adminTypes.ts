import type {
  AternosTodoItem,
  BatchOperation,
  CustomFileLookupResult,
  Lang,
  PackInventory,
  PortalConfig,
  PublicUser,
  ServerConnectionResponse,
  SuggestionItem,
  TrashedSuggestionRecord,
  VisibilityMap
} from "../../../shared/types";

export type AdminSubTab =
  | "members"
  | "modrinth"
  | "external"
  | "manage"
  | "drafts"
  | "review"
  | "server"
  | "site_content"
  | "visibility"
  | "audit";

export type AdminInitialTab = Exclude<AdminSubTab, "audit">;

export type AdminAddTab = "modrinth" | "upload" | "external";

export type ModSide = "both" | "client" | "server";

export type RpMode = "auto" | "optional";

export type ExternalAddKind =
  | "rp_auto"
  | "rp_optional"
  | "mod_both"
  | "mod_client"
  | "mod_server"
  | "curseforge";

export interface AdminDashboardProps {
  lang: Lang;
  currentUser: PublicUser;
  config: PortalConfig;
  pack: PackInventory | null;
  serverInfo: ServerConnectionResponse | null;
  suggestions: SuggestionItem[];
  initialTab?: AdminInitialTab;
  isOffline?: boolean;
  isPreviewing?: boolean;
  onlineSyncVersion?: number;
  queue?: BatchOperation[];
  onQueueChange?: (
    updater: BatchOperation[] | ((prev: BatchOperation[]) => BatchOperation[]),
    immediate?: boolean
  ) => void;
  onPreviewDraftVisibility?: (role: string, label: string, draftMap: VisibilityMap) => void;
  onRefreshAll: () => void;
  onServerInfoChange: (info: ServerConnectionResponse) => void;
  onToggleDevMode: (next: boolean) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onCopy: (text: string, label?: string) => void;
  onPendingCountChange: (count: number) => void;
  onUnsavedChangesChange?: (dirty: boolean) => void;
}

export interface EditItemInput {
  path: string;
  name: string;
  filename?: string;
  kind: "mod" | "resourcepack";
  side?: ModSide;
  rpMode?: RpMode;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
}

export interface EditItemTarget {
  path: string;
  name: string;
  filename: string;
  kind: "mod" | "resourcepack";
  side?: ModSide;
  rpMode?: RpMode;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  initialOptional: boolean;
  initialOptDefault: boolean;
  initialOptDesc: string;
  initialRpMode?: RpMode;
}

export interface PendingUploadCheck {
  file: File;
  sha512: string;
  kind: "mod" | "resourcepack";
  lookup: CustomFileLookupResult;
}

export interface AternosResultState {
  workflowUrl: string;
  aternosTodos: AternosTodoItem[];
}

export interface CreatedCredentialsState {
  displayName: string;
  password: string;
  roleLabel: string;
}

export type TrashedSuggestionItem = TrashedSuggestionRecord & {
  expired: boolean;
  remainingDays: number;
};

export interface ExternalPrefillPayload {
  name: string;
  kind: ExternalAddKind;
  optional?: boolean;
}
