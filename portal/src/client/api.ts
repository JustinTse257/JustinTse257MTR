import type {
  AdminRequestTarget,
  AdminUserRecord,
  AternosTodoItem,
  BatchOperation,
  CustomFileLookupResult,
  CustomFilesScanResponse,
  DismissedCustomScanRecord,
  FeedbackAttachmentMeta,
  FeedbackSubType,
  LauncherVerifiedMap,
  LauncherVerifiedStatus,
  ModrinthSearchPageResponse,
  ModrinthVersionOption,
  ModUpdateCheckItem,
  PackInventory,
  PortalConfig,
  PublicUser,
  ServerStatusResponse,
  SessionResponse,
  SiteContentConfig,
  SuggestionItem,
  SuggestionStatus,
  SuggestionType
} from "../shared/types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let previewAsHeaderValue: string | null = null;

/** In-memory only (never persisted to localStorage). Honored server-side ONLY for real owner sessions. */
export function setPreviewAsHeader(value: string | null): void {
  previewAsHeaderValue = value && value.trim() ? value.trim() : null;
}

export function getPreviewAsHeader(): string | null {
  return previewAsHeaderValue;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(previewAsHeaderValue ? { "X-Portal-Preview-As": previewAsHeaderValue } : {}),
      ...(init?.headers || {})
    }
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(String(data.error || `HTTP ${res.status}`), res.status);
  }
  return data as T;
}

