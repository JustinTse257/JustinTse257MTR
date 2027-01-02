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
  mustChangePassword?: boolean;
  minecraftId?: string;
  email?: string;
}

export interface AdminUserRecord extends PublicUser {
  adminNote?: string;
}

export interface SessionResponse {
  authenticated: boolean;
  user: PublicUser | null;
}

export type VisibilitySectionKey =
  | "site_maintenance"
  | "server_connection"
  | "install_sync"
  | "install_sync_macos"
  | "install_sync_windows"
  | "install_sync_linux"
  | "mods"
  | "resourcepacks"
  | "suggestions";

export type VisibilityRole = "admin" | "approved" | "pending" | "guest";
export type VisibilityDisplayMode = "notice" | "hidden";

export interface VisibilityRoleMessageOverride {
  messageZh?: string;
  messageEn?: string;
}

export type VisibilityRoleMessages = Partial<Record<VisibilityRole, VisibilityRoleMessageOverride>>;

export type HighlightTone = "info" | "warning" | "danger" | "featured";

export interface PinnedNoticeBanner {
  enabled: boolean;
  tone: HighlightTone;
  messageZh: string;
  messageEn: string;
}

export interface ItemHighlightBadge {
  enabled: boolean;
  tone: HighlightTone;
  labelZh: string;
  labelEn: string;
  expireDays?: 0 | 3 | 7 | 14;
  createdAt?: string;
  expiresAt?: string;
}

export interface SuggestionBoardSettings {
  allowSubmitRoles: Array<"approved" | "pending">;
  blockedMessageZh: string;
  blockedMessageEn: string;
  blockedShowAuthButtons: boolean;
  anonymizeRoles: Array<"guest" | "pending" | "approved">;
}

