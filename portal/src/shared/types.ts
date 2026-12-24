export type Lang = "zh" | "en";

export type UserRole = "member" | "admin" | "owner";
export type UserStatus = "pending" | "approved" | "disabled";

export interface PublicUser {
  id: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  avatarColor: string;
  initials: string;
  avatarDataUrl?: string;
  devMode?: boolean;
}

export interface SessionResponse {
  authenticated: boolean;
  user: PublicUser | null;
}

export interface PortalConfig {
  siteNameZh: string;
  siteNameEn: string;
  mcVersion: string;
  fabricLoaderMin: string;
  mtrVersion: string;
  macInstallCmd: string;
  winInstallCmd: string;
  inviteRequired: boolean;
  repoUrl: string;
  aternosModsUrl: string;
}

export interface PackModItem {
  path: string;
  slug: string;
  name: string;
  filename: string;
  side: "both" | "client" | "server";
  downloadUrl: string;
  sourceUrl: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  versionLabel: string;
  mtr3Locked: boolean;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
  descriptionZh?: string;
  descriptionEn?: string;
}

export interface PackResourcePackItem {
  path: string;
  name: string;
  filename: string;
  mode: "auto" | "optional";
  isMetafile: boolean;
  downloadUrl: string;
  sourceUrl: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  descriptionZh?: string;
  descriptionEn?: string;
}

export interface PackInventory {
  fetchedAt: string;
  cached: boolean;
  mods: PackModItem[];
  resourcePacks: PackResourcePackItem[];
}

export type SuggestionType = "mod" | "resourcepack" | "mod-update";
export type SuggestionStatus = "pending" | "approved" | "updated" | "declined";

export interface SuggestionItem {
  issueNumber: number;
  issueUrl: string;
  title: string;
  type: SuggestionType;
  status: SuggestionStatus;
  submitterName: string;
  submitterId?: string;
  submitterAvatarUrl?: string;
  submitterAvatarColor?: string;
  isAnonymous?: boolean;
  targetName: string;
  targetUrl?: string;
  modFile?: string;
  currentVersion?: string;
  suggestedSide?: "both" | "client" | "unknown";
  suggestedOptional?: boolean;
  suggestedRpMode?: "admin" | "auto" | "optional";
  notes?: string;
  declineReason?: string;
  upvotes: number;
  upvoters: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ModrinthSearchHit {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string;
  projectType: "mod" | "resourcepack";
  downloads: number;
  author: string;
  pageUrl: string;
  serverSide?: "required" | "optional" | "unsupported" | "unknown";
  clientSide?: "required" | "optional" | "unsupported" | "unknown";
  latestVersionNumber?: string;
  latestVersionId?: string;
  latestVersionUrl?: string;
  mtr4Risk: boolean;
  mtr4WarningReason?: string;
}

export interface ModrinthSearchPageResponse {
  hits: ModrinthSearchHit[];
  total_hits: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface ModrinthVersionOption {
  id: string;
  versionNumber: string;
  name: string;
  versionType: string;
  datePublished: string;
  filename: string;
  pageUrl: string;
  downloadUrl: string;
  loaders: string[];
  gameVersions: string[];
  mtr4Risk: boolean;
  mtr4WarningReason?: string;
}

export interface ModUpdateCheckItem {
  path: string;
  slug: string;
  name: string;
  side: "both" | "client" | "server";
  modrinthProjectId: string;
  currentVersionId: string;
  currentVersionLabel: string;
  latestVersionId?: string;
  latestVersionNumber?: string;
  latestVersionUrl?: string;
  latestIsMtr4Risk: boolean;
  safeUpdateVersionId?: string;
  safeUpdateVersionNumber?: string;
  safeUpdateVersionUrl?: string;
  hasSafeUpdate: boolean;
  hasAnyNewer: boolean;
  mtr3Locked: boolean;
}

export type BatchOperation =
  | {
      op: "modrinth_add";
      url: string;
      name?: string;
      side?: "both" | "client";
      meta_folder?: "mods" | "config/paxi/resourcepacks" | "resourcepacks";
      mtr4Risk?: boolean;
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
    }
  | {
      op: "modrinth_update";
      path?: string;
      name?: string;
      url: string;
      side?: "both" | "client";
      currentVersion?: string;
      newVersion?: string;
    }
  | {
      op: "curseforge_add";
      url: string;
      name?: string;
      side?: "both" | "client";
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
    }
  | {
      op: "url_add_rp_auto" | "url_add_rp_optional";
      url: string;
      name?: string;
    }
  | {
      op: "url_add_mod";
      url: string;
      name?: string;
      side?: "both" | "client";
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
    }
  | {
      op: "set_optional";
      path: string;
      name?: string;
      side?: "both" | "client" | "server";
      optional: boolean;
      default?: boolean;
      description?: string;
    }
  | {
      op: "move_rp";
      from: string;
      to_mode: "auto" | "optional";
      name?: string;
    }
  | {
      op: "remove";
      path?: string;
      name?: string;
      side?: "both" | "client" | "server";
      kind?: "mod" | "resourcepack";
    };

export interface AternosTodoItem {
  action: "add" | "update" | "remove";
  name: string;
  detail: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  hkTime: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  summaryZh: string;
  summaryEn: string;
  details?: Record<string, unknown>;
}

export interface AuditLogPageResponse {
  items: AuditLogEntry[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface ChangelogItem {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface ChangelogPageResponse {
  items: ChangelogItem[];
  page: number;
  perPage: number;
  hasMore: boolean;
  cached: boolean;
}