export const api = {
  getConfig: () => req<PortalConfig>("/api/config"),
  getBootstrap: () =>
    req<{
      authenticated: boolean;
      user: PublicUser | null;
      effectiveUser?: PublicUser | null;
      config: PortalConfig;
      visibility: import("../shared/types").VisibilityMap;
      previewActive?: { mode: string; label: string };
    }>("/api/bootstrap"),
  getServerStatus: () => req<ServerStatusResponse>("/api/server-status"),
  getMe: () => req<SessionResponse>("/api/auth/me"),
  register: (payload: {
    displayName: string;
    password: string;
    inviteCode?: string;
    minecraftId?: string;
    email?: string;
    adminNote?: string;
    rememberMe?: boolean;
  }) =>
    req<{ ok: boolean; user: PublicUser; notifyAdminTextZh: string; notifyAdminTextEn: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  login: (payload: {
    displayName?: string;
    identifier?: string;
    password: string;
    mode?: "member" | "admin";
    rememberMe?: boolean;
  }) =>
    req<{ ok: boolean; user: PublicUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  createAuthRelay: (targetOrigin: string) =>
    req<{ ok: boolean; code: string; expiresIn: number; targetOrigin: string }>("/api/auth/relay/create", {
      method: "POST",
      body: JSON.stringify({ targetOrigin })
    }),
  redeemAuthRelay: (code: string) =>
    req<{ ok: boolean; user: PublicUser }>("/api/auth/relay/redeem", {
      method: "POST",
      body: JSON.stringify({ code })
    }),
  updateProfile: (payload: {
    displayName?: string;
    avatarColor?: string;
    avatarDataUrl?: string | null;
    devMode?: boolean;
    minecraftId?: string | null;
    email?: string | null;
  }) =>
    req<{ ok: boolean; user: PublicUser }>("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    req<{ ok: boolean; user: PublicUser }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  forgotPassword: (payload: { displayName: string }) =>
    req<{ ok: boolean; messageZh: string; messageEn: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  getPack: (refresh = false) => req<PackInventory>(`/api/pack${refresh ? "?refresh=1" : ""}`),
  getServerInfo: () => req<import("../shared/types").ServerConnectionResponse>("/api/server-info"),

  searchModrinth: (params: {
    q: string;
    type: "mod" | "resourcepack";
    only1194?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams({
      q: params.q,
      type: params.type,
      only1194: params.only1194 === false ? "0" : "1",
      limit: String(params.limit ?? 15),
      offset: String(params.offset ?? 0)
    });
    return req<ModrinthSearchPageResponse>(`/api/modrinth/search?${qs.toString()}`);
  },

  getModrinthVersions: (
    projectIdOrSlug: string,
    type: "mod" | "resourcepack",
    only1194 = true,
    slug?: string,
    signal?: AbortSignal
  ) => {
    const qs = new URLSearchParams({ type, only1194: only1194 ? "1" : "0" });
    if (slug) qs.set("slug", slug);
    return req<{ projectId: string; slug: string; type: "mod" | "resourcepack"; versions: ModrinthVersionOption[] }>(
      `/api/modrinth/project/${encodeURIComponent(projectIdOrSlug)}/versions?${qs.toString()}`,
      { signal }
    );
  },

  listSuggestions: (refresh = false) =>
    req<{ items: SuggestionItem[]; settings?: import("../shared/types").SuggestionBoardSettings }>(
      `/api/suggestions${refresh ? "?refresh=1" : ""}`
    ),

  submitSuggestion: (payload: {
    type: SuggestionType;
    targetName: string;
    targetUrl?: string;
    modFile?: string;
    currentVersion?: string;
    suggestedSide?: "both" | "client" | "server" | "unknown";
    suggestedOptional?: boolean;
    suggestedRpMode?: "admin" | "auto" | "optional";
    notes?: string;
    attachmentAssetId?: number;
    attachmentAssetName?: string;
    attachmentReleaseTag?: string;
    subType?: FeedbackSubType;
    adminTarget?: AdminRequestTarget;
    privateToAdmins?: boolean;
    attachmentIds?: string[];
  }) =>
    req<{ ok: boolean; deduplicated: boolean; id?: string; issueNumber?: number; issueUrl?: string; item?: SuggestionItem }>(
      "/api/suggestions",
      {
        method: "POST",
        body: JSON.stringify(payload)
      }
    ),

  uploadFeedbackAttachment: (file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return req<{
      ok: boolean;
      attachment: FeedbackAttachmentMeta;
      remainingToday: number;
      limitPerDay: number;
    }>("/api/suggestions/attachments", {
      method: "POST",
      body: form
    });
  },

  deleteFeedbackAttachment: (id: string) =>
    req<{ ok: boolean; deletedId: string }>(`/api/suggestions/attachments/${encodeURIComponent(id)}`, {
      method: "DELETE"
    }),

  uploadSuggestionAttachment: (file: File, kind: "mod" | "resourcepack") =>
    req<{
      ok: boolean;
      downloadUrl: string;
      assetName: string;
      assetId?: number;
      releaseTag: string;
      releaseUrl: string;
      remainingToday: number;
      limitPerDay: number;
    }>("/api/suggestions/upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Upload-Filename": encodeURIComponent(file.name),
        "X-Upload-Kind": kind
      },
      body: file
    }),

  getChangelog: (page = 1, perPage = 20, mode: "summary" | "git" = "summary", includeHidden = false) =>
    req<import("../shared/types").ChangelogPageResponse>(
      `/api/changelog?page=${page}&per_page=${perPage}${mode === "git" ? "&mode=git" : ""}${includeHidden ? "&include_hidden=1" : ""}`
    ),

  // Admin / Owner
  adminUpdateServerInfo: (payload: {
    address?: string;
    backupAddress?: string;
    noteZh?: string;
    noteEn?: string;
    helperUrl?: string;
  }) =>
    req<{ ok: boolean; serverInfo: import("../shared/types").ServerConnectionResponse }>("/api/admin/server-info", {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  adminUpdateLauncherStatus: (payload: { statuses?: Record<string, LauncherVerifiedStatus>; id?: string; status?: LauncherVerifiedStatus }) =>
    req<{ ok: boolean; changedCount: number; launcherVerifiedStatus: LauncherVerifiedMap }>("/api/admin/launcher-status", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  adminSaveSiteContent: (payload: Partial<SiteContentConfig>) =>
    req<{ ok: boolean; siteContent: SiteContentConfig }>("/api/admin/site-content", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  adminTranslateSiteContent: (payload: {
    kind: "announcement" | "faq" | "rule";
    direction: "zh_to_en" | "en_to_zh";
    text?: string;
    title?: string;
    body?: string;
    tags?: string[];
  }) =>
    req<{
      ok: boolean;
      usedAi: boolean;
      text?: string;
      title?: string;
      body?: string;
      tags?: string[];
      modelUsed?: string;
      error?: string;
    }>("/api/admin/ai/translate-site-content", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  adminDeleteChangelog: (id: string) =>
    req<{ ok: boolean; deletedId: string }>(`/api/admin/changelog/${encodeURIComponent(id)}`, {
      method: "DELETE"
    }),
  adminGetPendingQueue: () =>
    req<{ ok: boolean; operations: BatchOperation[]; updatedAt: string | null }>("/api/admin/pending-queue"),
  adminSavePendingQueue: (operations: BatchOperation[]) =>
    req<{ ok: boolean; count: number; operations: BatchOperation[]; updatedAt: string | null }>("/api/admin/pending-queue", {
      method: "PUT",
      body: JSON.stringify({ operations })
    }),
  adminClearPendingQueue: () =>
    req<{ ok: boolean; count: number; operations: BatchOperation[] }>("/api/admin/pending-queue", {
      method: "DELETE"
    }),
  adminListAuditLogs: (offset = 0, limit = 20) =>
    req<import("../shared/types").AuditLogPageResponse>(`/api/admin/audit-logs?offset=${offset}&limit=${limit}`),
  adminListUsers: () => req<{ users: AdminUserRecord[]; pendingCount: number }>("/api/admin/users"),
  adminCreateUser: (payload: {
    displayName: string;
    password: string;
    initialRole?: "pending" | "approved" | "admin";
    mustChangePassword?: boolean;
    avatarColor?: string;
    minecraftId?: string;
    email?: string;
    adminNote?: string;
  }) =>
    req<{ ok: boolean; user: AdminUserRecord }>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  adminEditUser: (
    id: string,
    payload: {
      displayName?: string;
      avatarColor?: string;
      avatarDataUrl?: string | null;
      role?: "member" | "admin";
      status?: "pending" | "approved" | "disabled";
      newPassword?: string;
      mustChangePassword?: boolean;
      minecraftId?: string | null;
      email?: string | null;
      adminNote?: string | null;
    }
  ) =>
    req<{ ok: boolean; user: AdminUserRecord }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  adminApproveUser: (id: string) =>
    req<{ ok: boolean; user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  adminSetUserRole: (id: string, role: "member" | "admin") =>
    req<{ ok: boolean; user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}/role`, {
      method: "POST",
      body: JSON.stringify({ role })
    }),
  adminSetUserStatus: (id: string, status: "approved" | "disabled") =>
    req<{ ok: boolean; user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify({ status })
    }),
  adminResetPassword: (id: string, newPassword: string, mustChangePassword?: boolean) =>
    req<{ ok: boolean; user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ newPassword, ...(mustChangePassword !== undefined ? { mustChangePassword } : {}) })
    }),
  adminDeleteUser: (id: string) =>
    req<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" }),

  adminSaveDescription: (payload: { path: string; zh?: string; en?: string }) =>
    req<{ ok: boolean; path: string; description: { zh?: string; en?: string } | null }>("/api/admin/descriptions", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),

  adminGenerateDescription: (payload: {
    path?: string;
    name: string;
    filename?: string;
    kind: "mod" | "resourcepack";
    rawDescription?: string;
    modrinthProjectId?: string;
    modrinthVersionId?: string;
    existingZh?: string;
    existingEn?: string;
    save?: boolean;
    regenerate?: boolean;
  }) =>
    req<{
      ok: boolean;
      usedAi: boolean;
      modelUsed?: string;
      source?: "ai";
      zh: string;
      en: string;
      requiredDependencies?: string[];
      fallbackReason?: string;
      saved: boolean;
      skippedManual: boolean;
    }>("/api/admin/generate-description", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  adminBackfillMissingDescriptions: (payload?: { limit?: number; includeBuiltin?: boolean }) =>
    req<{
      ok: boolean;
      processed: number;
      skipped: number;
      failed: number;
      remaining: number;
      items: Array<{
        path: string;
        name: string;
        kind: "mod" | "resourcepack";
        status: "generated" | "skipped" | "failed";
        zh?: string;
        en?: string;
        modelUsed?: string;
        reason?: string;
      }>;
    }>("/api/admin/descriptions/backfill-missing", {
      method: "POST",
      body: JSON.stringify(payload || {})
    }),

  adminCheckUpdates: () => req<{ checkedAt: string; updates: ModUpdateCheckItem[] }>("/api/admin/check-updates"),

  adminModrinthLookup: (payload: {
    sha512?: string;
    filename: string;
    name?: string;
    kind?: "mod" | "resourcepack";
    currentVersion?: string;
    fileDate?: string;
  }) =>
    req<{ ok: boolean; lookup: CustomFileLookupResult }>("/api/admin/modrinth-lookup", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  adminModrinthLookupBatch: (hashes: string[]) =>
    req<import("../shared/types").BatchModrinthLookupResponse>("/api/admin/modrinth-lookup-batch", {
      method: "POST",
      body: JSON.stringify({ hashes })
    }),

  adminScanCustomFiles: () => req<CustomFilesScanResponse>("/api/admin/scan-custom-files"),

  adminListDismissedCustomScans: () =>
    req<{ dismissed: DismissedCustomScanRecord[] }>("/api/admin/custom-scan/dismissed"),

  adminDismissCustomScan: (payload: {
    path: string;
    name?: string;
    kind?: "mod" | "resourcepack";
    reason?: string;
  }) =>
    req<{ ok: boolean; record: DismissedCustomScanRecord; dismissed: DismissedCustomScanRecord[] }>(
      "/api/admin/custom-scan/dismiss",
      {
        method: "POST",
        body: JSON.stringify(payload)
      }
    ),

  adminRestoreCustomScan: (path: string) =>
    req<{ ok: boolean; restored: boolean; dismissed: DismissedCustomScanRecord[] }>(
      "/api/admin/custom-scan/restore",
      {
        method: "POST",
        body: JSON.stringify({ path })
      }
    ),

  adminUploadRelease: (file: File) =>
    req<{
      ok: boolean;
      downloadUrl: string;
      assetName: string;
      assetId?: number;
      releaseTag: string;
      releaseUrl: string;
    }>("/api/admin/upload-release", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Upload-Filename": encodeURIComponent(file.name)
      },
      body: file
    }),

  adminBatchSync: (
    operations: BatchOperation[],
    options?: { silentPublic?: boolean; clearQueue?: boolean }
  ) =>
    req<{
      ok: boolean;
      triggered: boolean;
      workflowUrl: string;
      aternosTodos: AternosTodoItem[];
      publishId?: string;
      deferredChangelog?: boolean;
      hiddenUntilUnlocked?: boolean;
    }>("/api/admin/batch-sync", {
      method: "POST",
      body: JSON.stringify({
        operations,
        ...(options?.silentPublic ? { silentPublic: true } : {}),
        ...(options?.clearQueue !== undefined ? { clearQueue: options.clearQueue } : {})
      })
    }),

  adminResolveSuggestion: (
    issueIdOrNumber: number | string,
    payload: { decision: Exclude<SuggestionStatus, "pending">; reason?: string }
  ) =>
    req<{
      ok: boolean;
      item: SuggestionItem;
      whatsappMessage: string;
      trashed?: boolean;
      trashedRecord?: import("../shared/types").TrashedSuggestionRecord;
    }>(`/api/admin/suggestions/${encodeURIComponent(String(issueIdOrNumber))}/resolve`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  adminListTrash: () =>
    req<{
      items: Array<import("../shared/types").TrashedSuggestionRecord & { expired: boolean; remainingDays: number }>;
      retentionDays: number;
    }>("/api/admin/trash"),

  adminRestoreTrash: (issueNumber: number) =>
    req<{ ok: boolean; item: SuggestionItem }>(`/api/admin/trash/${issueNumber}/restore`, {
      method: "POST"
    }),

  adminPermanentDeleteTrash: (issueNumber: number) =>
    req<{ ok: boolean; deletedAsset: boolean; alreadyMissing: boolean }>(`/api/admin/trash/${issueNumber}`, {
      method: "DELETE"
    }),

  adminPurgeExpiredTrash: () =>
    req<{ ok: boolean; purgedCount: number; remainingCount: number }>("/api/admin/trash/purge-expired", {
      method: "POST"
    }),

  adminImportExternalAsset: (
    payload: import("../shared/types").ExternalImportPayload & { skipAudit?: boolean }
  ) =>
    req<{ ok: boolean; triggered: boolean; workflowUrl: string }>("/api/admin/import-external", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  adminListVisibility: () =>
    req<{ sections: import("../shared/types").AdminVisibilityItem[]; isOwner: boolean }>("/api/admin/visibility"),

  adminSaveVisibilityBundle: (payload: {
    silent?: boolean;
    sections?: Array<{
      section: import("../shared/types").VisibilitySectionKey;
      enabled?: boolean;
      displayMode?: import("../shared/types").VisibilityDisplayMode;
      hideMessage?: boolean;
      showAuthButtons?: boolean;
      messageZh?: string;
      messageEn?: string;
      roleMessages?: Partial<
        Record<
          import("../shared/types").VisibilityRole,
          { messageZh?: string | null; messageEn?: string | null } | null
        >
      > | null;
      allowedRoles?: import("../shared/types").VisibilityRole[];
      allowUserIds?: string[];
      denyUserIds?: string[];
    }>;
    packDisplay?: {
      settings?: {
        sortMode?: import("../shared/types").PackSortMode;
        customOrderMods?: string[];
        customOrderRps?: string[];
        mergeAdjacentLocked?: boolean;
        mergedLockedTemplateZh?: string;
        mergedLockedTemplateEn?: string;
        mergeInstallTerminalLocks?: boolean;
        mergedInstallTerminalMessageZh?: string;
        mergedInstallTerminalMessageEn?: string;
        mergeInstallTerminalRoles?: import("../shared/types").VisibilityRole[];
        mergedInstallTerminalHideMessage?: boolean;
        mergedInstallTerminalShowAuthButtons?: boolean;
        mergedInstallTerminalRoleMessages?: Partial<
          Record<
            import("../shared/types").VisibilityRole,
            { messageZh?: string | null; messageEn?: string | null } | null
          >
        > | null;
        pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner | null;
        pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner | null;
        categories?: import("../shared/types").PackCategory[];
        itemCategories?: Record<string, string>;
      };
      items?: Array<{
        path: string;
        categoryId?: string | null;
        enabled?: boolean;
        displayMode?: import("../shared/types").VisibilityDisplayMode;
        hideMessage?: boolean;
        messageZh?: string;
        messageEn?: string;
        roleMessages?: Partial<
          Record<
            import("../shared/types").VisibilityRole,
            { messageZh?: string | null; messageEn?: string | null } | null
          >
        > | null;
        allowedRoles?: import("../shared/types").VisibilityRole[];
        allowUserIds?: string[];
        denyUserIds?: string[];
        highlight?: import("../shared/types").ItemHighlightBadge | null;
      }>;
    };
    suggestionBoard?: Partial<import("../shared/types").SuggestionBoardSettings>;
  }) =>
    req<{
      ok: boolean;
      changed: boolean;
      skippedAudit: boolean;
      silent: boolean;
      totalChanges: number;
      updatedSections: import("../shared/types").VisibilitySectionKey[];
      unlockedChangelogs: number;
      sections: import("../shared/types").AdminVisibilityItem[];
      suggestionBoard: import("../shared/types").SuggestionBoardSettings;
      packDisplaySettings?: {
        sortMode: import("../shared/types").PackSortMode;
        customOrderMods: string[];
        customOrderRps: string[];
        mergeAdjacentLocked: boolean;
        mergedLockedTemplateZh: string;
        mergedLockedTemplateEn: string;
        mergeInstallTerminalLocks: boolean;
        mergedInstallTerminalMessageZh: string;
        mergedInstallTerminalMessageEn: string;
        mergeInstallTerminalRoles: import("../shared/types").VisibilityRole[];
        mergedInstallTerminalHideMessage: boolean;
        mergedInstallTerminalShowAuthButtons: boolean;
        mergedInstallTerminalRoleMessages?: import("../shared/types").VisibilityRoleMessages;
        pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner;
        pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner;
        categories: import("../shared/types").PackCategory[];
      };
    }>("/api/admin/visibility-bundle", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),

  adminUpdateVisibility: (
    section: import("../shared/types").VisibilitySectionKey,
    patch: {
      enabled?: boolean;
      displayMode?: import("../shared/types").VisibilityDisplayMode;
      hideMessage?: boolean;
      messageZh?: string;
      messageEn?: string;
      roleMessages?: Partial<
        Record<
          import("../shared/types").VisibilityRole,
          { messageZh?: string | null; messageEn?: string | null } | null
        >
      > | null;
      allowedRoles?: import("../shared/types").VisibilityRole[];
      allowUserIds?: string[];
      denyUserIds?: string[];
      showAuthButtons?: boolean;
      silent?: boolean;
    }
  ) =>
    req<{ ok: boolean; sections: import("../shared/types").AdminVisibilityItem[] }>(
      `/api/admin/visibility/${encodeURIComponent(section)}`,
      {
        method: "PUT",
        body: JSON.stringify(patch)
      }
    ),

  listDraftPolls: () =>
    req<{
      visible?: boolean;
      polls: import("../shared/types").PublicDraftPoll[];
    }>("/api/draft-polls"),

  voteDraftPoll: (id: string, vote: "up" | "down" | "clear") =>
    req<{ ok: boolean; poll: import("../shared/types").PublicDraftPoll }>(
      `/api/draft-polls/${encodeURIComponent(id)}/vote`,
      { method: "POST", body: JSON.stringify({ vote }) }
    ),

  commentDraftPoll: (id: string, text: string) =>
    req<{ ok: boolean; poll: import("../shared/types").PublicDraftPoll }>(
      `/api/draft-polls/${encodeURIComponent(id)}/comment`,
      { method: "POST", body: JSON.stringify({ text }) }
    ),

  adminBatchUpdateVisibility: (
    sections: Array<{
      section: import("../shared/types").VisibilitySectionKey;
      enabled?: boolean;
      displayMode?: import("../shared/types").VisibilityDisplayMode;
      hideMessage?: boolean;
      showAuthButtons?: boolean;
      messageZh?: string;
      messageEn?: string;
      roleMessages?: Partial<
        Record<
          import("../shared/types").VisibilityRole,
          { messageZh?: string | null; messageEn?: string | null } | null
        >
      > | null;
      allowedRoles?: import("../shared/types").VisibilityRole[];
      allowUserIds?: string[];
      denyUserIds?: string[];
    }>,
    silent = false
  ) =>
    req<{
      ok: boolean;
      updatedSections: import("../shared/types").VisibilitySectionKey[];
      sections: import("../shared/types").AdminVisibilityItem[];
    }>("/api/admin/visibility/batch", {
      method: "PUT",
      body: JSON.stringify({ sections, ...(silent ? { silent: true } : {}) })
    }),

  adminGetPackDisplay: () =>
    req<import("../shared/types").AdminPackDisplayResponse>("/api/admin/pack-display"),

  adminUpdatePackDisplaySettings: (patch: {
    sortMode?: import("../shared/types").PackSortMode;
    customOrderMods?: string[];
    customOrderRps?: string[];
    mergeAdjacentLocked?: boolean;
    mergedLockedTemplateZh?: string;
    mergedLockedTemplateEn?: string;
    mergeInstallTerminalLocks?: boolean;
    mergedInstallTerminalMessageZh?: string;
    mergedInstallTerminalMessageEn?: string;
    mergeInstallTerminalRoles?: import("../shared/types").VisibilityRole[];
    mergedInstallTerminalHideMessage?: boolean;
    mergedInstallTerminalShowAuthButtons?: boolean;
    mergedInstallTerminalRoleMessages?: Partial<Record<import("../shared/types").VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>> | null;
    pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner | null;
    pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner | null;
    categories?: import("../shared/types").PackCategory[];
    itemCategories?: Record<string, string>;
  }) =>
    req<{
      ok: boolean;
      settings: {
        sortMode: import("../shared/types").PackSortMode;
        customOrderMods: string[];
        customOrderRps: string[];
        mergeAdjacentLocked: boolean;
        mergedLockedTemplateZh: string;
        mergedLockedTemplateEn: string;
        mergeInstallTerminalLocks: boolean;
        mergedInstallTerminalMessageZh: string;
        mergedInstallTerminalMessageEn: string;
        mergeInstallTerminalRoles: import("../shared/types").VisibilityRole[];
        mergedInstallTerminalHideMessage: boolean;
        mergedInstallTerminalShowAuthButtons: boolean;
        mergedInstallTerminalRoleMessages?: import("../shared/types").VisibilityRoleMessages;
        pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner;
        pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner;
        categories: import("../shared/types").PackCategory[];
      };
    }>("/api/admin/pack-display/settings", {
      method: "PATCH",
      body: JSON.stringify(patch)
    }),

  adminBatchUpdatePackDisplay: (payload: {
    settings?: {
      sortMode?: import("../shared/types").PackSortMode;
      customOrderMods?: string[];
      customOrderRps?: string[];
      mergeAdjacentLocked?: boolean;
      mergedLockedTemplateZh?: string;
      mergedLockedTemplateEn?: string;
      mergeInstallTerminalLocks?: boolean;
      mergedInstallTerminalMessageZh?: string;
      mergedInstallTerminalMessageEn?: string;
      mergeInstallTerminalRoles?: import("../shared/types").VisibilityRole[];
      mergedInstallTerminalHideMessage?: boolean;
      mergedInstallTerminalShowAuthButtons?: boolean;
      mergedInstallTerminalRoleMessages?: Partial<Record<import("../shared/types").VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>> | null;
      pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner | null;
      pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner | null;
      categories?: import("../shared/types").PackCategory[];
      itemCategories?: Record<string, string>;
    };
    items?: Array<{
      path: string;
      categoryId?: string | null;
      enabled?: boolean;
      displayMode?: import("../shared/types").VisibilityDisplayMode;
      hideMessage?: boolean;
      messageZh?: string;
      messageEn?: string;
      roleMessages?: Partial<
        Record<
          import("../shared/types").VisibilityRole,
          { messageZh?: string | null; messageEn?: string | null } | null
        >
      > | null;
      allowedRoles?: import("../shared/types").VisibilityRole[];
      allowUserIds?: string[];
      denyUserIds?: string[];
      highlight?: import("../shared/types").ItemHighlightBadge | null;
    }>;
  }) =>
    req<{
      ok: boolean;
      updatedItemCount: number;
      settings: {
        sortMode: import("../shared/types").PackSortMode;
        customOrderMods: string[];
        customOrderRps: string[];
        mergeAdjacentLocked: boolean;
        mergedLockedTemplateZh: string;
        mergedLockedTemplateEn: string;
        mergeInstallTerminalLocks: boolean;
        mergedInstallTerminalMessageZh: string;
        mergedInstallTerminalMessageEn: string;
        mergeInstallTerminalRoles: import("../shared/types").VisibilityRole[];
        mergedInstallTerminalHideMessage: boolean;
        mergedInstallTerminalShowAuthButtons: boolean;
        mergedInstallTerminalRoleMessages?: import("../shared/types").VisibilityRoleMessages;
        pinnedNoticeMods?: import("../shared/types").PinnedNoticeBanner;
        pinnedNoticeRps?: import("../shared/types").PinnedNoticeBanner;
        categories: import("../shared/types").PackCategory[];
      };
      items: import("../shared/types").AdminPackItemVisibilityEntry[];
    }>("/api/admin/pack-display/batch", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),

  adminUpdatePackItemVisibility: (payload: {
    path: string;
    categoryId?: string | null;
    enabled?: boolean;
    displayMode?: import("../shared/types").VisibilityDisplayMode;
    hideMessage?: boolean;
    messageZh?: string;
    messageEn?: string;
    roleMessages?: Partial<
      Record<
        import("../shared/types").VisibilityRole,
        { messageZh?: string | null; messageEn?: string | null } | null
      >
    > | null;
    allowedRoles?: import("../shared/types").VisibilityRole[];
    allowUserIds?: string[];
    denyUserIds?: string[];
    highlight?: import("../shared/types").ItemHighlightBadge | null;
  }) =>
    req<{
      ok: boolean;
      categories?: import("../shared/types").PackCategory[];
      items: import("../shared/types").AdminPackItemVisibilityEntry[];
    }>("/api/admin/pack-display/items", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),

  adminGetSuggestionSettings: () =>
    req<{ settings: import("../shared/types").SuggestionBoardSettings }>("/api/admin/suggestion-settings"),

  adminUpdateSuggestionSettings: (patch: Partial<import("../shared/types").SuggestionBoardSettings>) =>
    req<{ ok: boolean; settings: import("../shared/types").SuggestionBoardSettings }>(
      "/api/admin/suggestion-settings",
      {
        method: "PATCH",
        body: JSON.stringify(patch)
      }
    ),

  adminListDrafts: () =>
    req<{ items: import("../shared/types").PackDraftItem[] }>("/api/admin/drafts"),

  adminUploadDraftFile: (file: File) =>
    req<{
      ok: boolean;
      downloadUrl: string;
      assetName: string;
      assetId?: number;
      releaseTag: string;
      releaseUrl: string;
    }>("/api/admin/drafts/upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Upload-Filename": encodeURIComponent(file.name)
      },
      body: file
    }),

  adminCreateDraft: (payload: {
    kind: "mod" | "resourcepack";
    name: string;
    sourceType?: import("../shared/types").DraftSourceType;
    url?: string;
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
    ownerOnly?: boolean;
    visibility?: import("../shared/types").DraftVisibility;
    teaserMessageZh?: string;
    teaserMessageEn?: string;
    pollExpiresAt?: string | null;
    pollExpireAction?: import("../shared/types").DraftExpireAction;
    pollCleanupAction?: import("../shared/types").DraftCleanupAction;
  }) =>
    req<{ ok: boolean; item: import("../shared/types").PackDraftItem }>("/api/admin/drafts", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  adminCreateDraftsBatch: (
    items: Array<{
      kind: "mod" | "resourcepack";
      name: string;
      sourceType?: import("../shared/types").DraftSourceType;
      url?: string;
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
      ownerOnly?: boolean;
      visibility?: import("../shared/types").DraftVisibility;
      teaserMessageZh?: string;
      teaserMessageEn?: string;
      pollExpiresAt?: string | null;
      pollExpireAction?: import("../shared/types").DraftExpireAction;
      pollCleanupAction?: import("../shared/types").DraftCleanupAction;
    }>
  ) =>
    req<{ ok: boolean; items: import("../shared/types").PackDraftItem[]; count: number }>("/api/admin/drafts/batch", {
      method: "POST",
      body: JSON.stringify({ items })
    }),

  adminUpdateDraft: (
    id: string,
    patch: Partial<{
      name: string;
      url: string;
      sourceType: import("../shared/types").DraftSourceType;
      side: "both" | "client" | "server";
      rpMode: "auto" | "optional";
      optionDefault: boolean;
      optionDescription: string;
      descriptionZh: string;
      descriptionEn: string;
      notes: string;
      ownerOnly: boolean;
      visibility: import("../shared/types").DraftVisibility;
      teaserMessageZh: string;
      teaserMessageEn: string;
      pollExpiresAt: string | null;
      pollExpireAction: import("../shared/types").DraftExpireAction;
      pollCleanupAction: import("../shared/types").DraftCleanupAction;
      pollStatus: "open" | "locked" | "archived";
    }>
  ) =>
    req<{ ok: boolean; item: import("../shared/types").PackDraftItem }>(
      `/api/admin/drafts/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(patch)
      }
    ),

  adminDeleteDraft: (id: string, keepAsset = false) =>
    req<{ ok: boolean; deletedAsset: boolean; alreadyMissing: boolean; archivedPoll?: boolean }>(
      `/api/admin/drafts/${encodeURIComponent(id)}${keepAsset ? "?keepAsset=1" : ""}`,
      {
        method: "DELETE"
      }
    )
};