export interface VisibilityRuleRecord {
  section: VisibilitySectionKey;
  enabled: boolean;
  displayMode: VisibilityDisplayMode;
  hideMessage?: boolean;
  showAuthButtons?: boolean;
  messageZh: string;
  messageEn: string;
  roleMessages?: VisibilityRoleMessages;
  allowedRoles: VisibilityRole[];
  allowUserIds: string[];
  denyUserIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export type SectionVisibilityState =
  | { visible: true }
  | {
      visible: false;
      displayMode: "notice";
      hideMessage?: boolean;
      showAuthButtons?: boolean;
      messageZh: string;
      messageEn: string;
    }
  | { visible: false; displayMode: "hidden" };

export type VisibilityMap = Record<VisibilitySectionKey, SectionVisibilityState>;

export interface AdminVisibilityItem {
  section: VisibilitySectionKey;
  enabled: boolean;
  displayMode: VisibilityDisplayMode;
  hideMessage?: boolean;
  showAuthButtons?: boolean;
  messageZh: string;
  messageEn: string;
  roleMessages?: VisibilityRoleMessages;
  readOnly: boolean;
  lockedNotice?: boolean;
  allowedRoles?: VisibilityRole[];
  allowUserIds?: string[];
  denyUserIds?: string[];
  updatedAt?: string;
  updatedBy?: string;
}

/**
 * v1.7.1: per-viewer resolved merge settings. `enabled` is only true when the master switch is on
 * AND the viewer's visibility role is one of the roles selected for merging, so the client never
 * learns which other roles are (or are not) merged.
 */
export interface InstallTerminalMergeSettings {
  enabled: boolean;
  messageZh: string;
  messageEn: string;
  hideMessage?: boolean;
  showAuthButtons?: boolean;
}

export type PackPublishState = "required" | "optional" | "draft";
export type DraftSourceType = "modrinth" | "curseforge" | "url" | "upload";
export type DraftVisibility = "private" | "teaser" | "feedback";
export type DraftExpireAction = "lock" | "hide";
export type DraftCleanupAction = "delete" | "archive";
export type PackSortMode = "default" | "name_asc" | "custom" | "category";

export interface PackCategory {
  id: string;
  nameZh: string;
  nameEn: string;
  order: number;
}

export interface PackItemVisibilityRule {
  enabled: boolean;
  displayMode: VisibilityDisplayMode;
  hideMessage?: boolean;
  messageZh: string;
  messageEn: string;
  roleMessages?: VisibilityRoleMessages;
  allowedRoles: VisibilityRole[];
  allowUserIds: string[];
  denyUserIds: string[];
  highlight?: ItemHighlightBadge;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PackDisplaySettings {
  sortMode: PackSortMode;
  customOrderMods: string[];
  customOrderRps: string[];
  mergeAdjacentLocked: boolean;
  mergedLockedTemplateZh?: string;
  mergedLockedTemplateEn?: string;
  mergeInstallTerminalLocks?: boolean;
  mergedInstallTerminalMessageZh?: string;
  mergedInstallTerminalMessageEn?: string;
  /** v1.7.1: roles whose 3 per-OS lock cards merge into a single card (others keep per-OS cards). */
  mergeInstallTerminalRoles?: VisibilityRole[];
  mergedInstallTerminalHideMessage?: boolean;
  mergedInstallTerminalShowAuthButtons?: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessages;
  pinnedNoticeMods?: PinnedNoticeBanner;
  pinnedNoticeRps?: PinnedNoticeBanner;
  categories?: PackCategory[];
  categorySchemaVersion?: number;
  itemCategories?: Record<string, string>;
  items: Record<string, PackItemVisibilityRule>;
}

export interface AdminPackItemVisibilityEntry {
  path: string;
  name: string;
  kind: "mod" | "resourcepack";
  side?: "both" | "client" | "server";
  optional?: boolean;
  categoryId?: string;
  enabled: boolean;
  displayMode: VisibilityDisplayMode;
  hideMessage?: boolean;
  messageZh: string;
  messageEn: string;
  roleMessages?: VisibilityRoleMessages;
  highlight?: ItemHighlightBadge;
  readOnly: boolean;
  lockedNotice?: boolean;
  allowedRoles?: VisibilityRole[];
  allowUserIds?: string[];
  denyUserIds?: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface AdminPackDisplayResponse {
  sortMode: PackSortMode;
  customOrderMods: string[];
  customOrderRps: string[];
  mergeAdjacentLocked: boolean;
  mergedLockedTemplateZh?: string;
  mergedLockedTemplateEn?: string;
  mergeInstallTerminalLocks: boolean;
  mergedInstallTerminalMessageZh: string;
  mergedInstallTerminalMessageEn: string;
  mergeInstallTerminalRoles: VisibilityRole[];
  mergedInstallTerminalHideMessage: boolean;
  mergedInstallTerminalShowAuthButtons: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessages;
  pinnedNoticeMods?: PinnedNoticeBanner;
  pinnedNoticeRps?: PinnedNoticeBanner;
  categories: PackCategory[];
  items: AdminPackItemVisibilityEntry[];
  isOwner: boolean;
}

export type PackDisplayEntry<T> =
  | {
      kind: "category_header";
      token: string;
      categoryId: string;
      nameZh: string;
      nameEn: string;
      count: number;
    }
  | { kind: "item"; item: T }
  | {
      kind: "locked";
      token: string;
      hideMessage?: boolean;
      messageZh: string;
      messageEn: string;
      source?: "item" | "teaser";
    }
  | {
      kind: "locked_group";
      token: string;
      count: number;
      messageZh: string;
      messageEn: string;
    };

export interface DraftPollComment {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface PublicDraftPoll {
  id: string;
  kind: "mod" | "resourcepack";
  name: string;
  side?: "both" | "client" | "server";
  rpMode?: "auto" | "optional";
  descriptionZh?: string;
  descriptionEn?: string;
  notes?: string;
  upvotes: number;
  downvotes: number;
  myVote: "up" | "down" | null;
  comments: Array<{
    id: string;
    userName: string;
    userRole: UserRole;
    text: string;
    createdAt: string;
  }>;
  expiresAt?: string;
  expireAction: DraftExpireAction;
  effectiveStatus: "open" | "locked" | "archived";
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PackDraftItem {
  id: string;
  kind: "mod" | "resourcepack";
  name: string;
  sourceType: DraftSourceType;
  url: string;
  side?: "both" | "client" | "server";
  rpMode?: "auto" | "optional";
  optionDefault?: boolean;
  optionDescription?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  notes?: string;
  attachmentAssetId?: number;
  attachmentAssetName?: string;
  attachmentReleaseTag?: string;
  ownerOnly: boolean;
  visibility?: DraftVisibility;
  teaserMessageZh?: string;
  teaserMessageEn?: string;
  pollExpiresAt?: string;
  pollExpireAction?: DraftExpireAction;
  pollCleanupAction?: DraftCleanupAction;
  pollStatus?: "open" | "locked" | "archived";
  pollArchivedAt?: string;
  pollUpvoters?: string[];
  pollDownvoters?: string[];
  pollComments?: DraftPollComment[];
  queuedForPublish?: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type LauncherVerifiedStatus = "untested" | "verified" | "issue";
export type LauncherVerifiedMap = Record<string, LauncherVerifiedStatus>;

export interface ServerStatusNode {
  configured: boolean;
  online: boolean;
  playersOnline: number;
  playersMax: number;
  version?: string;
  latencyMs?: number;
}

export interface ServerStatusResponse {
  visible: boolean;
  displayMode?: VisibilityDisplayMode;
  messageZh?: string;
  messageEn?: string;
  checkedAt?: string;
  cached?: boolean;
  primary?: ServerStatusNode;
  backup?: ServerStatusNode;
}

export type AnnouncementTone = "notice" | "maintenance" | "important";

export interface SiteAnnouncementItem {
  id: string;
  tone: AnnouncementTone;
  textZh: string;
  textEn: string;
  url?: string;
}

export interface SiteMapLinkConfig {
  enabled: boolean;
  url: string;
  labelZh?: string;
  labelEn?: string;
}

export type SiteFaqContext =
  | "general"
  | "home:server"
  | "home:install"
  | "home:mods"
  | "home:rps"
  | "home:changelog"
  | "suggestions";

export interface SiteFaqItem {
  id: string;
  questionZh: string;
  questionEn: string;
  answerZh: string;
  answerEn: string;
  builtin?: boolean;
  context?: SiteFaqContext;
  tags?: string[];
  tagsEn?: string[];
}

export interface SiteRuleItem {
  id: string;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  tags?: string[];
}

export interface SiteContentConfig {
  announcementsEnabled: boolean;
  announcements: SiteAnnouncementItem[];
  mapLink: SiteMapLinkConfig;
  faqEnabled: boolean;
  faqItems: SiteFaqItem[];
  rulesEnabled?: boolean;
  ruleItems?: SiteRuleItem[];
}

export interface PortalConfig {
  siteNameZh: string;
  siteNameEn: string;
  mcVersion: string;
  fabricLoaderMin: string;
  mtrVersion: string;
  macInstallCmd: string;
  winInstallCmd: string;
  linuxInstallCmd?: string;
  inviteRequired: boolean;
  repoUrl: string;
  aternosModsUrl: string;
  visibility?: VisibilityMap;
  installTerminalMerge?: InstallTerminalMergeSettings;
  suggestionBoard?: SuggestionBoardSettings;
  launcherVerifiedStatus?: LauncherVerifiedMap;
  siteContent?: SiteContentConfig;
  portalVersion?: string;
  commitSha?: string;
}

export interface ServerConnectionRecord {
  address: string;
  backupAddress: string;
  noteZh: string;
  noteEn: string;
  helperUrl: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ServerConnectionResponse {
  visible?: boolean;
  displayMode?: VisibilityDisplayMode;
  messageZh?: string;
  messageEn?: string;
  authorized?: boolean;
  hasAddress?: boolean;
  address?: string;
  backupAddress?: string;
  noteZh?: string;
  noteEn?: string;
  helperUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PackModItem {
  path: string;
  slug: string;
  name: string;
  filename: string;
  side: "both" | "client" | "server";
  downloadUrl: string;
  sourceUrl: string;
  hash?: string;
  hashFormat?: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  versionLabel: string;
  mtr3Locked: boolean;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  categoryId?: string;
  highlight?: ItemHighlightBadge;
}

export interface PackResourcePackItem {
  path: string;
  name: string;
  filename: string;
  mode: "auto" | "optional";
  isMetafile: boolean;
  downloadUrl: string;
  sourceUrl: string;
  hash?: string;
  hashFormat?: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  categoryId?: string;
  highlight?: ItemHighlightBadge;
}

export interface PackInventory {
  visible?: boolean;
  displayMode?: VisibilityDisplayMode;
  messageZh?: string;
  messageEn?: string;
  visibility?: {
    mods: SectionVisibilityState;
    resourcepacks: SectionVisibilityState;
  };
  sortMode?: PackSortMode;
  mergeAdjacentLocked?: boolean;
  categories?: PackCategory[];
  pinnedNotices?: {
    mods?: PinnedNoticeBanner;
    resourcepacks?: PinnedNoticeBanner;
  };
  displayEntries?: {
    mods: PackDisplayEntry<PackModItem>[];
    resourcePacks: PackDisplayEntry<PackResourcePackItem>[];
  };
  fetchedAt: string;
  cached: boolean;
  mods: PackModItem[];
  resourcePacks: PackResourcePackItem[];
}

export interface BatchModrinthLookupHit {
  projectId: string;
  projectTitle: string;
  projectSlug?: string;
  versionId: string;
  versionNumber: string;
  filename: string;
  downloadUrl: string;
  pageUrl: string;
  categories?: string[];
  gameVersions?: string[];
}

export interface BatchModrinthLookupResponse {
  matches: Record<string, BatchModrinthLookupHit>;
}

export type SuggestionType = "mod" | "resourcepack" | "mod-update" | "feedback";
export type SuggestionStatus = "pending" | "approved" | "updated" | "declined";

export type FeedbackSubType =
  | "server_bug"
  | "web_bug"
  | "installer_bug"
  | "feature"
  | "admin_request"
  | "other";

export type AdminRequestTarget = "server_op" | "web_admin" | "both";

export interface FeedbackAttachmentMeta {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface SuggestionItem {
  id?: string;
  source?: "github" | "kv";
  issueNumber: number;
  issueUrl: string;
  title: string;
  type: SuggestionType;
  subType?: FeedbackSubType;
  adminTarget?: AdminRequestTarget;
  privateToAdmins?: boolean;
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
  suggestedSide?: "both" | "client" | "server" | "unknown";
  suggestedOptional?: boolean;
  suggestedRpMode?: "admin" | "auto" | "optional";
  notes?: string;
  declineReason?: string;
  attachmentAssetId?: number;
  attachmentAssetName?: string;
  attachmentReleaseTag?: string;
  kvAttachments?: FeedbackAttachmentMeta[];
  upvotes: number;
  upvoters: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TrashedSuggestionRecord {
  issueNumber: number;
  issueUrl: string;
  type: SuggestionType;
  targetName: string;
  targetUrl?: string;
  submitterName: string;
  attachmentAssetId?: number;
  attachmentAssetName?: string;
  attachmentReleaseTag?: string;
  declineReason?: string;
  trashedBy: string;
  trashedAt: string;
  expiresAt: string;
}

export interface ExternalImportPayload {
  assetUrl: string;
  assetType: "mod" | "resourcepack";
  targetFilename?: string;
  suggestionId?: number;
  rpMode?: "auto" | "optional";
  side?: "both" | "client" | "server";
  optional?: boolean;
  optionDefault?: boolean;
  optionDescription?: string;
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
  version_number: string;
  versionNumber: string;
  name: string;
  versionType: string;
  date_published: string;
  datePublished: string;
  filename: string;
  url: string;
  pageUrl: string;
  downloadUrl: string;
  loaders: string[];
  gameVersions: string[];
  isMtr4Risk: boolean;
  mtr4Risk: boolean;
  mtr4WarningReason?: string;
}

export type CustomFileLookupStatus =
  | "exact_match"
  | "newer_on_modrinth"
  | "same_version_by_name"
  | "local_newer"
  | "name_match"
  | "not_found";

export interface CustomFileLookupProject {
  projectId: string;
  slug: string;
  title: string;
  projectType: "mod" | "resourcepack";
  pageUrl: string;
  serverSide?: "required" | "optional" | "unsupported" | "unknown";
  clientSide?: "required" | "optional" | "unsupported" | "unknown";
}

export interface CustomFileLookupVersionSummary {
  id: string;
  version_number: string;
  date_published: string;
  url: string;
  isMtr4Risk: boolean;
  mtr4WarningReason?: string;
}

export interface CustomFileLookupResult {
  status: CustomFileLookupStatus;
  matchedBy: "sha512" | "name" | "none";
  localVersion?: string;
  localDate?: string;
  project?: CustomFileLookupProject;
  matchedVersion?: CustomFileLookupVersionSummary;
  latestCompatibleVersion?: CustomFileLookupVersionSummary;
  recommendedVersion?: CustomFileLookupVersionSummary;
  canSwitchToModrinth: boolean;
  messageZh: string;
  messageEn: string;
}

export interface CustomFileScanFinding {
  path: string;
  name: string;
  filename: string;
  kind: "mod" | "resourcepack";
  side?: "both" | "client" | "server";
  optional?: boolean;
  rpMode?: "auto" | "optional";
  currentVersion?: string;
  hash?: string;
  lookup: CustomFileLookupResult;
}

export interface DismissedCustomScanRecord {
  path: string;
  name: string;
  kind: "mod" | "resourcepack";
  reason?: string;
  dismissedBy: string;
  dismissedAt: string;
}

export interface CustomFilesScanResponse {
  scannedAt: string;
  totalCustomFiles: number;
  findings: CustomFileScanFinding[];
  dismissed: DismissedCustomScanRecord[];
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
      side?: "both" | "client" | "server";
      meta_folder?: "mods" | "config/paxi/resourcepacks" | "resourcepacks";
      mtr4Risk?: boolean;
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
      categoryId?: string;
    }
  | {
      op: "modrinth_update";
      path?: string;
      name?: string;
      url: string;
      side?: "both" | "client" | "server";
      currentVersion?: string;
      newVersion?: string;
    }
  | {
      op: "curseforge_add";
      url: string;
      name?: string;
      side?: "both" | "client" | "server";
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
      categoryId?: string;
    }
  | {
      op: "url_add_rp_auto" | "url_add_rp_optional";
      url: string;
      name?: string;
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
      categoryId?: string;
    }
  | {
      op: "url_add_mod";
      url: string;
      name?: string;
      side?: "both" | "client" | "server";
      optional?: boolean;
      optional_default?: boolean;
      optional_description?: string;
      categoryId?: string;
    }
  | {
      op: "set_optional";
      path: string;
      name?: string;
      kind?: "mod" | "resourcepack";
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
  ownerOnly?: boolean;
  silent?: boolean;
}

export interface AuditLogPageResponse {
  items: AuditLogEntry[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface PublicChangelogEntry {
  id: string;
  createdAt: string;
  summaryZh: string;
  summaryEn: string;
  changesZh: string[];
  changesEn: string[];
  hiddenUntilUnlocked?: boolean;
  lockedSections?: VisibilitySectionKey[];
  publishId?: string;
}

export interface ChangelogItem {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface PublicChangelogPageResponse {
  mode: "summary";
  items: PublicChangelogEntry[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

export interface GitChangelogPageResponse {
  mode: "git";
  items: ChangelogItem[];
  page: number;
  perPage: number;
  hasMore: boolean;
  cached: boolean;
}

export type ChangelogPageResponse = PublicChangelogPageResponse | GitChangelogPageResponse;
