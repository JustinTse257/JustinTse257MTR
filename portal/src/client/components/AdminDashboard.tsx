import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminUserRecord,
  AternosTodoItem,
  BatchOperation,
  CustomFileLookupResult,
  CustomFileScanFinding,
  DismissedCustomScanRecord,
  Lang,
  ModrinthSearchHit,
  ModrinthVersionOption,
  ModUpdateCheckItem,
  PackCategory,
  PackDraftItem,
  PackInventory,
  PortalConfig,
  PublicUser,
  ServerConnectionResponse,
  SuggestionItem,
  TrashedSuggestionRecord,
  VisibilityMap
} from "../../shared/types";
import { formatUnsupOptionDescription, stripUnsupPrefix } from "../../shared/mtr3";
import { DEFAULT_PACK_CATEGORIES } from "../../shared/visibilityDefaults";
import { api } from "../api";
import {
  analyzeQueueCollisions,
  applyBatchDefaultsToQueue,
  type BatchUploadDefaults,
  type BatchUploadRow,
  type BatchUploadTouchedField
} from "../batchUploadHelpers";
import { DECLINE_PRESETS, getDict } from "../i18n";
import {
  getCachedAdminDismissedScans,
  getCachedAdminDrafts,
  getCachedAdminTrash,
  getCachedAdminUsers,
  getRamCacheEpoch,
  setCachedAdminDismissedScans,
  setCachedAdminDrafts,
  setCachedAdminTrash,
  setCachedAdminUsers
} from "../ramCache";
import {
  inspectModJar,
  inspectResourcePackZip,
  MAX_DIRECT_UPLOAD_BYTES,
  suggestModCategoryId,
  type ModJarInspectSuccess,
  type ResourcePackZipInspectSuccess
} from "../zipInspect";
import { AdminDraftsPanel } from "./AdminDraftsPanel";
import { AdminSiteContentPanel } from "./AdminSiteContentPanel";
import { AdminVisibilityPanel } from "./AdminVisibilityPanel";
import { Avatar } from "./Avatar";
import { generateStrongPassword, ProfileSettingsModal } from "./ProfileSettingsModal";
import {
  AlertIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  InboxIcon,
  KeyIcon,
  LinkSyncIcon,
  ListIcon,
  PackageIcon,
  RefreshIcon,
  RocketIcon,
  SearchIcon,
  ServerIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
  UsersIcon,
  WrenchIcon
} from "./Icons";
import { ModalDialog } from "./ModalDialog";
import { TargetVersionField } from "./TargetVersionField";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../shared/sideOptional";

async function computeFileSha512(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-512", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

interface AdminDashboardProps {
  lang: Lang;
  currentUser: PublicUser;
  config: PortalConfig;
  pack: PackInventory | null;
  serverInfo: ServerConnectionResponse | null;
  suggestions: SuggestionItem[];
  initialTab?: "members" | "modrinth" | "external" | "manage" | "drafts" | "review" | "server" | "visibility";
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
  const [subTab, setSubTab] = useState<
    "members" | "modrinth" | "external" | "manage" | "drafts" | "review" | "server" | "visibility" | "audit"
  >(initialTab === "external" ? "modrinth" : initialTab);
  const [addTab, setAddTab] = useState<"modrinth" | "upload" | "external">(
    initialTab === "external" ? "upload" : "modrinth"
  );
  const [batchUploadRows, setBatchUploadRows] = useState<BatchUploadRow[]>([]);
  const [batchUploadParsing, setBatchUploadParsing] = useState(false);
  const [batchUploadRunning, setBatchUploadRunning] = useState(false);
  const [batchForceOverwrite, setBatchForceOverwrite] = useState(false);
  const [batchDefaults, setBatchDefaults] = useState<BatchUploadDefaults>({
    jarSide: "client",
    jarInstallMode: "auto",
    rpMode: "auto",
    isOptional: false,
    optDefault: true,
    optDesc: "",
    asDraft: false,
    draftOwnerOnly: false,
    categoryId: ""
  });
  const [batchUploadError, setBatchUploadError] = useState("");
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);
  const packCategories: PackCategory[] = useMemo(
    () =>
      Array.isArray(pack?.categories) && pack.categories.length > 0
        ? pack.categories
        : DEFAULT_PACK_CATEGORIES.map((c, idx) => ({ ...c, order: idx })),
    [pack?.categories]
  );

  // Server connection info editor state (synced with App offline status — never stored in localStorage)
  const [srvAddress, setSrvAddress] = useState(serverInfo?.address ?? "");
  const [srvBackupAddress, setSrvBackupAddress] = useState(serverInfo?.backupAddress ?? "");
  const [srvNoteZh, setSrvNoteZh] = useState(serverInfo?.noteZh ?? "");
  const [srvNoteEn, setSrvNoteEn] = useState(serverInfo?.noteEn ?? "");
  const [srvHelperUrl, setSrvHelperUrl] = useState(serverInfo?.helperUrl ?? "");
  const [srvSaving, setSrvSaving] = useState(false);
  const [srvError, setSrvError] = useState("");
  const [siteContentDirty, setSiteContentDirty] = useState(false);
  const [visSectionsDirty, setVisSectionsDirty] = useState(false);
  const [visItemsDirty, setVisItemsDirty] = useState(false);
  const isOnline = !isOffline;

  const isSrvInfoDirty = Boolean(
    serverInfo?.authorized &&
      (srvAddress.trim() !== (serverInfo.address ?? "").trim() ||
        srvBackupAddress.trim() !== (serverInfo.backupAddress ?? "").trim() ||
        srvNoteZh.trim() !== (serverInfo.noteZh ?? "").trim() ||
        srvNoteEn.trim() !== (serverInfo.noteEn ?? "").trim() ||
        srvHelperUrl.trim() !== (serverInfo.helperUrl ?? "").trim())
  );

  useEffect(() => {
    onUnsavedChangesChange?.(isSrvInfoDirty || siteContentDirty || visSectionsDirty || visItemsDirty);
  }, [isSrvInfoDirty, onUnsavedChangesChange, siteContentDirty, visItemsDirty, visSectionsDirty]);

  useEffect(() => {
    return () => {
      onUnsavedChangesChange?.(false);
    };
  }, [onUnsavedChangesChange]);

  useEffect(() => {
    if (serverInfo?.authorized) {
      setSrvAddress(serverInfo.address ?? "");
      setSrvBackupAddress(serverInfo.backupAddress ?? "");
      setSrvNoteZh(serverInfo.noteZh ?? "");
      setSrvNoteEn(serverInfo.noteEn ?? "");
      setSrvHelperUrl(serverInfo.helperUrl ?? "");
    }
  }, [serverInfo]);

  const handleSaveServerInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const msg =
        lang === "zh"
          ? "目前處於離線狀態，無法儲存伺服器連線設定，請恢復網絡後再試。"
          : "You are currently offline. Reconnect to save server connection settings.";
      setSrvError(msg);
      onToast(msg, "err");
      return;
    }
    setSrvError("");
    setSrvSaving(true);
    try {
      const res = await api.adminUpdateServerInfo({
        address: srvAddress.trim(),
        backupAddress: srvBackupAddress.trim(),
        noteZh: srvNoteZh.trim(),
        noteEn: srvNoteEn.trim(),
        helperUrl: srvHelperUrl.trim()
      });
      onServerInfoChange(res.serverInfo);
      onToast(
        lang === "zh"
          ? "伺服器連線設定已儲存，並已寫入操作審計紀錄！"
          : "Server connection settings saved and logged to Audit Log!",
        "ok"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save server info";
      setSrvError(msg);
      onToast(msg, "err");
    } finally {
      setSrvSaving(false);
    }
  };

  const [auditLogs, setAuditLogs] = useState<import("../../shared/types").AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);

  // Pre-approval tweak modal for suggestions (never overwrites formal description with player notes)
  const [approveTarget, setApproveTarget] = useState<SuggestionItem | null>(null);
  const [approveSide, setApproveSide] = useState<"both" | "client" | "server">("both");
  const [approveOptional, setApproveOptional] = useState(false);
  const [approveRpMode, setApproveRpMode] = useState<"auto" | "optional">("auto");
  const [approveRpOptional, setApproveRpOptional] = useState(false);
  const [approveOptDefault, setApproveOptDefault] = useState(true);
  const [approveOptDesc, setApproveOptDesc] = useState("");
  const [approveDraftOwnerOnly, setApproveDraftOwnerOnly] = useState(false);
  const [approveDescZh, setApproveDescZh] = useState("");
  const [approveDescEn, setApproveDescEn] = useState("");
  const [approveAiLoading, setApproveAiLoading] = useState(false);
  const [approveSubmitting, setApproveSubmitting] = useState(false);

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [onlyMissingMcId, setOnlyMissingMcId] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [usersLoading, setUsersLoading] = useState(false);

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
  const [backfillingDesc, setBackfillingDesc] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [mrType, setMrType] = useState<"mod" | "resourcepack">("mod");
  const [mrQuery, setMrQuery] = useState("");
  const [mrOnly1194, setMrOnly1194] = useState(true);
  const [mrHits, setMrHits] = useState<ModrinthSearchHit[]>([]);
  const [mrTotalHits, setMrTotalHits] = useState(0);
  const [mrHasMore, setMrHasMore] = useState(false);
  const [mrSearched, setMrSearched] = useState(false);
  const [mrActiveQuery, setMrActiveQuery] = useState("");
  const [mrError, setMrError] = useState("");
  const [mrLoading, setMrLoading] = useState(false);
  const [mrLoadingMore, setMrLoadingMore] = useState(false);
  const [mrSideMap, setMrSideMap] = useState<Record<string, "both" | "client" | "server">>({});
  const [mrOptMap, setMrOptMap] = useState<Record<string, boolean>>({});
  const [mrRpModeMap, setMrRpModeMap] = useState<Record<string, "auto" | "optional">>({});
  const [mrSelected, setMrSelected] = useState<Record<string, boolean>>({});

  // Standalone Modrinth Add Form with Target Version dropdown (strict state clearing)
  const [mrFormName, setMrFormName] = useState("");
  const [mrFormUrl, setMrFormUrl] = useState("");
  const [mrFormSide, setMrFormSide] = useState<"both" | "client" | "server">("both");
  const [mrFormOptional, setMrFormOptional] = useState(false);
  const [mrFormRpMode, setMrFormRpMode] = useState<"auto" | "optional">("auto");
  const [mrFormRpOptional, setMrFormRpOptional] = useState(false);
  const [mrFormOptDefault, setMrFormOptDefault] = useState(true);
  const [mrFormOptDesc, setMrFormOptDesc] = useState("");
  const [mrFormDraftOwnerOnly, setMrFormDraftOwnerOnly] = useState(false);
  const [mrFormHasProject, setMrFormHasProject] = useState(false);
  const [mrFormVersions, setMrFormVersions] = useState<ModrinthVersionOption[]>([]);
  const [mrFormVersionId, setMrFormVersionId] = useState("");
  const [mrFormVerLoading, setMrFormVerLoading] = useState(false);
  const [mrFormVerError, setMrFormVerError] = useState("");
  const mrVerAbortRef = useRef<AbortController | null>(null);
  const mrVerSeqRef = useRef(0);

  const [extKind, setExtKind] = useState<
    "rp_auto" | "rp_optional" | "mod_both" | "mod_client" | "mod_server" | "curseforge"
  >("rp_auto");
  const [extUrl, setExtUrl] = useState("");
  const [extName, setExtName] = useState("");
  const [extOptional, setExtOptional] = useState(false);
  const [extOptDefault, setExtOptDefault] = useState(true);
  const [extOptDesc, setExtOptDesc] = useState("");
  const [extDraftOwnerOnly, setExtDraftOwnerOnly] = useState(false);
  const [zipMode, setZipMode] = useState<"auto" | "optional">("auto");
  const [zipOptional, setZipOptional] = useState(false);
  const [jarSide, setJarSide] = useState<"both" | "client" | "server">("both");
  const [jarOptional, setJarOptional] = useState(false);
  const [uploadOptDefault, setUploadOptDefault] = useState(true);
  const [uploadOptDesc, setUploadOptDesc] = useState("");
  const [uploadAsDraft, setUploadAsDraft] = useState(false);
  const [uploadDraftOwnerOnly, setUploadDraftOwnerOnly] = useState(false);
  const [uploadingZip, setUploadingZip] = useState(false);
  const [checkingUploadHash, setCheckingUploadHash] = useState(false);
  const [pendingUploadCheck, setPendingUploadCheck] = useState<{
    file: File;
    sha512: string;
    kind: "mod" | "resourcepack";
    lookup: CustomFileLookupResult;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [selectedRemovePaths, setSelectedRemovePaths] = useState<Record<string, boolean>>({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateItems, setUpdateItems] = useState<ModUpdateCheckItem[]>([]);

  // Custom files scan & cross-device KV dismiss/restore state
  const [scanningCustom, setScanningCustom] = useState(false);
  const [customScannedOnce, setCustomScannedOnce] = useState(false);
  const [customTotalCount, setCustomTotalCount] = useState(0);
  const [customFindings, setCustomFindings] = useState<CustomFileScanFinding[]>([]);
  const [dismissedScans, setDismissedScans] = useState<DismissedCustomScanRecord[]>(
    () => getCachedAdminDismissedScans() || []
  );
  const [dismissBusyPath, setDismissBusyPath] = useState<string | null>(null);

  // Unified full-field item editor modal (bilingual description + AI regenerate + optional settings + RP mode)
  const [editItemTarget, setEditItemTarget] = useState<{
    path: string;
    name: string;
    filename: string;
    kind: "mod" | "resourcepack";
    side?: "both" | "client" | "server";
    rpMode?: "auto" | "optional";
    modrinthProjectId?: string;
    modrinthVersionId?: string;
    initialOptional: boolean;
    initialOptDefault: boolean;
    initialOptDesc: string;
    initialRpMode?: "auto" | "optional";
  } | null>(null);
  const [descZh, setDescZh] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descSaving, setDescSaving] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiNotice, setAiNotice] = useState("");
  const [optEnabled, setOptEnabled] = useState(false);
  const [optDefault, setOptDefault] = useState(true);
  const [optDesc, setOptDesc] = useState("");
  const [editRpMode, setEditRpMode] = useState<"auto" | "optional">("auto");

  const [aternosResult, setAternosResult] = useState<{
    workflowUrl: string;
    aternosTodos: AternosTodoItem[];
  } | null>(null);
  const [whatsappModal, setWhatsappModal] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<SuggestionItem | null>(null);
  const [declineReason, setDeclineReason] = useState(DECLINE_PRESETS[0].bilingual);
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPwd, setResetPwd] = useState("");
  const [resetMustChangePwd, setResetMustChangePwd] = useState(false);
  const [ownerEditUser, setOwnerEditUser] = useState<AdminUserRecord | null>(null);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createDisplayName, setCreateDisplayName] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createInitialRole, setCreateInitialRole] = useState<"pending" | "approved" | "admin">("approved");
  const [createMustChangePwd, setCreateMustChangePwd] = useState(false);
  const [createUserBusy, setCreateUserBusy] = useState(false);
  const [createUserError, setCreateUserError] = useState("");
  const [createdCredentials, setCreatedCredentials] = useState<{
    displayName: string;
    password: string;
    roleLabel: string;
  } | null>(null);

  // File.slice() ZIP/JAR inspect preview state (Entries ① & ②)
  const [uploadInspect, setUploadInspect] = useState<ModJarInspectSuccess | ResourcePackZipInspectSuccess | null>(
    null
  );
  const [uploadInspectError, setUploadInspectError] = useState("");

  // GitHub Actions multi-cloud background import state
  const [importingExternal, setImportingExternal] = useState(false);
  const [importWorkflowUrl, setImportWorkflowUrl] = useState<string | null>(null);

  // 7-Day Soft-Delete Trash Bin state
  const [trashItems, setTrashItems] = useState<
    Array<TrashedSuggestionRecord & { expired: boolean; remainingDays: number }>
  >(() => getCachedAdminTrash() || []);
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashBusyIssue, setTrashBusyIssue] = useState<number | "purge" | null>(null);
  const [trashConfirmDelete, setTrashConfirmDelete] = useState<TrashedSuggestionRecord | null>(null);

  // Queue Undo protection snapshot
  const [queueUndoSnapshot, setQueueUndoSnapshot] = useState<BatchOperation[] | null>(null);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    return () => {
      mrVerAbortRef.current?.abort();
    };
  }, []);

  const loadUsers = async () => {
    const reqEpoch = getRamCacheEpoch();
    setUsersLoading(true);
    try {
      const res = await api.adminListUsers();
      if (getRamCacheEpoch() !== reqEpoch) return;
      setCachedAdminUsers({ users: res.users, pendingCount: res.pendingCount }, reqEpoch);
      setUsers(res.users);
      setPendingCount(res.pendingCount);
      onPendingCountChange(res.pendingCount);
    } catch (err) {
      if (getRamCacheEpoch() === reqEpoch) {
        onToast(err instanceof Error ? err.message : "Failed to load members", "err");
      }
    } finally {
      setUsersLoading(false);
    }
  };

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

  const loadDismissedScans = async () => {
    const reqEpoch = getRamCacheEpoch();
    try {
      const res = await api.adminListDismissedCustomScans();
      if (getRamCacheEpoch() !== reqEpoch) return;
      const dismissed = res.dismissed || [];
      setCachedAdminDismissedScans(dismissed, reqEpoch);
      setDismissedScans(dismissed);
    } catch {
      // non-fatal
    }
  };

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

  useEffect(() => {
    loadUsers();
    loadDrafts();
    loadDismissedScans();
    loadTrash();
  }, []);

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

  const handleApproveUser = async (u: PublicUser) => {
    try {
      await api.adminApproveUser(u.id);
      onToast(lang === "zh" ? `已批核會員「${u.displayName}」` : `Approved ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Approve failed", "err");
    }
  };

  const handleToggleUserRole = async (u: PublicUser) => {
    const nextRole = u.role === "admin" ? "member" : "admin";
    try {
      await api.adminSetUserRole(u.id, nextRole);
      onToast(
        lang === "zh"
          ? nextRole === "admin"
            ? `已將「${u.displayName}」設為管理員`
            : `已取消「${u.displayName}」嘅管理員權限`
          : nextRole === "admin"
            ? `Promoted ${u.displayName} to Admin`
            : `Revoked Admin role from ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Role update failed", "err");
    }
  };

  const handleToggleUserStatus = async (u: PublicUser) => {
    const next = u.status === "disabled" ? "approved" : "disabled";
    try {
      await api.adminSetUserStatus(u.id, next);
      onToast(
        lang === "zh"
          ? `已${next === "disabled" ? "停用" : "重新啟用"}「${u.displayName}」`
          : `${next === "disabled" ? "Disabled" : "Re-enabled"} ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Status update failed", "err");
    }
  };

  const handleDeleteUser = async (u: PublicUser) => {
    try {
      await api.adminDeleteUser(u.id);
      onToast(lang === "zh" ? `已刪除帳號「${u.displayName}」` : `Deleted ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Delete failed", "err");
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.adminResetPassword(resetTarget.id, resetPwd, resetMustChangePwd);
      onToast(
        lang === "zh" ? `已重設「${resetTarget.displayName}」密碼` : `Password reset for ${resetTarget.displayName}`,
        "ok"
      );
      setResetTarget(null);
      setResetPwd("");
      setResetMustChangePwd(false);
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Reset failed", "err");
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = createDisplayName.trim();
    if (!cleanName || createPassword.length < 6) {
      setCreateUserError(
        lang === "zh" ? "請填寫顯示名稱（2–20 字元）及至少 6 位密碼" : "Display name and min 6-char password required."
      );
      return;
    }
    setCreateUserBusy(true);
    setCreateUserError("");
    try {
      const res = await api.adminCreateUser({
        displayName: cleanName,
        password: createPassword,
        initialRole: createInitialRole,
        mustChangePassword: createMustChangePwd
      });
      const roleLabel =
        createInitialRole === "admin"
          ? lang === "zh"
            ? "管理員 (admin)"
            : "Admin"
          : createInitialRole === "pending"
            ? lang === "zh"
              ? "待審核會員 (pending)"
              : "Pending Member"
            : lang === "zh"
              ? "已批核會員 (approved)"
              : "Approved Member";
      setCreatedCredentials({
        displayName: res.user.displayName,
        password: createPassword,
        roleLabel
      });
      setCreateDisplayName("");
      setCreatePassword("");
      setCreateInitialRole("approved");
      setCreateMustChangePwd(false);
      onToast(
        lang === "zh" ? `已建立帳號「${res.user.displayName}」` : `Created account "${res.user.displayName}"`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      setCreateUserError(err instanceof Error ? err.message : "Create account failed");
    } finally {
      setCreateUserBusy(false);
    }
  };

  const abortAndClearMrFormVersions = (resetSide = true) => {
    mrVerAbortRef.current?.abort();
    mrVerAbortRef.current = null;
    mrVerSeqRef.current += 1;
    setMrFormHasProject(false);
    setMrFormVersions([]);
    setMrFormVersionId("");
    setMrFormVerLoading(false);
    setMrFormVerError("");
    if (resetSide) {
      setMrFormSide("both");
      setMrFormOptional(false);
    }
  };

  const resetMrAddForm = () => {
    abortAndClearMrFormVersions(true);
    setMrFormName("");
    setMrFormUrl("");
    setMrFormRpMode("auto");
  };

  const clearMrResults = () => {
    setMrHits([]);
    setMrTotalHits(0);
    setMrHasMore(false);
    setMrSearched(false);
    setMrActiveQuery("");
    setMrError("");
    setMrSelected({});
  };

  const detectModrinthSide = (hit: { clientSide?: string; serverSide?: string }): "both" | "client" | "server" => {
    if (hit.clientSide === "unsupported" && hit.serverSide !== "unsupported") return "server";
    if (hit.serverSide === "unsupported" && hit.clientSide !== "unsupported") return "client";
    return "both";
  };

  const seedHitSideAndOptional = (hits: ModrinthSearchHit[]) => {
    setMrSideMap((prev) => {
      const next = { ...prev };
      for (const h of hits) {
        if (h.projectType === "mod" && !next[h.projectId]) {
          next[h.projectId] = detectModrinthSide(h);
        }
      }
      return next;
    });
    setMrOptMap((prev) => {
      const next = { ...prev };
      for (const h of hits) {
        if (h.projectType === "mod" && next[h.projectId] === undefined) {
          next[h.projectId] = detectModrinthSide(h) === "client";
        }
      }
      return next;
    });
  };

  const handleMrQueryChange = (val: string) => {
    setMrQuery(val);
    if (!val.trim()) {
      clearMrResults();
    }
  };

  const handleMrSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mrQuery.trim();
    if (!q) {
      clearMrResults();
      return;
    }
    setMrLoading(true);
    setMrError("");
    setMrSelected({});
    try {
      const res = await api.searchModrinth({
        q,
        type: mrType,
        only1194: mrType === "resourcepack" ? mrOnly1194 : true,
        limit: 15,
        offset: 0
      });
      setMrHits(res.hits);
      seedHitSideAndOptional(res.hits);
      setMrTotalHits(res.total_hits);
      setMrHasMore(res.hasMore);
      setMrSearched(true);
      setMrActiveQuery(q);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Modrinth search failed";
      setMrError(msg);
      onToast(msg, "err");
    } finally {
      setMrLoading(false);
    }
  };

  const handleMrLoadMore = async () => {
    if (!mrActiveQuery || mrLoadingMore || !mrHasMore) return;
    setMrLoadingMore(true);
    setMrError("");
    try {
      const res = await api.searchModrinth({
        q: mrActiveQuery,
        type: mrType,
        only1194: mrType === "resourcepack" ? mrOnly1194 : true,
        limit: 15,
        offset: mrHits.length
      });
      setMrHits((prev) => {
        const seen = new Set(prev.map((x) => x.projectId));
        return [...prev, ...res.hits.filter((x) => !seen.has(x.projectId))];
      });
      seedHitSideAndOptional(res.hits);
      setMrTotalHits(res.total_hits);
      setMrHasMore(res.hasMore);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Load more failed";
      setMrError(msg);
      onToast(msg, "err");
    } finally {
      setMrLoadingMore(false);
    }
  };

  const selectMrHitForForm = async (hit: ModrinthSearchHit) => {
    // Strictly clear previous selection & abort in-flight request before loading new project
    abortAndClearMrFormVersions(true);
    setMrFormName(hit.title);
    setMrFormUrl(hit.latestVersionUrl || hit.pageUrl);
    if (hit.projectType === "mod") {
      const detected = detectModrinthSide(hit);
      setMrFormSide(detected);
      setMrFormOptional(detected === "client");
    } else {
      setMrFormRpMode(mrRpModeMap[hit.projectId] || "auto");
    }

    const controller = new AbortController();
    mrVerAbortRef.current = controller;
    const seq = ++mrVerSeqRef.current;

    setMrFormHasProject(true);
    setMrFormVerLoading(true);
    setMrFormVerError("");

    try {
      const res = await api.getModrinthVersions(
        hit.projectId,
        hit.projectType,
        hit.projectType === "mod" ? true : mrOnly1194,
        hit.slug,
        controller.signal
      );
      if (seq !== mrVerSeqRef.current || controller.signal.aborted) return;

      const list = Array.isArray(res.versions) ? res.versions : [];
      setMrFormVersions(list);
      const preferred = list.find((v) => !v.isMtr4Risk) || list[0];
      if (preferred) {
        setMrFormVersionId(preferred.id);
        setMrFormUrl(preferred.url || preferred.pageUrl);
      }
    } catch (err) {
      if (seq !== mrVerSeqRef.current || controller.signal.aborted) return;
      setMrFormVerError(err instanceof Error ? err.message : "Failed to load versions");
      setMrFormVersions([]);
      setMrFormVersionId("");
    } finally {
      if (seq === mrVerSeqRef.current) {
        setMrFormVerLoading(false);
      }
    }
  };

  const findDuplicateMatch = (name?: string, url?: string, projectId?: string): string | null => {
    const cleanName = (name || "").trim().toLowerCase();
    const cleanUrl = (url || "").trim().toLowerCase();
    const cleanPid = (projectId || "").trim().toLowerCase();
    const slugFromUrl = cleanUrl.match(/modrinth\.com\/(?:mod|resourcepack)\/([^/?#]+)/i)?.[1]?.toLowerCase() || "";
    const allPack = [...(pack?.mods || []), ...(pack?.resourcePacks || [])];
    for (const item of allPack) {
      if (cleanPid && item.modrinthProjectId && item.modrinthProjectId.toLowerCase() === cleanPid) {
        return lang === "zh" ? `整合包已存在：${item.name}` : `Already in pack: ${item.name}`;
      }
      if (slugFromUrl && item.path.toLowerCase().includes(slugFromUrl)) {
        return lang === "zh" ? `整合包已存在：${item.name}` : `Already in pack: ${item.name}`;
      }
      if (cleanName && cleanName.length >= 3 && item.name.trim().toLowerCase() === cleanName) {
        return lang === "zh" ? `整合包已存在同名項目：${item.name}` : `Duplicate in pack: ${item.name}`;
      }
    }
    for (const op of queue) {
      if (op.op === "remove") continue;
      const opUrl = ("url" in op && op.url ? op.url : "").trim().toLowerCase();
      const opName = ("name" in op && op.name ? op.name : "").trim().toLowerCase();
      if (cleanUrl && opUrl && opUrl === cleanUrl) {
        return lang === "zh" ? `已在待發佈隊列：${op.name || opUrl}` : `Already in queue: ${op.name || opUrl}`;
      }
      if (cleanName && cleanName.length >= 3 && opName === cleanName) {
        return lang === "zh" ? `已在待發佈隊列：${op.name}` : `Already in queue: ${op.name}`;
      }
    }
    return null;
  };

  const handleQueueMrForm = (e: React.FormEvent) => {
    e.preventDefault();
    const url = mrFormUrl.trim();
    if (!url) return;
    const name = mrFormName.trim() || undefined;
    const selectedVer = mrFormVersions.find((v) => v.id === mrFormVersionId);
    const optDescRaw = mrFormOptDesc.trim();

    if (mrType === "mod") {
      const isOpt = mrFormSide !== "server" && mrFormOptional;
      const optDescFormatted = isOpt
        ? formatUnsupOptionDescription({
            kind: "mod",
            baseDescription: optDescRaw || name || ""
          })
        : undefined;
      pushQueue([
        {
          op: "modrinth_add",
          url,
          name,
          side: mrFormSide,
          meta_folder: "mods",
          mtr4Risk: selectedVer?.isMtr4Risk,
          ...(isOpt
            ? {
                optional: true,
                optional_default: mrFormOptDefault,
                optional_description: optDescFormatted || undefined
              }
            : {})
        }
      ]);
    } else {
      const optDescFormatted = mrFormRpOptional
        ? formatUnsupOptionDescription({
            kind: "resourcepack",
            rpMode: mrFormRpMode,
            baseDescription: optDescRaw || name || ""
          })
        : undefined;
      pushQueue([
        {
          op: "modrinth_add",
          url,
          name,
          meta_folder: mrFormRpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          mtr4Risk: selectedVer?.isMtr4Risk,
          ...(mrFormRpOptional
            ? {
                optional: true,
                optional_default: mrFormOptDefault,
                optional_description: optDescFormatted || undefined
              }
            : {})
        }
      ]);
    }
    resetMrAddForm();
    setMrFormRpOptional(false);
    setMrFormOptDefault(true);
    setMrFormOptDesc("");
    setMrFormDraftOwnerOnly(false);
  };

  const handleSaveMrAsDraft = async () => {
    const url = mrFormUrl.trim();
    const name = mrFormName.trim();
    if (!name && !url) {
      onToast(lang === "zh" ? "請先填寫項目名稱或連結再暫存草稿" : "Enter a name or URL before saving as draft", "err");
      return;
    }
    setSavingDraft(true);
    try {
      await api.adminCreateDraft({
        kind: mrType,
        name: name || url,
        sourceType: "modrinth",
        url,
        side: mrType === "mod" ? mrFormSide : undefined,
        rpMode: mrType === "resourcepack" ? mrFormRpMode : undefined,
        optionDefault: mrFormOptDefault,
        optionDescription: mrFormOptDesc.trim() || undefined,
        ownerOnly: isOwner ? mrFormDraftOwnerOnly : false
      });
      onToast(
        lang === "zh"
          ? `已暫存為未決定草稿（不會進入待發佈隊列，亦不寫入倉庫）`
          : "Saved as undecided draft (isolated from publish queue & repository)",
        "ok"
      );
      resetMrAddForm();
      setMrFormRpOptional(false);
      setMrFormOptDefault(true);
      setMrFormOptDesc("");
      setMrFormDraftOwnerOnly(false);
      void loadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save draft", "err");
    } finally {
      setSavingDraft(false);
    }
  };

  const buildMrOp = (hit: ModrinthSearchHit): BatchOperation | null => {
    const url = hit.latestVersionUrl || hit.pageUrl;
    if (!url) return null;
    if (hit.projectType === "mod") {
      const side = mrSideMap[hit.projectId] || detectModrinthSide(hit);
      const optVal =
        mrOptMap[hit.projectId] !== undefined
          ? mrOptMap[hit.projectId]
          : side === "client";
      const isOpt = side !== "server" && optVal;
      return {
        op: "modrinth_add",
        url,
        name: hit.title,
        side,
        meta_folder: "mods",
        mtr4Risk: hit.mtr4Risk,
        ...(isOpt
          ? {
              optional: true,
              optional_default: true,
              optional_description: formatUnsupOptionDescription({
                kind: "mod",
                baseDescription: hit.description || hit.title
              })
            }
          : {})
      };
    }
    const mode = mrRpModeMap[hit.projectId] || "auto";
    return {
      op: "modrinth_add",
      url,
      name: hit.title,
      meta_folder: mode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
      mtr4Risk: hit.mtr4Risk
    };
  };

  const queueSelectedMr = () => {
    const picked = mrHits.filter((h) => mrSelected[h.projectId]);
    if (picked.length === 0) return;
    const ops = picked.map(buildMrOp).filter((x): x is BatchOperation => x !== null);
    if (ops.length > 0) {
      pushQueue(ops);
      setMrSelected({});
    }
  };

  const handleAddExternal = (e: React.FormEvent) => {
    e.preventDefault();
    const url = extUrl.trim();
    if (!url) return;
    const name = extName.trim() || undefined;
    const isRp = extKind === "rp_auto" || extKind === "rp_optional";
    const formattedOptDesc = extOptional
      ? formatUnsupOptionDescription({
          kind: isRp ? "resourcepack" : "mod",
          rpMode: extKind === "rp_optional" ? "optional" : "auto",
          baseDescription: extOptDesc.trim() || name || ""
        })
      : undefined;
    const optPayload = extOptional
      ? {
          optional: true as const,
          optional_default: extOptDefault,
          optional_description: formattedOptDesc || undefined
        }
      : {};
    let op: BatchOperation;
    if (extKind === "rp_auto") op = { op: "url_add_rp_auto", url, name, ...optPayload };
    else if (extKind === "rp_optional") op = { op: "url_add_rp_optional", url, name, ...optPayload };
    else if (extKind === "curseforge") op = { op: "curseforge_add", url, name, side: "both" };
    else if (extKind === "mod_client") {
      op = {
        op: "url_add_mod",
        url,
        name,
        side: "client",
        ...optPayload
      };
    } else if (extKind === "mod_server") {
      op = { op: "url_add_mod", url, name, side: "server" };
    } else {
      op = { op: "url_add_mod", url, name, side: "both", ...optPayload };
    }
    pushQueue([op]);
    setExtUrl("");
    setExtName("");
    setExtOptional(extKind === "mod_client");
    setExtOptDesc("");
  };

  const handleSaveExternalAsDraft = async () => {
    const url = extUrl.trim();
    const name = extName.trim();
    if (!name && !url) {
      onToast(lang === "zh" ? "請先填寫項目名稱或連結再暫存草稿" : "Enter a name or URL before saving as draft", "err");
      return;
    }
    const isMod = extKind === "mod_both" || extKind === "mod_client" || extKind === "mod_server" || extKind === "curseforge";
    setSavingDraft(true);
    try {
      await api.adminCreateDraft({
        kind: isMod ? "mod" : "resourcepack",
        name: name || url,
        sourceType: extKind === "curseforge" ? "curseforge" : "url",
        url,
        side: isMod ? (extKind === "mod_client" ? "client" : extKind === "mod_server" ? "server" : "both") : undefined,
        rpMode: !isMod ? (extKind === "rp_optional" ? "optional" : "auto") : undefined,
        optionDefault: extOptDefault,
        optionDescription: extOptDesc.trim() || undefined,
        ownerOnly: isOwner ? extDraftOwnerOnly : false
      });
      onToast(
        lang === "zh"
          ? "已暫存為未決定草稿（僅存於 PORTAL_KV，不會寫入倉庫或待發佈隊列）"
          : "Saved as undecided draft (PORTAL_KV only, isolated from publish queue)",
        "ok"
      );
      setExtUrl("");
      setExtName("");
      setExtOptDesc("");
      setExtDraftOwnerOnly(false);
      void loadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save draft", "err");
    } finally {
      setSavingDraft(false);
    }
  };

  const openUnifiedEditor = (item: {
    path: string;
    name: string;
    filename?: string;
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
  }) => {
    const packMatch =
      item.kind === "mod"
        ? pack?.mods.find((m) => m.path === item.path)
        : pack?.resourcePacks.find((r) => r.path === item.path);
    const resolvedSide = item.side ?? (packMatch && "side" in packMatch ? packMatch.side : undefined);
    const resolvedRpMode =
      item.rpMode ?? (packMatch && "mode" in packMatch ? packMatch.mode : undefined);
    const resolvedOpt = item.optional ?? Boolean(packMatch?.optional);
    const resolvedOptDefault = item.optionalDefault ?? (packMatch?.optionalDefault !== false);
    const resolvedOptDesc = item.optionalDescription ?? packMatch?.optionalDescription ?? "";
    const resolvedDescZh = item.descriptionZh ?? packMatch?.descriptionZh ?? "";
    const resolvedDescEn = item.descriptionEn ?? packMatch?.descriptionEn ?? "";
    const resolvedFilename = item.filename || packMatch?.filename || item.name;

    setEditItemTarget({
      path: item.path,
      name: item.name,
      filename: resolvedFilename,
      kind: item.kind,
      side: resolvedSide,
      rpMode: resolvedRpMode,
      modrinthProjectId: item.modrinthProjectId ?? packMatch?.modrinthProjectId,
      modrinthVersionId: item.modrinthVersionId ?? packMatch?.modrinthVersionId,
      initialOptional: resolvedOpt,
      initialOptDefault: resolvedOptDefault,
      initialOptDesc: resolvedOptDesc,
      initialRpMode: resolvedRpMode
    });
    setDescZh(resolvedDescZh);
    setDescEn(resolvedDescEn);
    setOptEnabled(resolvedOpt);
    setOptDefault(resolvedOptDefault);
    setOptDesc(stripUnsupPrefix(resolvedOptDesc));
    setEditRpMode(resolvedRpMode || "auto");
    setAiNotice("");
  };

  const handleAiGenerateDescription = async (regenerate = false) => {
    if (!editItemTarget) return;
    setAiGenerating(true);
    setAiNotice("");
    try {
      const res = await api.adminGenerateDescription({
        path: editItemTarget.path,
        name: editItemTarget.name,
        filename: editItemTarget.filename,
        kind: editItemTarget.kind,
        modrinthProjectId: editItemTarget.modrinthProjectId,
        modrinthVersionId: editItemTarget.modrinthVersionId,
        existingZh: regenerate ? undefined : descZh.trim() || undefined,
        existingEn: regenerate ? undefined : descEn.trim() || undefined,
        regenerate,
        save: false
      });
      if (res.zh) setDescZh(res.zh);
      if (res.en) setDescEn(res.en);
      const depInfo =
        res.requiredDependencies && res.requiredDependencies.length > 0
          ? lang === "zh"
            ? `（已參考必要前置：${res.requiredDependencies.join("、")}）`
            : ` (Required deps: ${res.requiredDependencies.join(", ")})`
          : "";
      if (!res.usedAi && res.fallbackReason) {
        setAiNotice(`${res.fallbackReason}${depInfo}`);
      } else {
        setAiNotice(
          lang === "zh"
            ? `已${regenerate ? "重新" : "自動"}生成雙語簡介${depInfo}，請檢查後點擊儲存。`
            : `${regenerate ? "Regenerated" : "Generated"} bilingual summary${depInfo} — review and click Save.`
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI generation failed", "err");
    } finally {
      setAiGenerating(false);
    }
  };

  const handleBackfillMissingDescriptions = async () => {
    if (isOffline || isPreviewing || backfillingDesc) return;
    setBackfillingDesc(true);
    try {
      const res = await api.adminBackfillMissingDescriptions({ limit: 10 });
      onToast(
        lang === "zh"
          ? res.processed > 0
            ? `已補齊 ${res.processed} 項缺少簡介（尚餘 ${res.remaining} 項）`
            : "所有項目皆已有雙語簡介！"
          : res.processed > 0
            ? `Backfilled ${res.processed} missing description(s) (${res.remaining} remaining)`
            : "All items already have descriptions!",
        "ok"
      );
      if (res.processed > 0) {
        onRefreshAll();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Backfill failed", "err");
    } finally {
      setBackfillingDesc(false);
    }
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

  const handleSaveUnifiedEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItemTarget) return;
    if (editItemTarget.kind === "mod" && optEnabled && editItemTarget.side === "server") {
      onToast(t.optionalBothBlocked, "err");
      return;
    }

    setDescSaving(true);
    try {
      // 1) Save bilingual descriptions directly to KV
      await api.adminSaveDescription({
        path: editItemTarget.path,
        zh: descZh.trim(),
        en: descEn.trim()
      });

      // 2) Queue packwiz optional / resource pack mode changes if modified
      const queuedOps: BatchOperation[] = [];
      const baseOptDesc = optDesc.trim() || (descZh.trim() && descEn.trim() ? `${descZh.trim()} / ${descEn.trim()}` : descZh.trim() || descEn.trim() || editItemTarget.name);
      const formattedOptDesc = optEnabled
        ? formatUnsupOptionDescription({
            kind: editItemTarget.kind,
            rpMode: editItemTarget.kind === "resourcepack" ? editRpMode : undefined,
            baseDescription: baseOptDesc
          })
        : "";

      const optChanged =
        editItemTarget.side !== "server" &&
        (optEnabled !== editItemTarget.initialOptional ||
          (optEnabled &&
            (optDefault !== editItemTarget.initialOptDefault ||
              formattedOptDesc !== editItemTarget.initialOptDesc)));

      if (optChanged) {
        queuedOps.push({
          op: "set_optional",
          path: editItemTarget.path,
          name: editItemTarget.name,
          kind: editItemTarget.kind,
          side: editItemTarget.side,
          optional: optEnabled,
          default: optDefault,
          description: formattedOptDesc || undefined
        });
      }

      if (
        editItemTarget.kind === "resourcepack" &&
        editItemTarget.initialRpMode &&
        editRpMode !== editItemTarget.initialRpMode
      ) {
        queuedOps.push({
          op: "move_rp",
          from: editItemTarget.path,
          to_mode: editRpMode,
          name: editItemTarget.name
        });
      }

      if (queuedOps.length > 0) {
        pushQueue(queuedOps);
      }

      onToast(
        lang === "zh"
          ? queuedOps.length > 0
            ? `已儲存「${editItemTarget.name}」簡介，並將整合包變更加入待發佈隊列`
            : `已儲存「${editItemTarget.name}」設定與簡介`
          : queuedOps.length > 0
            ? `Saved description for ${editItemTarget.name} and queued pack changes`
            : `Saved settings for ${editItemTarget.name}`,
        "ok"
      );
      setEditItemTarget(null);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save item settings failed", "err");
    } finally {
      setDescSaving(false);
    }
  };

  const uploadLocalFileToDraft = async (file: File, inspectedName?: string) => {
    const lower = file.name.toLowerCase();
    const isJar = lower.endsWith(".jar");
    setUploadingZip(true);
    try {
      const uploaded = await api.adminUploadDraftFile(file);
      const displayName = inspectedName?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
      await api.adminCreateDraft({
        kind: isJar ? "mod" : "resourcepack",
        name: displayName,
        sourceType: "upload",
        url: uploaded.downloadUrl,
        side: isJar ? jarSide : undefined,
        rpMode: !isJar ? zipMode : undefined,
        optionDefault: uploadOptDefault,
        optionDescription: uploadOptDesc.trim() || undefined,
        attachmentAssetId: uploaded.assetId,
        attachmentAssetName: uploaded.assetName,
        attachmentReleaseTag: uploaded.releaseTag,
        ownerOnly: isOwner ? uploadDraftOwnerOnly : false
      });
      setPendingUploadCheck(null);
      onToast(
        lang === "zh"
          ? `檔案已暫存至 suggestion-uploads 並加入未決定草稿區（不會進入待發佈隊列）`
          : "File staged to suggestion-uploads and saved as an undecided draft",
        "ok"
      );
      void loadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Draft upload failed", "err");
    } finally {
      setUploadingZip(false);
    }
  };

  // ─── v1.6.0: Multi-file Batch Upload Queue & 4-Layer Collision Detection ───
  const batchCollision = useMemo(
    () =>
      analyzeQueueCollisions(
        batchUploadRows,
        pack?.mods || [],
        pack?.resourcePacks || [],
        queue
      ),
    [batchUploadRows, pack?.mods, pack?.resourcePacks, queue]
  );
  const resolvedBatchRows = batchCollision.rows;
  const batchHasInternalDuplicates = batchCollision.hasInternalDuplicates;

  const handleBatchSelectFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBatchUploadError("");
    setBatchUploadParsing(true);
    const files = Array.from(fileList);
    const parsedRows: BatchUploadRow[] = [];
    const errors: string[] = [];

    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        const isJar = lower.endsWith(".jar");
        const isZip = lower.endsWith(".zip");
        if (!isJar && !isZip) {
          errors.push(
            lang === "zh"
              ? `${file.name}：僅支援 .jar 或 .zip 檔案`
              : `${file.name}: Only .jar or .zip files are supported`
          );
          continue;
        }
        const inspected = isJar
          ? await inspectModJar(file, file.name)
          : await inspectResourcePackZip(file, file.name);
        if (!inspected.ok) {
          errors.push(`${file.name}：${lang === "zh" ? inspected.errorZh : inspected.errorEn}`);
          continue;
        }
        let sha512 = "";
        if (!inspected.exceedsDirectLimit) {
          try {
            sha512 = await computeFileSha512(file);
          } catch {
            sha512 = "";
          }
        }
        const autoCat = inspected.suggestedCategoryId || batchDefaults.categoryId || "";
        const validAutoCat = packCategories.some((c) => c.id === autoCat) ? autoCat : "";
        const defaultJarSide: "both" | "client" | "server" =
          inspected.kind === "mod" && inspected.environment === "client"
            ? "client"
            : inspected.kind === "mod" && inspected.environment === "server"
              ? "server"
              : batchDefaults.jarSide;

        parsedRows.push({
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          kind: inspected.kind,
          inspect: inspected,
          sha512,
          jarSide: defaultJarSide,
          jarInstallMode: batchDefaults.jarInstallMode,
          rpMode: batchDefaults.rpMode,
          isOptional: batchDefaults.isOptional,
          optDefault: batchDefaults.optDefault,
          optDesc: batchDefaults.optDesc,
          asDraft: batchDefaults.asDraft,
          draftOwnerOnly: isOwner ? batchDefaults.draftOwnerOnly : false,
          categoryId: validAutoCat,
          touchedFields: {},
          conflictAction: "overwrite",
          status: "ready"
        });
      }

      // Layer 1: Batch SHA-512 reverse lookup via official Modrinth POST /v2/version_files
      const hashes = parsedRows
        .map((r) => r.sha512)
        .filter((h) => /^[a-f0-9]{128}$/.test(h));
      if (hashes.length > 0 && !isOffline && !isPreviewing) {
        try {
          const mrRes = await api.adminModrinthLookupBatch(hashes);
          const matches = mrRes.matches || {};
          for (const row of parsedRows) {
            const hit = row.sha512 ? matches[row.sha512.toLowerCase()] : undefined;
            if (hit) {
              row.modrinthMatch = hit;
              // Enrich suggested category with Modrinth categories if still empty
              if (!row.categoryId && row.kind === "mod" && row.inspect.kind === "mod") {
                const enriched = suggestModCategoryId({
                  modId: row.inspect.modId,
                  name: row.inspect.name,
                  environment: row.inspect.environment,
                  dependsKeys: row.inspect.dependsKeys,
                  modMenuBadges: row.inspect.modMenuBadges,
                  modrinthCategories: hit.categories
                });
                if (enriched && packCategories.some((c) => c.id === enriched)) {
                  row.categoryId = enriched;
                }
              }
            }
          }
        } catch {
          // Non-fatal; allow admin to proceed with manual review
        }
      }

      if (errors.length > 0) {
        setBatchUploadError(errors.join("；"));
      }
      if (parsedRows.length > 0) {
        setBatchUploadRows((prev) => [...prev, ...parsedRows]);
        onToast(
          lang === "zh"
            ? `已解析 ${parsedRows.length} 個檔案並加入待上傳隊列（尚未開始上傳）`
            : `Parsed ${parsedRows.length} file(s) into the upload queue (not uploaded yet)`,
          "ok"
        );
      }
    } finally {
      setBatchUploadParsing(false);
      if (batchFileInputRef.current) batchFileInputRef.current.value = "";
    }
  };

  const patchBatchRow = (
    rowId: string,
    patch: Partial<BatchUploadRow>,
    touchedField?: BatchUploadTouchedField
  ) => {
    setBatchUploadRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        return {
          ...row,
          ...patch,
          touchedFields: touchedField
            ? { ...row.touchedFields, [touchedField]: true }
            : row.touchedFields
        };
      })
    );
  };

  const removeBatchRow = (rowId: string) => {
    setBatchUploadRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleApplyBatchDefaults = () => {
    setBatchUploadRows((prev) =>
      applyBatchDefaultsToQueue(prev, batchDefaults, batchForceOverwrite)
    );
    onToast(
      lang === "zh"
        ? batchForceOverwrite
          ? "已強制套用批次預設（類型隔離）至全部待上傳項目"
          : "已套用批次預設（類型隔離，保留已手動微調行）"
        : batchForceOverwrite
          ? "Force-applied type-isolated defaults to all queued files"
          : "Applied type-isolated defaults (manual overrides preserved)",
      "ok"
    );
  };

  const handleUseOfficialModrinthSource = (row: BatchUploadRow) => {
    const hit = row.modrinthMatch;
    if (!hit) return;
    const catPayload = row.categoryId ? { categoryId: row.categoryId } : {};
    if (row.kind === "mod") {
      const side = row.jarSide;
      const opt =
        side !== "server" && row.isOptional
          ? {
              optional: true,
              optional_default: row.optDefault,
              optional_description: formatUnsupOptionDescription({
                kind: "mod",
                baseDescription: row.optDesc.trim() || hit.projectTitle
              })
            }
          : {};
      pushQueue([
        {
          op: "modrinth_add",
          url: hit.pageUrl,
          side,
          meta_folder: "mods",
          name: hit.projectTitle,
          ...opt,
          ...catPayload
        }
      ]);
    } else {
      const rpOpt =
        row.isOptional
          ? {
              optional: true as const,
              optional_default: row.optDefault,
              optional_description: formatUnsupOptionDescription({
                kind: "resourcepack",
                rpMode: row.rpMode,
                baseDescription: row.optDesc.trim() || hit.projectTitle
              })
            }
          : {};
      pushQueue([
        {
          op: "modrinth_add",
          url: hit.pageUrl,
          meta_folder: row.rpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          name: hit.projectTitle,
          ...rpOpt,
          ...catPayload
        }
      ]);
    }
    removeBatchRow(row.id);
  };

  const handleStartBatchUpload = async () => {
    if (isOffline || isPreviewing || batchUploadRunning) return;
    if (batchHasInternalDuplicates) {
      onToast(
        lang === "zh"
          ? "隊列內存在重複 Mod ID，請先移除或改為跳過後再開始上傳"
          : "Duplicate Mod IDs detected inside upload queue — resolve before uploading.",
        "err"
      );
      return;
    }

    const targets = resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error");
    if (targets.length === 0) return;

    setBatchUploadRunning(true);
    let successCount = 0;
    const succeededIds = new Set<string>();
    try {
      for (const row of targets) {
        if (row.conflictAction === "skip") {
          patchBatchRow(row.id, {
            status: "skipped",
            statusMsg: lang === "zh" ? "已略過" : "Skipped"
          });
          continue;
        }
        if (row.inspect.exceedsDirectLimit) {
          patchBatchRow(row.id, {
            status: "error",
            statusMsg:
              lang === "zh"
                ? "超過 95 MB 直傳上限，請改用「外部連結／大檔拉取」分頁"
                : "Exceeds 95 MB limit — use External URL / Large File Import"
          });
          continue;
        }

        patchBatchRow(row.id, {
          status: "uploading",
          statusMsg: lang === "zh" ? "串流上傳中…" : "Uploading…"
        });

        try {
          if (row.asDraft) {
            const uploaded = await api.adminUploadDraftFile(row.file);
            await api.adminCreateDraft({
              kind: row.kind,
              name: row.inspect.name,
              sourceType: "upload",
              url: uploaded.downloadUrl,
              side: row.kind === "mod" ? row.jarSide : undefined,
              rpMode: row.kind === "resourcepack" ? row.rpMode : undefined,
              optionDefault: row.optDefault,
              optionDescription: row.optDesc.trim() || undefined,
              attachmentAssetId: uploaded.assetId,
              attachmentAssetName: uploaded.assetName,
              attachmentReleaseTag: uploaded.releaseTag,
              ownerOnly: isOwner ? row.draftOwnerOnly : false
            });
            succeededIds.add(row.id);
          } else {
            const uploaded = await api.adminUploadRelease(row.file);
            const displayName = row.inspect.name?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
            const optDescClean = row.optDesc.trim();
            const catPayload = row.categoryId ? { categoryId: row.categoryId } : {};
            const op: BatchOperation =
              row.kind === "mod"
                ? {
                    op: "url_add_mod",
                    url: uploaded.downloadUrl,
                    side: row.jarSide,
                    name: displayName,
                    ...catPayload,
                    ...(row.jarSide !== "server" && row.isOptional
                      ? {
                          optional: true,
                          optional_default: row.optDefault,
                          optional_description: formatUnsupOptionDescription({
                            kind: "mod",
                            baseDescription: optDescClean || displayName
                          })
                        }
                      : {})
                  }
                : row.rpMode === "auto"
                  ? {
                      op: "url_add_rp_auto",
                      url: uploaded.downloadUrl,
                      name: displayName,
                      ...catPayload,
                      ...(row.isOptional
                        ? {
                            optional: true as const,
                            optional_default: row.optDefault,
                            optional_description: formatUnsupOptionDescription({
                              kind: "resourcepack",
                              rpMode: "auto",
                              baseDescription: optDescClean || displayName
                            })
                          }
                        : {})
                    }
                  : {
                      op: "url_add_rp_optional",
                      url: uploaded.downloadUrl,
                      name: displayName,
                      ...catPayload,
                      ...(row.isOptional
                        ? {
                            optional: true as const,
                            optional_default: row.optDefault,
                            optional_description: formatUnsupOptionDescription({
                              kind: "resourcepack",
                              rpMode: "optional",
                              baseDescription: optDescClean || displayName
                            })
                          }
                        : {})
                    };
            pushQueue([op]);
            succeededIds.add(row.id);
          }
          successCount += 1;
        } catch (err) {
          patchBatchRow(row.id, {
            status: "error",
            statusMsg: err instanceof Error ? err.message : "Upload failed"
          });
        }
      }

      if (succeededIds.size > 0) {
        setBatchUploadRows((prev) => prev.filter((r) => !succeededIds.has(r.id)));
      }
      if (successCount > 0) {
        void loadDrafts();
        onToast(
          lang === "zh"
            ? `批量上傳完成：${successCount} 個項目已成功處理並自動移出清單`
            : `Batch upload complete: ${successCount} item(s) processed and cleared`,
          "ok"
        );
      }
    } finally {
      setBatchUploadRunning(false);
    }
  };

  const uploadLocalFileToReleaseAndQueue = async (file: File, inspectedName?: string) => {
    if (uploadAsDraft) {
      await uploadLocalFileToDraft(file, inspectedName);
      return;
    }
    const lower = file.name.toLowerCase();
    const isJar = lower.endsWith(".jar");
    setUploadingZip(true);
    try {
      const uploaded = await api.adminUploadRelease(file);
      const displayName =
        inspectedName?.trim() || uploaded.assetName.replace(/\.(jar|zip)$/i, "");
      const optDescClean = uploadOptDesc.trim() || undefined;
      let op: BatchOperation;
      if (isJar) {
        const isOpt = jarSide !== "server" && jarOptional;
        op = {
          op: "url_add_mod",
          url: uploaded.downloadUrl,
          name: displayName,
          side: jarSide,
          ...(isOpt
            ? { optional: true, optional_default: uploadOptDefault, optional_description: optDescClean }
            : {})
        };
      } else {
        const rpOpt = zipOptional
          ? { optional: true as const, optional_default: uploadOptDefault, optional_description: optDescClean }
          : {};
        op =
          zipMode === "auto"
            ? { op: "url_add_rp_auto", url: uploaded.downloadUrl, name: displayName, ...rpOpt }
            : { op: "url_add_rp_optional", url: uploaded.downloadUrl, name: displayName, ...rpOpt };
      }
      pushQueue([op]);
      setPendingUploadCheck(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Upload failed", "err");
    } finally {
      setUploadingZip(false);
    }
  };

  const handleLocalFileDropOrPick = async (file: File | null | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".zip") && !lower.endsWith(".jar")) {
      const msg = lang === "zh" ? "請選擇 .zip 資源包或 .jar 模組檔案" : "Please select a .zip or .jar file";
      setUploadInspectError(msg);
      onToast(msg, "err");
      return;
    }
    const kind: "mod" | "resourcepack" = lower.endsWith(".jar") ? "mod" : "resourcepack";
    setPendingUploadCheck(null);
    setUploadInspect(null);
    setUploadInspectError("");

    // Step 1: Instant File.slice() inspection (zero full-file RAM read)
    const inspected =
      kind === "mod" ? await inspectModJar(file) : await inspectResourcePackZip(file);
    if (!inspected.ok) {
      const msg = lang === "zh" ? inspected.errorZh : inspected.errorEn;
      setUploadInspectError(msg);
      onToast(msg, "err");
      return;
    }

    setUploadInspect(inspected);
    setExtName(inspected.name);
    if (inspected.kind === "mod") {
      if (inspected.environment === "client") {
        setJarSide("client");
        setJarOptional(true);
        setExtKind("mod_client");
        setExtOptional(true);
      } else if (inspected.environment === "server") {
        setJarSide("server");
        setJarOptional(false);
        setExtKind("mod_server");
        setExtOptional(false);
      } else {
        setExtKind("mod_both");
      }
    } else {
      setExtKind(zipMode === "auto" ? "rp_auto" : "rp_optional");
    }

    // Step 2: >95 MB files keep File.slice() auto-prefill & guide admin to cloud link + GitHub Actions background import
    if (inspected.exceedsDirectLimit) {
      return;
    }

    // If admin selected "Save as Undecided Draft", stream directly to suggestion-uploads & KV Drafts
    if (uploadAsDraft) {
      await uploadLocalFileToDraft(file, inspected.name);
      return;
    }

    // Step 3: <=95 MB files compute SHA-512 & check Modrinth
    setCheckingUploadHash(true);
    try {
      const sha512 = await computeFileSha512(file);
      const fileDate = Number.isFinite(file.lastModified) && file.lastModified > 0
        ? new Date(file.lastModified).toISOString()
        : undefined;
      const res = await api.adminModrinthLookup({
        sha512,
        filename: file.name,
        name: inspected.name,
        kind,
        currentVersion: inspected.kind === "mod" ? inspected.version || undefined : undefined,
        fileDate
      });
      const lookup = res.lookup;

      if (lookup.status === "not_found") {
        setCheckingUploadHash(false);
        await uploadLocalFileToReleaseAndQueue(file, inspected.name);
        return;
      }

      if (kind === "mod" && lookup.project) {
        const detected = detectModrinthSide(lookup.project);
        if (detected === "client") {
          setJarSide("client");
          setJarOptional(true);
        } else if (detected === "server") {
          setJarSide("server");
          setJarOptional(false);
        }
      }
      setPendingUploadCheck({ file, sha512, kind, lookup });
    } catch (err) {
      onToast(
        lang === "zh"
          ? `指紋反查失敗（${err instanceof Error ? err.message : "error"}），將改為直接上傳`
          : `Fingerprint check failed (${err instanceof Error ? err.message : "error"}), proceeding with upload`,
        "err"
      );
      setCheckingUploadHash(false);
      await uploadLocalFileToReleaseAndQueue(file, inspected.name);
      return;
    } finally {
      setCheckingUploadHash(false);
    }
  };

  const handleBackgroundImportExternal = async () => {
    const cleanUrl = extUrl.trim();
    if (!cleanUrl) {
      onToast(lang === "zh" ? "請先貼上外部雲端下載連結" : "Please paste an external download URL first", "err");
      return;
    }
    const isMod = extKind === "mod_both" || extKind === "mod_client" || extKind === "mod_server" || extKind === "curseforge";
    const assetType: "mod" | "resourcepack" = isMod ? "mod" : "resourcepack";
    const side: "both" | "client" | "server" =
      extKind === "mod_client" ? "client" : extKind === "mod_server" ? "server" : "both";
    const rpMode: "auto" | "optional" = extKind === "rp_optional" ? "optional" : "auto";
    const rawStem = extName.trim();
    const targetFilename = rawStem
      ? rawStem.endsWith(".jar") || rawStem.endsWith(".zip")
        ? rawStem
        : `${rawStem}.${isMod ? "jar" : "zip"}`
      : undefined;

    setImportingExternal(true);
    try {
      const res = await api.adminImportExternalAsset({
        assetUrl: cleanUrl,
        assetType,
        targetFilename,
        rpMode,
        side,
        optional: assetType === "resourcepack" ? extOptional : side !== "server" ? extOptional : false,
        optionDefault: extOptDefault,
        optionDescription: extOptDesc.trim() || undefined
      });
      setImportWorkflowUrl(res.workflowUrl);
      setExtUrl("");
      setExtName("");
      onToast(
        lang === "zh"
          ? "已觸發 GitHub Actions 背景拉取與驗檔，完成後將自動匯入並推送！"
          : "GitHub Actions background import triggered! It will validate and commit automatically.",
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Background import failed", "err");
    } finally {
      setImportingExternal(false);
    }
  };

  const handleUseModrinthFromUploadCheck = () => {
    if (!pendingUploadCheck) return;
    const { kind, lookup } = pendingUploadCheck;
    const ver = lookup.recommendedVersion || lookup.latestCompatibleVersion || lookup.matchedVersion;
    const proj = lookup.project;
    if (!ver || !proj) return;

    if (kind === "mod" || proj.projectType === "mod") {
      const detected = detectModrinthSide(proj);
      const side: "both" | "client" | "server" = detected !== "both" ? detected : jarSide;
      const isOpt = side === "server" ? false : detected === "client" ? true : jarOptional;
      pushQueue([
        {
          op: "modrinth_add",
          url: ver.url,
          name: proj.title,
          side,
          meta_folder: "mods",
          mtr4Risk: ver.isMtr4Risk,
          ...(isOpt ? { optional: true, optional_default: true } : {})
        }
      ]);
    } else {
      pushQueue([
        {
          op: "modrinth_add",
          url: ver.url,
          name: proj.title,
          meta_folder: zipMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          mtr4Risk: ver.isMtr4Risk
        }
      ]);
    }
    setPendingUploadCheck(null);
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const res = await api.adminCheckUpdates();
      setUpdateItems(res.updates);
      onToast(
        lang === "zh"
          ? `已檢查 ${res.updates.length} 個 Modrinth 模組`
          : `Checked ${res.updates.length} Modrinth mods`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update check failed", "err");
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleScanCustomFiles = async (silent = false) => {
    setScanningCustom(true);
    try {
      const res = await api.adminScanCustomFiles();
      setCustomScannedOnce(true);
      setCustomTotalCount(res.totalCustomFiles);
      setCustomFindings(res.findings || []);
      setDismissedScans(res.dismissed || []);
      if (!silent) {
        onToast(
          lang === "zh"
            ? `已掃描 ${res.totalCustomFiles} 個自訂檔案，找到 ${res.findings.length} 條提示`
            : `Scanned ${res.totalCustomFiles} custom file(s): ${res.findings.length} finding(s)`,
          "ok"
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Custom file scan failed", "err");
    } finally {
      setScanningCustom(false);
    }
  };

  const handleDismissCustomFinding = async (finding: CustomFileScanFinding) => {
    setDismissBusyPath(finding.path);
    try {
      const res = await api.adminDismissCustomScan({
        path: finding.path,
        name: finding.name,
        kind: finding.kind,
        reason: lang === "zh" ? finding.lookup.messageZh : finding.lookup.messageEn
      });
      setCustomFindings((prev) => prev.filter((f) => f.path !== finding.path));
      setDismissedScans(res.dismissed || []);
      onToast(
        lang === "zh" ? `已略過「${finding.name}」的提示（跨裝置同步）` : `Dismissed alert for "${finding.name}"`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Dismiss failed", "err");
    } finally {
      setDismissBusyPath(null);
    }
  };

  const handleRestoreDismissedScan = async (rec: DismissedCustomScanRecord) => {
    setDismissBusyPath(rec.path);
    try {
      const res = await api.adminRestoreCustomScan(rec.path);
      setDismissedScans(res.dismissed || []);
      onToast(
        lang === "zh" ? `已恢復「${rec.name}」的提示` : `Restored alert for "${rec.name}"`,
        "ok"
      );
      if (customScannedOnce) {
        await handleScanCustomFiles(true);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Restore failed", "err");
    } finally {
      setDismissBusyPath(null);
    }
  };

  const handleSwitchCustomFindingToModrinth = (finding: CustomFileScanFinding) => {
    const ver = finding.lookup.recommendedVersion || finding.lookup.latestCompatibleVersion;
    const proj = finding.lookup.project;
    if (!ver || !proj) return;

    const ops: BatchOperation[] = [
      {
        op: "remove",
        path: finding.path,
        name: finding.name,
        side: finding.side,
        kind: finding.kind
      }
    ];

    if (finding.kind === "mod") {
      const detected = detectModrinthSide(proj);
      const side: "both" | "client" | "server" =
        finding.side === "server" || detected === "server"
          ? "server"
          : finding.side === "client" || detected === "client"
            ? "client"
            : "both";
      const isOpt =
        side === "client"
          ? finding.optional !== undefined
            ? finding.optional
            : true
          : side === "both"
            ? Boolean(finding.optional)
            : false;
      ops.push({
        op: "modrinth_add",
        url: ver.url,
        name: proj.title || finding.name,
        side,
        meta_folder: "mods",
        mtr4Risk: ver.isMtr4Risk,
        ...(isOpt ? { optional: true, optional_default: true } : {})
      });
    } else {
      ops.push({
        op: "modrinth_add",
        url: ver.url,
        name: proj.title || finding.name,
        meta_folder: finding.rpMode === "optional" ? "resourcepacks" : "config/paxi/resourcepacks",
        mtr4Risk: ver.isMtr4Risk
      });
    }

    pushQueue(ops);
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

  const loadAuditLogs = async (offset = 0, append = false) => {
    setAuditLoading(true);
    try {
      const res = await api.adminListAuditLogs(offset, 20);
      setAuditLogs((prev) => {
        if (!append) return res.items;
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
      });
      setAuditTotal(res.total);
      setAuditHasMore(res.hasMore);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load audit logs", "err");
    } finally {
      setAuditLoading(false);
    }
  };

  const openApproveModal = (s: SuggestionItem) => {
    setApproveTarget(s);
    const initialSide: "both" | "client" | "server" =
      s.suggestedSide === "client" ? "client" : s.suggestedSide === "server" ? "server" : "both";
    setApproveSide(initialSide);
    setApproveOptional(
      initialSide === "client"
        ? s.suggestedOptional !== undefined
          ? Boolean(s.suggestedOptional)
          : true
        : initialSide === "both"
          ? Boolean(s.suggestedOptional)
          : false
    );
    setApproveRpMode(s.suggestedRpMode === "optional" ? "optional" : "auto");
    setApproveRpOptional(s.suggestedRpMode === "optional");
    setApproveOptDefault(true);
    setApproveOptDesc("");
    setApproveDraftOwnerOnly(false);
    setApproveDescZh("");
    setApproveDescEn("");
  };

  const handleGenerateApproveDesc = async () => {
    if (!approveTarget) return;
    setApproveAiLoading(true);
    try {
      const res = await api.adminGenerateDescription({
        name: approveTarget.targetName,
        kind: approveTarget.type === "resourcepack" ? "resourcepack" : "mod",
        existingZh: approveDescZh.trim() || undefined,
        existingEn: approveDescEn.trim() || undefined,
        save: false
      });
      if (res.zh) setApproveDescZh(res.zh);
      if (res.en) setApproveDescEn(res.en);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI generation failed", "err");
    } finally {
      setApproveAiLoading(false);
    }
  };

  const handleSaveApproveAsDraft = async () => {
    if (!approveTarget) return;
    const s = approveTarget;
    setApproveSubmitting(true);
    try {
      const isRp = s.type === "resourcepack";
      await api.adminCreateDraft({
        kind: isRp ? "resourcepack" : "mod",
        name: s.targetName,
        sourceType: s.targetUrl?.includes("modrinth.com/")
          ? "modrinth"
          : s.targetUrl?.includes("curseforge.com/")
            ? "curseforge"
            : s.attachmentAssetId
              ? "upload"
              : "url",
        url: s.targetUrl || "",
        side: !isRp ? approveSide : undefined,
        rpMode: isRp ? approveRpMode : undefined,
        optionDefault: approveOptDefault,
        optionDescription:
          approveOptDesc.trim() ||
          (approveDescZh.trim() && approveDescEn.trim()
            ? `${approveDescZh.trim()} / ${approveDescEn.trim()}`
            : approveDescZh.trim() || approveDescEn.trim() || undefined),
        descriptionZh: approveDescZh.trim() || undefined,
        descriptionEn: approveDescEn.trim() || undefined,
        notes: s.notes ? `建議 #${s.issueNumber}：${s.notes}` : `源自建議 #${s.issueNumber}`,
        attachmentAssetId: s.attachmentAssetId,
        attachmentAssetName: s.attachmentAssetName,
        attachmentReleaseTag: s.attachmentReleaseTag,
        ownerOnly: isOwner ? approveDraftOwnerOnly : false
      });
      setApproveTarget(null);
      onToast(
        lang === "zh"
          ? `已將建議 #${s.issueNumber} 暫存至未決定草稿區（不寫入倉庫亦不入待發佈隊列）`
          : `Saved suggestion #${s.issueNumber} to Undecided Drafts (isolated from publish queue)`,
        "ok"
      );
      void loadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save draft failed", "err");
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    const s = approveTarget;
    const decision = s.type === "mod-update" ? "updated" : "approved";
    setApproveSubmitting(true);
    try {
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, { decision });
      const rawFormalDesc =
        approveOptDesc.trim() ||
        (approveDescZh.trim() && approveDescEn.trim()
          ? `${approveDescZh.trim()} / ${approveDescEn.trim()}`
          : approveDescZh.trim() || approveDescEn.trim() || s.targetName);
      const isOptionalMod = approveSide !== "server" && approveOptional;
      const isOptionalRp = approveRpOptional;
      const formattedModDesc = isOptionalMod
        ? formatUnsupOptionDescription({ kind: "mod", baseDescription: rawFormalDesc })
        : undefined;
      const formattedRpDesc = isOptionalRp
        ? formatUnsupOptionDescription({
            kind: "resourcepack",
            rpMode: approveRpMode,
            baseDescription: rawFormalDesc
          })
        : undefined;

      if (s.targetUrl) {
        if (s.type === "mod-update" && s.modFile && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_update",
              path: s.modFile,
              name: s.targetName,
              url: s.targetUrl,
              side: approveSide
            }
          ]);
        } else if (s.type === "mod" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_add",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              meta_folder: "mods",
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "mod" && s.targetUrl.includes("curseforge.com/")) {
          pushQueue([
            {
              op: "curseforge_add",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "mod") {
          pushQueue([
            {
              op: "url_add_mod",
              url: s.targetUrl,
              name: s.targetName,
              side: approveSide,
              optional: isOptionalMod || undefined,
              optional_default: isOptionalMod ? approveOptDefault : undefined,
              optional_description: isOptionalMod ? formattedModDesc : undefined
            }
          ]);
        } else if (s.type === "resourcepack" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_add",
              url: s.targetUrl,
              name: s.targetName,
              meta_folder: approveRpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
              ...(isOptionalRp
                ? {
                    optional: true,
                    optional_default: approveOptDefault,
                    optional_description: formattedRpDesc
                  }
                : {})
            }
          ]);
        } else if (s.type === "resourcepack") {
          pushQueue([
            {
              op: approveRpMode === "auto" ? "url_add_rp_auto" : "url_add_rp_optional",
              url: s.targetUrl,
              name: s.targetName,
              ...(isOptionalRp
                ? {
                    optional: true,
                    optional_default: approveOptDefault,
                    optional_description: formattedRpDesc
                  }
                : {})
            }
          ]);
        }
      }
      setApproveTarget(null);
      setWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Resolve failed", "err");
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleApproveSuggestion = async (s: SuggestionItem, addToQueueAlso: boolean) => {
    if (addToQueueAlso) {
      openApproveModal(s);
      return;
    }
    const decision = s.type === "mod-update" ? "updated" : "approved";
    try {
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, { decision });
      setWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Resolve failed", "err");
    }
  };

  const handleApproveAndBackgroundImport = async (s: SuggestionItem) => {
    if (!s.targetUrl) {
      onToast(lang === "zh" ? "此建議未提供外部連結" : "This suggestion has no external URL", "err");
      return;
    }
    const assetType: "mod" | "resourcepack" = s.type === "resourcepack" ? "resourcepack" : "mod";
    const cleanStem = s.targetName.replace(/[/\\:*?"<>|]+/g, "_").trim();
    const targetFilename = cleanStem
      ? cleanStem.endsWith(".jar") || cleanStem.endsWith(".zip")
        ? cleanStem
        : `${cleanStem}.${assetType === "mod" ? "jar" : "zip"}`
      : undefined;
    const side: "both" | "client" | "server" =
      s.suggestedSide === "client" ? "client" : s.suggestedSide === "server" ? "server" : "both";
    const optional =
      side === "client"
        ? s.suggestedOptional !== undefined
          ? s.suggestedOptional
          : true
        : side === "both"
          ? Boolean(s.suggestedOptional)
          : false;
    const rpMode: "auto" | "optional" = s.suggestedRpMode === "optional" ? "optional" : "auto";

    setImportingExternal(true);
    try {
      const dispatchRes = await api.adminImportExternalAsset({
        assetUrl: s.targetUrl,
        assetType,
        targetFilename,
        suggestionId: s.issueNumber,
        rpMode,
        side,
        optional
      });
      setImportWorkflowUrl(dispatchRes.workflowUrl);
      const res = await api.adminResolveSuggestion(s.id || s.issueNumber, {
        decision: s.type === "mod-update" ? "updated" : "approved"
      });
      setWhatsappModal(res.whatsappMessage);
      onToast(
        lang === "zh"
          ? `已批准 #${s.issueNumber} 並觸發 GitHub Actions 背景拉取！`
          : `Approved #${s.issueNumber} and triggered GitHub Actions background import!`,
        "ok"
      );
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Background import failed", "err");
    } finally {
      setImportingExternal(false);
    }
  };

  const handleConfirmDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget || !declineReason.trim()) return;
    try {
      const res = await api.adminResolveSuggestion(declineTarget.id || declineTarget.issueNumber, {
        decision: "declined",
        reason: declineReason.trim()
      });
      setDeclineTarget(null);
      setWhatsappModal(res.whatsappMessage);
      onToast(
        lang === "zh"
          ? "已拒絕建議並移入 7 日回收桶（暫存附件保留 7 天，可隨時還原）"
          : "Suggestion declined and moved to 7-day Trash Bin (attachments kept for 7 days)",
        "ok"
      );
      void loadTrash();
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Decline failed", "err");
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

  const pendingSuggestions = useMemo(() => suggestions.filter((s) => s.status === "pending"), [suggestions]);
  const pendingUsers = useMemo(() => users.filter((u) => u.status === "pending"), [users]);
  const otherUsers = useMemo(() => users.filter((u) => u.status !== "pending"), [users]);
  const filteredOtherUsers = useMemo(
    () => (onlyMissingMcId ? otherUsers.filter((u) => !u.minecraftId?.trim()) : otherUsers),
    [otherUsers, onlyMissingMcId]
  );
  const missingMcIdCount = useMemo(
    () => otherUsers.filter((u) => !u.minecraftId?.trim()).length,
    [otherUsers]
  );
  const showQueueSidebar =
    subTab === "modrinth" ||
    subTab === "external" ||
    subTab === "manage" ||
    subTab === "drafts" ||
    subTab === "review";
  const selectedRemoveCount = Object.values(selectedRemovePaths).filter(Boolean).length;

  const describeOp = (op: BatchOperation): string => {
    if (isDevMode) {
      switch (op.op) {
        case "modrinth_add":
          return `[modrinth_add] ${op.name || op.url} (${op.meta_folder || "mods"}, side=${op.side || "both"}${
            op.optional ? `, optional=true` : ""
          })`;
        case "modrinth_update":
          return `[modrinth_update] ${op.name || op.path} ${op.newVersion ? `→ ${op.newVersion}` : ""}`;
        case "curseforge_add":
          return `[curseforge_add] ${op.name || op.url} (side=${op.side || "both"}${op.optional ? ", optional=true" : ""})`;
        case "url_add_rp_auto":
          return `[url_add_rp_auto] ${op.name || op.url} → config/paxi/resourcepacks/`;
        case "url_add_rp_optional":
          return `[url_add_rp_optional] ${op.name || op.url} → resourcepacks/`;
        case "url_add_mod":
          return `[url_add_mod] ${op.name || op.url} (side=${op.side || "both"}${op.optional ? ", optional=true" : ""})`;
        case "set_optional":
          return `[set_optional] ${op.path} → optional=${op.optional}, default=${op.default !== false}`;
        case "move_rp":
          return `[move_rp] ${op.from} → ${op.to_mode === "auto" ? "config/paxi/resourcepacks/" : "resourcepacks/"}`;
        case "remove":
          return `[remove] ${op.path || op.name}`;
      }
    }

    const sideText = (s?: string) => (s === "client" ? t.sideClient : s === "server" ? t.sideServerShort : t.sideBoth);
    switch (op.op) {
      case "modrinth_add":
        if (op.meta_folder === "config/paxi/resourcepacks") {
          return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpAuto})`;
        }
        if (op.meta_folder === "resourcepacks") {
          return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpOptional})`;
        }
        return `${lang === "zh" ? "新增模組" : "Add Mod"}: ${op.name || op.url} (${sideText(op.side)}${
          op.optional ? ` · ${t.optionalModBadge}` : ""
        })`;
      case "modrinth_update":
        return `${lang === "zh" ? "更新模組" : "Update Mod"}: ${op.name || op.path} ${
          op.newVersion ? `→ ${op.newVersion}` : ""
        }`;
      case "curseforge_add":
      case "url_add_mod":
        return `${lang === "zh" ? "新增模組" : "Add Mod"}: ${op.name || op.url} (${sideText(op.side)}${
          op.optional ? ` · ${t.optionalModBadge}` : ""
        })`;
      case "url_add_rp_auto":
        return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpAuto})`;
      case "url_add_rp_optional":
        return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpOptional})`;
      case "set_optional":
        return `${lang === "zh" ? "可選設定" : "Optional"}: ${op.name || op.path} → ${
          op.optional ? (lang === "zh" ? "允許玩家自選" : "Player-selectable") : lang === "zh" ? "改為必裝" : "Required"
        }`;
      case "move_rp":
        return `${lang === "zh" ? "切換資源包模式" : "Switch Pack Mode"}: ${op.name || op.from} → ${
          op.to_mode === "auto" ? t.rpAuto : t.rpOptional
        }`;
      case "remove":
        return `${lang === "zh" ? "移除" : "Remove"}: ${op.name || op.path}`;
    }
  };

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
              {pendingCount > 0 && <span className="red-dot-badge">{pendingCount}</span>}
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
                loadAuditLogs(0, false);
              }}
            >
              <ListIcon size={15} />
              <span>{lang === "zh" ? "操作紀錄" : "Audit Log"}</span>
            </button>
          </div>
        </div>

        {/* 1. Members Management */}
        {subTab === "members" && (
          <section className="card stack-md">
            <div className="section-toolbar">
              <h2 className="section-title">
                {t.pendingMembersTitle} ({pendingUsers.length})
              </h2>
              <div className="row-gap wrap-row">
                {isOwner && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary btn-nowrap"
                    disabled={isOffline}
                    onClick={() => {
                      setCreateDisplayName("");
                      setCreatePassword("");
                      setCreateInitialRole("approved");
                      setCreateMustChangePwd(false);
                      setCreateUserError("");
                      setCreatedCredentials(null);
                      setCreateUserOpen(true);
                    }}
                  >
                    <span>+ {lang === "zh" ? "直接建立帳號" : "Create Account"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  onClick={loadUsers}
                  disabled={usersLoading}
                >
                  <RefreshIcon size={13} />
                  <span>{t.refresh}</span>
                </button>
              </div>
            </div>
            {pendingUsers.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "暫無待批核帳號。" : "No pending registrations."}</p>
            ) : (
              <div className="member-list">
                {pendingUsers.map((u) => (
                  <div key={u.id} className="member-row member-row-pending">
                    <div className="member-id">
                      <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                      <div className="min-w-0">
                        <div className="row-gap wrap-row">
                          <strong>{u.displayName}</strong>
                          {u.minecraftId && (
                            <span className="mcid-pill">
                              <span>MC: {u.minecraftId}</span>
                              <button
                                type="button"
                                className="btn-icon-xs"
                                onClick={() => onCopy(u.minecraftId!, "Minecraft ID")}
                                aria-label={lang === "zh" ? `複製 ${u.minecraftId}` : `Copy ${u.minecraftId}`}
                              >
                                <CopyIcon size={11} />
                              </button>
                            </span>
                          )}
                          {u.email && <span className="muted-xs mono">{u.email}</span>}
                        </div>
                        {u.adminNote && (
                          <div className="member-admin-note">
                            <strong>{lang === "zh" ? "管理備註：" : "Admin note: "}</strong>
                            <span>{u.adminNote}</span>
                          </div>
                        )}
                        <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                    <div className="row-gap wrap-row">
                      <button
                        type="button"
                        className="btn btn-sm btn-success btn-nowrap"
                        disabled={isOffline}
                        onClick={() => handleApproveUser(u)}
                      >
                        <CheckIcon size={13} />
                        <span>{t.approveBtn}</span>
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary btn-nowrap"
                            disabled={isOffline}
                            onClick={() => setOwnerEditUser(u)}
                          >
                            <span>{lang === "zh" ? "編輯" : "Edit"}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger btn-nowrap"
                            disabled={isOffline}
                            onClick={() => handleDeleteUser(u)}
                          >
                            <TrashIcon size={13} />
                            <span>{t.rejectDeleteBtn}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <hr className="divider" />
            <div className="section-toolbar">
              <h3 className="section-title-sm">
                {t.activeMembersTitle} ({filteredOtherUsers.length}
                {onlyMissingMcId ? ` / ${otherUsers.length}` : ""})
              </h3>
              <label className="check-inline muted-sm">
                <input
                  type="checkbox"
                  checked={onlyMissingMcId}
                  onChange={(e) => setOnlyMissingMcId(e.target.checked)}
                />
                <span>
                  {lang === "zh"
                    ? `只顯示未填 MC ID (${missingMcIdCount})`
                    : `Missing MC ID only (${missingMcIdCount})`}
                </span>
              </label>
            </div>
            {filteredOtherUsers.length === 0 ? (
              <p className="muted-note">
                {onlyMissingMcId
                  ? lang === "zh"
                    ? "全部已開通會員均已填寫 Minecraft 遊戲 ID。"
                    : "All active members have set a Minecraft ID."
                  : lang === "zh"
                    ? "暫無已開通會員。"
                    : "No active members yet."}
              </p>
            ) : (
              <div className="member-list">
                {filteredOtherUsers.map((u) => (
                  <div key={u.id} className="member-row">
                    <div className="member-id">
                      <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                      <div className="min-w-0">
                        <div className="row-gap wrap-row">
                          <strong>{u.displayName}</strong>
                          <span className={`badge ${u.status === "disabled" ? "badge-danger" : "badge-both"}`}>
                            {u.status === "disabled"
                              ? lang === "zh"
                                ? "已停用"
                                : "Disabled"
                              : lang === "zh"
                                ? "已啟用"
                                : "Active"}
                          </span>
                          {u.role === "admin" && (
                            <span className="badge badge-paxi">{t.roleAdminBadge}</span>
                          )}
                          {u.mustChangePassword && (
                            <span className="badge badge-warn-subtle">
                              {lang === "zh" ? "須改密碼" : "Must Change Pwd"}
                            </span>
                          )}
                          {u.minecraftId ? (
                            <span className="mcid-pill">
                              <span>MC: {u.minecraftId}</span>
                              <button
                                type="button"
                                className="btn-icon-xs"
                                onClick={() => onCopy(u.minecraftId!, "Minecraft ID")}
                                aria-label={lang === "zh" ? `複製 ${u.minecraftId}` : `Copy ${u.minecraftId}`}
                              >
                                <CopyIcon size={11} />
                              </button>
                            </span>
                          ) : (
                            <span className="badge badge-neutral">
                              {lang === "zh" ? "未填 MC ID" : "No MC ID"}
                            </span>
                          )}
                        </div>
                        {u.email && <div className="muted-xs mono">{u.email}</div>}
                        {u.adminNote && (
                          <div className="member-admin-note">
                            <strong>{lang === "zh" ? "管理備註：" : "Admin note: "}</strong>
                            <span>{u.adminNote}</span>
                          </div>
                        )}
                        <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                    {isOwner && (
                      <div className="row-gap wrap-row">
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          disabled={isOffline}
                          onClick={() => setOwnerEditUser(u)}
                        >
                          <span>{lang === "zh" ? "編輯" : "Edit"}</span>
                        </button>
                        {u.status === "approved" && (
                          <button
                            type="button"
                            className={`btn btn-sm btn-nowrap ${u.role === "admin" ? "btn-ghost" : "btn-secondary"}`}
                            disabled={isOffline}
                            onClick={() => handleToggleUserRole(u)}
                          >
                            <ShieldIcon size={13} />
                            <span>{u.role === "admin" ? t.demoteAdminBtn : t.promoteAdminBtn}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-nowrap"
                          disabled={isOffline}
                          onClick={() => {
                            setResetTarget(u);
                            setResetPwd("");
                            setResetMustChangePwd(false);
                          }}
                        >
                          <KeyIcon size={13} />
                          <span>{t.resetPwdBtn}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          disabled={isOffline}
                          onClick={() => handleToggleUserStatus(u)}
                        >
                          {u.status === "disabled" ? t.enableBtn : t.disableBtn}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger btn-nowrap"
                          disabled={isOffline}
                          onClick={() => handleDeleteUser(u)}
                          aria-label={t.rejectDeleteBtn}
                        >
                          <TrashIcon size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 2. Unified Add Mods / Resource Packs (3 Tabs: Modrinth Search, Local Batch Upload, External URL) */}
        {(subTab === "modrinth" || subTab === "external") && (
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
                  const order: Array<"modrinth" | "upload" | "external"> = ["modrinth", "upload", "external"];
                  const curIdx = order.indexOf(addTab);
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setAddTab(order[(curIdx + 1) % order.length]);
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setAddTab(order[(curIdx - 1 + order.length) % order.length]);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    setAddTab(order[0]);
                  } else if (e.key === "End") {
                    e.preventDefault();
                    setAddTab(order[order.length - 1]);
                  }
                }}
              >
                <button
                  type="button"
                  id="add-tab-modrinth"
                  role="tab"
                  aria-selected={addTab === "modrinth"}
                  className="add-tab-btn"
                  onClick={() => setAddTab("modrinth")}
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
                  onClick={() => setAddTab("upload")}
                >
                  <ArrowUpIcon size={14} />
                  <span>
                    {lang === "zh" ? "本地批量上傳" : "Local Batch Upload"}
                    {resolvedBatchRows.length > 0 ? ` (${resolvedBatchRows.length})` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  id="add-tab-external"
                  role="tab"
                  aria-selected={addTab === "external"}
                  className="add-tab-btn"
                  onClick={() => setAddTab("external")}
                >
                  <ExternalLinkIcon size={14} />
                  <span className="hide-mobile">
                    {lang === "zh" ? "外部連結／大檔拉取" : "External URL / Large File"}
                  </span>
                  <span className="show-mobile">{lang === "zh" ? "外部連結" : "External"}</span>
                </button>
              </div>
            </section>

            <div
              role="tabpanel"
              aria-labelledby="add-tab-modrinth"
              hidden={addTab !== "modrinth"}
              className="stack-md"
            >
              <section className="card stack-md">
              <div className="section-toolbar">
                <div className="seg-control">
                  <button
                    type="button"
                    className={`seg-btn ${mrType === "mod" ? "active" : ""}`}
                    onClick={() => {
                      if (mrType === "mod") return;
                      setMrType("mod");
                      clearMrResults();
                      resetMrAddForm();
                    }}
                  >
                    {lang === "zh" ? "搜尋模組 (1.19.4 Fabric)" : "Search Mods (1.19.4 Fabric)"}
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${mrType === "resourcepack" ? "active" : ""}`}
                    onClick={() => {
                      if (mrType === "resourcepack") return;
                      setMrType("resourcepack");
                      clearMrResults();
                      resetMrAddForm();
                    }}
                  >
                    {lang === "zh" ? "搜尋資源包" : "Search Resource Packs"}
                  </button>
                </div>
                {Object.values(mrSelected).some(Boolean) && (
                  <button type="button" className="btn btn-sm btn-primary btn-nowrap" onClick={queueSelectedMr}>
                    + {lang === "zh" ? "將已勾選加入清單" : "Queue Selected"} (
                    {Object.values(mrSelected).filter(Boolean).length})
                  </button>
                )}
              </div>

              <form className="search-row" onSubmit={handleMrSearch}>
                <div className="search-input-wrap">
                  <input
                    type="text"
                    className="input search-input-with-clear"
                    value={mrQuery}
                    onChange={(e) => handleMrQueryChange(e.target.value)}
                    placeholder={mrType === "mod" ? t.modrinthSearchPlaceholder : t.modrinthRpSearchPlaceholder}
                  />
                  {mrQuery.length > 0 && (
                    <button
                      type="button"
                      className="search-clear-btn"
                      aria-label={t.clearSearchAria}
                      onClick={() => {
                        setMrQuery("");
                        clearMrResults();
                      }}
                    >
                      <CloseIcon size={13} />
                    </button>
                  )}
                </div>
                {mrType === "resourcepack" && (
                  <label className="toggle-pill">
                    <input
                      type="checkbox"
                      checked={mrOnly1194}
                      onChange={(e) => {
                        setMrOnly1194(e.target.checked);
                        clearMrResults();
                        abortAndClearMrFormVersions(true);
                      }}
                    />
                    <span>{mrOnly1194 ? t.only1194Toggle : t.allVersionsToggle}</span>
                  </label>
                )}
                <button type="submit" className="btn btn-primary btn-nowrap" disabled={mrLoading || isOffline}>
                  <SearchIcon size={14} />
                  <span>{mrLoading ? "..." : t.searchBtn}</span>
                </button>
              </form>

              {mrError && (
                <div className="alert alert-danger" role="alert">
                  {mrError}
                </div>
              )}

              {mrHits.length > 0 ? (
                <div className="mr-results">
                  {mrHits.map((h) => {
                    const effectiveSide = mrSideMap[h.projectId] || detectModrinthSide(h);
                    const effectiveOpt =
                      mrOptMap[h.projectId] !== undefined
                        ? mrOptMap[h.projectId]
                        : effectiveSide === "client";
                    const dupLabel = findDuplicateMatch(h.title, h.pageUrl, h.projectId);
                    return (
                      <div key={h.projectId} className="mr-hit mr-hit-admin">
                        <input
                          type="checkbox"
                          checked={Boolean(mrSelected[h.projectId])}
                          onChange={(e) => setMrSelected((prev) => ({ ...prev, [h.projectId]: e.target.checked }))}
                          aria-label={h.title}
                        />
                        {h.iconUrl ? (
                          <img
                            src={h.iconUrl}
                            alt=""
                            className="mr-icon"
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        ) : (
                          <div className="mr-icon mr-icon-placeholder">
                            <PackageIcon size={18} />
                          </div>
                        )}
                        <div className="mr-hit-info">
                          <div className="mr-hit-title">
                            <a href={h.pageUrl} target="_blank" rel="noreferrer" className="text-link">
                              <strong>{h.title}</strong>
                            </a>
                            {h.latestVersionNumber && <span className="version-tag">{h.latestVersionNumber}</span>}
                            {dupLabel && (
                              <span className="badge badge-warn-subtle" title={dupLabel}>
                                {lang === "zh" ? "重複項目" : "Duplicate"}
                              </span>
                            )}
                            {h.projectType === "mod" && detectModrinthSide(h) === "client" && (
                              <span className="badge badge-client">{t.sideClient}</span>
                            )}
                            {h.projectType === "mod" && detectModrinthSide(h) === "server" && (
                              <span className="badge badge-server">{t.sideServerShort}</span>
                            )}
                            {h.mtr4Risk && (
                              <span className="badge badge-danger" title={h.mtr4WarningReason}>
                                <AlertIcon size={12} />
                                <span>{t.mtr4RiskBadge}</span>
                              </span>
                            )}
                          </div>
                          <p className="muted-sm line-clamp-2">{h.description}</p>
                          {dupLabel && <p className="muted-xs" style={{ color: "#92400e", margin: "0.15rem 0 0" }}>{dupLabel}</p>}
                          {h.mtr4WarningReason && <p className="danger-note">{h.mtr4WarningReason}</p>}
                        </div>

                        <div className="mr-hit-controls">
                          {h.projectType === "mod" ? (
                            <>
                              <select
                                className="input input-xs"
                                aria-label={lang === "zh" ? "安裝環境" : "Environment"}
                                value={effectiveSide}
                                onChange={(e) => {
                                  const nextSide = e.target.value as "both" | "client" | "server";
                                  setMrSideMap((prev) => ({ ...prev, [h.projectId]: nextSide }));
                                  setMrOptMap((prev) => ({ ...prev, [h.projectId]: nextSide === "client" }));
                                }}
                              >
                                <option value="both">{t.sideBoth}</option>
                                <option value="client">{t.sideClient}</option>
                                <option value="server">{t.sideServer}</option>
                              </select>
                              {effectiveSide !== "server" && (
                                <label
                                  className="toggle-pill toggle-pill-xs"
                                  title={effectiveSide === "both" ? bothOptionalWarning(lang) : undefined}
                                >
                                  <input
                                    type="checkbox"
                                    checked={effectiveOpt}
                                    onChange={(e) =>
                                      setMrOptMap((prev) => ({ ...prev, [h.projectId]: e.target.checked }))
                                    }
                                  />
                                  <span>{t.optionalModBadge}</span>
                                </label>
                              )}
                              {effectiveSide === "server" && (
                                <span className="muted-xs">{serverOnlyInstallNote(lang)}</span>
                              )}
                            </>
                          ) : (
                            <select
                              className="input input-xs"
                              aria-label={lang === "zh" ? "資源包模式" : "Resource pack mode"}
                              value={mrRpModeMap[h.projectId] || "auto"}
                              onChange={(e) =>
                                setMrRpModeMap((prev) => ({
                                  ...prev,
                                  [h.projectId]: e.target.value as "auto" | "optional"
                                }))
                              }
                            >
                              <option value="auto">{t.rpAuto}</option>
                              <option value="optional">{t.rpOptional}</option>
                            </select>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary btn-nowrap"
                            onClick={() => void selectMrHitForForm(h)}
                          >
                            {t.selectFromSearch}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary btn-nowrap"
                            onClick={() => {
                              const op = buildMrOp(h);
                              if (op) pushQueue([op]);
                            }}
                          >
                            + {t.addToQueue}
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <div className="search-footer-bar">
                    <span className="muted-sm">
                      {lang === "zh"
                        ? `已顯示 ${mrHits.length} / ${mrTotalHits} 筆`
                        : `Showing ${mrHits.length} of ${mrTotalHits}`}
                    </span>
                    {mrHasMore && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-nowrap"
                        disabled={mrLoadingMore}
                        onClick={handleMrLoadMore}
                      >
                        {mrLoadingMore ? t.loadingMore : t.loadMoreBtn}
                      </button>
                    )}
                  </div>
                </div>
              ) : mrSearched && !mrLoading && !mrError ? (
                <p className="muted-sm">{t.noSearchResults}</p>
              ) : null}
            </section>

            {/* Standalone Modrinth Add Form with Target Version Field */}
            <section className="card stack-sm">
              <div className="section-toolbar">
                <h2 className="section-title">
                  {mrType === "mod"
                    ? lang === "zh"
                      ? "加入 Modrinth 模組（指定版本與安裝設定）"
                      : "Add Modrinth Mod (Target Version & Settings)"
                    : lang === "zh"
                      ? "加入 Modrinth 資源包（指定版本與模式）"
                      : "Add Modrinth Resource Pack (Target Version & Mode)"}
                </h2>
                {(mrFormName || mrFormUrl || mrFormHasProject) && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-nowrap"
                    onClick={resetMrAddForm}
                  >
                    {lang === "zh" ? "清空表單" : "Clear Form"}
                  </button>
                )}
              </div>

              {(() => {
                const mrFormDup = findDuplicateMatch(mrFormName, mrFormUrl);
                return mrFormDup ? (
                  <div className="alert alert-warn alert-inline" role="status">
                    <AlertIcon size={14} />
                    <span>{mrFormDup}</span>
                  </div>
                ) : null;
              })()}

              <form className="stack-sm" onSubmit={handleQueueMrForm}>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="admin-mr-name">{t.targetNameLabel}</label>
                    <input
                      id="admin-mr-name"
                      type="text"
                      className="input"
                      value={mrFormName}
                      onChange={(e) => {
                        setMrFormName(e.target.value);
                        if (mrFormHasProject || mrFormVersions.length > 0) {
                          abortAndClearMrFormVersions(true);
                        }
                      }}
                      placeholder={lang === "zh" ? "從上方搜尋結果按「套用」或手動填寫" : "Pick from search above or enter manually"}
                      maxLength={140}
                    />
                  </div>

                  {/* Standalone Target Version Field */}
                  <TargetVersionField
                    id="admin-mr-target-version"
                    lang={lang}
                    hasSelection={mrFormHasProject}
                    loading={mrFormVerLoading}
                    error={mrFormVerError}
                    versions={mrFormVersions}
                    selectedVersionId={mrFormVersionId}
                    onSelectVersion={(v) => {
                      setMrFormVersionId(v.id);
                      setMrFormUrl(v.url || v.pageUrl);
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="admin-mr-url">{t.targetUrlLabel}</label>
                  <input
                    id="admin-mr-url"
                    type="url"
                    className="input"
                    value={mrFormUrl}
                    onChange={(e) => {
                      setMrFormUrl(e.target.value);
                      if (mrFormHasProject || mrFormVersions.length > 0) {
                        abortAndClearMrFormVersions(true);
                      }
                    }}
                    placeholder="https://modrinth.com/..."
                    required
                  />
                </div>

                {mrType === "mod" ? (
                  <>
                    <div className="field-grid-2">
                      <div className="field">
                        <label htmlFor="admin-mr-side">{lang === "zh" ? "模組安裝環境" : "Mod Environment"}</label>
                        <select
                          id="admin-mr-side"
                          className="input"
                          value={mrFormSide}
                          onChange={(e) => {
                            const nextSide = e.target.value as "both" | "client" | "server";
                            setMrFormSide(nextSide);
                            setMrFormOptional(nextSide === "client");
                          }}
                        >
                          <option value="both">{t.sideBoth}</option>
                          <option value="client">{t.sideClient}</option>
                          <option value="server">{t.sideServer}</option>
                        </select>
                      </div>

                      {mrFormSide === "server" ? (
                        <div className="field">
                          <span className="muted-sm">{serverOnlyInstallNote(lang)}</span>
                        </div>
                      ) : (
                        <div className="field">
                          <label htmlFor="admin-mr-install-mode">{t.installModeLabel}</label>
                          <select
                            id="admin-mr-install-mode"
                            className="input"
                            value={mrFormOptional ? "optional" : "required"}
                            onChange={(e) => setMrFormOptional(e.target.value === "optional")}
                          >
                            <option value="optional">{t.installModeOptional}</option>
                            <option value="required">{t.installModeRequired}</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {mrFormSide !== "server" && mrFormOptional && (
                      <div className="optional-box stack-sm">
                        {mrFormSide === "both" && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={mrFormOptDefault}
                            onChange={(e) => setMrFormOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={mrFormOptDesc}
                          onChange={(e) => setMrFormOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="field-grid-2">
                      <div className="field">
                        <label htmlFor="admin-mr-rp-mode">
                          {lang === "zh" ? "資源包套用模式" : "Resource Pack Mode"}
                        </label>
                        <select
                          id="admin-mr-rp-mode"
                          className="input"
                          value={mrFormRpMode}
                          onChange={(e) => setMrFormRpMode(e.target.value as "auto" | "optional")}
                        >
                          <option value="auto">{t.rpAuto}</option>
                          <option value="optional">{t.rpOptional}</option>
                        </select>
                      </div>

                      <div className="field">
                        <label htmlFor="admin-mr-rp-opt">
                          {lang === "zh" ? "同步狀態（必定 / 可選）" : "Sync State (Required / Optional)"}
                        </label>
                        <select
                          id="admin-mr-rp-opt"
                          className="input"
                          value={mrFormRpOptional ? "optional" : "required"}
                          onChange={(e) => setMrFormRpOptional(e.target.value === "optional")}
                        >
                          <option value="required">{t.installModeRequired}</option>
                          <option value="optional">{t.installModeOptional}</option>
                        </select>
                      </div>
                    </div>

                    {mrFormRpOptional && (
                      <div className="optional-box stack-sm">
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={mrFormOptDefault}
                            onChange={(e) => setMrFormOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={mrFormOptDesc}
                          onChange={(e) => setMrFormOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </div>
                    )}
                  </>
                )}

                {isOwner && (
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={mrFormDraftOwnerOnly}
                      onChange={(e) => setMrFormDraftOwnerOnly(e.target.checked)}
                    />
                    <span className="muted-sm">
                      {lang === "zh"
                        ? "暫存草稿時設為「僅 Owner 可見」"
                        : "Mark as Owner-only when saving as draft"}
                    </span>
                  </label>
                )}

                <div className="row-gap wrap-row">
                  <button type="submit" className="btn btn-primary btn-nowrap" disabled={!mrFormUrl.trim()}>
                    + {t.addToQueue}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-nowrap"
                    disabled={savingDraft || isOffline || (!mrFormName.trim() && !mrFormUrl.trim())}
                    onClick={() => void handleSaveMrAsDraft()}
                  >
                    <PackageIcon size={14} />
                    <span>
                      {savingDraft
                        ? lang === "zh"
                          ? "暫存中..."
                          : "Saving..."
                        : lang === "zh"
                          ? "暫存為未決定草稿"
                          : "Save as Undecided Draft"}
                    </span>
                  </button>
                </div>
              </form>
            </section>
            </div>

            {/* Tab 2: Local Batch Upload Queue (multiple, no accept attr for Android compat) */}
            <div
              role="tabpanel"
              aria-labelledby="add-tab-upload"
              hidden={addTab !== "upload"}
              className="stack-md"
            >
              <section className="card stack-md">
                <div className="section-toolbar">
                  <div className="min-w-0">
                    <h2 className="section-title">
                      {lang === "zh" ? "本地批量上傳（.jar／.zip 防撞隊列）" : "Local Batch Upload (.jar / .zip Queue)"}
                    </h2>
                    <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
                      {lang === "zh"
                        ? "支援一次多選多個檔案（不設 accept 兼容 Android）。選檔後先於瀏覽器用 File.slice() 解析並執行 4 層防撞檢查，確認後才逐一串流上傳。"
                        : "Select multiple .jar/.zip files (no accept attribute for Android compatibility). Files are inspected locally with File.slice() and checked across 4 collision layers before uploading."}
                    </p>
                  </div>
                  <div className="row-gap wrap-row">
                    {resolvedBatchRows.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-nowrap"
                        disabled={batchUploadRunning}
                        onClick={() => setBatchUploadRows([])}
                      >
                        {lang === "zh" ? "清空上傳隊列" : "Clear Queue"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      disabled={
                        batchUploadRunning ||
                        batchUploadParsing ||
                        isOffline ||
                        isPreviewing ||
                        batchHasInternalDuplicates ||
                        resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length === 0
                      }
                      onClick={() => void handleStartBatchUpload()}
                    >
                      <RocketIcon size={14} />
                      <span>
                        {batchUploadRunning
                          ? lang === "zh"
                            ? "逐一上傳中…"
                            : "Uploading…"
                          : lang === "zh"
                            ? `全部開始上傳 (${resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length})`
                            : `Upload All (${resolvedBatchRows.filter((r) => r.status === "ready" || r.status === "error").length})`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* File Dropzone (multiple, intentionally NO accept attr for Android file picker compatibility) */}
                <div className="batch-dropzone-row">
                  <input
                    ref={batchFileInputRef}
                    id="batch-upload-files"
                    type="file"
                    multiple
                    className="sr-only"
                    disabled={batchUploadParsing || batchUploadRunning || isOffline || isPreviewing}
                    onChange={(e) => void handleBatchSelectFiles(e.target.files)}
                  />
                  <label
                    htmlFor="batch-upload-files"
                    className={`batch-dropzone ${batchUploadParsing ? "batch-dropzone-busy" : ""}`}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (batchUploadParsing || batchUploadRunning || isOffline || isPreviewing) return;
                      void handleBatchSelectFiles(e.dataTransfer.files);
                    }}
                  >
                    <ArrowUpIcon size={18} />
                    <span>
                      {batchUploadParsing
                        ? lang === "zh"
                          ? "正在以 File.slice() 解析檔案與批次反查 Modrinth…"
                          : "Inspecting files with File.slice() & checking Modrinth…"
                        : lang === "zh"
                          ? "點擊或拖放多個 .jar／.zip 檔案加入待上傳隊列（單檔上限 95 MB）"
                          : "Click or drop multiple .jar / .zip files into the queue (95 MB max each)"}
                    </span>
                  </label>
                </div>

                {batchUploadError && (
                  <div className="alert alert-danger" role="alert">
                    {batchUploadError}
                  </div>
                )}

                {batchHasInternalDuplicates && (
                  <div className="alert alert-danger" role="alert">
                    {lang === "zh"
                      ? "偵測到隊列內部存在重複 Mod ID（已標紅），請移除或將重複項切換為「跳過」後再開始上傳。"
                      : "Duplicate Mod IDs detected inside the upload queue (highlighted in red). Remove or skip duplicates before uploading."}
                  </div>
                )}

                {/* Type-isolated Batch Defaults with One-Click Apply All */}
                <div className="optional-box stack-sm">
                  <div className="section-toolbar">
                    <strong className="muted-sm">
                      {lang === "zh"
                        ? "批次預設（按類型隔離：.jar 安裝環境只套 .jar、.zip 套用方式只套 .zip）"
                        : "Batch Defaults (type-isolated: .jar fields → mods only, .zip fields → packs only)"}
                    </strong>
                    <div className="row-gap wrap-row">
                      <label className="check-inline muted-xs">
                        <input
                          type="checkbox"
                          checked={batchForceOverwrite}
                          onChange={(e) => setBatchForceOverwrite(e.target.checked)}
                        />
                        <span>{lang === "zh" ? "強制覆寫已手動微調的行" : "Force overwrite manual edits"}</span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary btn-nowrap"
                        disabled={resolvedBatchRows.length === 0 || batchUploadRunning}
                        onClick={handleApplyBatchDefaults}
                      >
                        <CheckIcon size={13} />
                        <span>{lang === "zh" ? "一鍵全部套用" : "Apply All"}</span>
                      </button>
                    </div>
                  </div>
                  <div className="field-grid-3">
                    <label className="field">
                      <span className="muted-xs">{lang === "zh" ? ".jar 安裝環境（僅 .jar）" : ".jar Environment (mods only)"}</span>
                      <select
                        className="input input-sm"
                        value={batchDefaults.jarSide}
                        onChange={(e) =>
                          setBatchDefaults((d) => ({ ...d, jarSide: e.target.value as "both" | "client" | "server" }))
                        }
                      >
                        <option value="both">{t.sideBoth}</option>
                        <option value="client">{t.sideClient}</option>
                        <option value="server">{t.sideServer}</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="muted-xs">{lang === "zh" ? ".jar 安裝方式（僅 .jar）" : ".jar Mode (mods only)"}</span>
                      <select
                        className="input input-sm"
                        value={batchDefaults.jarInstallMode}
                        onChange={(e) =>
                          setBatchDefaults((d) => ({ ...d, jarInstallMode: e.target.value as "auto" | "direct" }))
                        }
                      >
                        <option value="auto">{lang === "zh" ? "標準同步（推薦）" : "Standard sync (Recommended)"}</option>
                        <option value="direct">{lang === "zh" ? "直連" : "Direct link"}</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="muted-xs">{lang === "zh" ? ".zip 套用方式（僅 .zip）" : ".zip Mode (packs only)"}</span>
                      <select
                        className="input input-sm"
                        value={batchDefaults.rpMode}
                        onChange={(e) =>
                          setBatchDefaults((d) => ({ ...d, rpMode: e.target.value as "auto" | "optional" }))
                        }
                      >
                        <option value="auto">{lang === "zh" ? "進遊戲自動套用" : "Auto-apply on launch"}</option>
                        <option value="optional">{lang === "zh" ? "遊戲內手動啟用" : "Manual enable in-game"}</option>
                      </select>
                    </label>
                  </div>
                  <div className="field-grid-3">
                    <label className="field">
                      <span className="muted-xs">{lang === "zh" ? "共通類別（未手動改行）" : "Common Category"}</span>
                      <select
                        className="input input-sm"
                        value={batchDefaults.categoryId}
                        onChange={(e) => setBatchDefaults((d) => ({ ...d, categoryId: e.target.value }))}
                      >
                        <option value="">{lang === "zh" ? "保留自動預填／未分類" : "Keep auto / uncategorized"}</option>
                        {packCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {lang === "zh" ? c.nameZh : c.nameEn}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="row-gap wrap-row" style={{ alignItems: "flex-end", paddingBottom: "0.3rem" }}>
                      <label className="check-inline muted-xs">
                        <input
                          type="checkbox"
                          checked={batchDefaults.isOptional}
                          onChange={(e) => setBatchDefaults((d) => ({ ...d, isOptional: e.target.checked }))}
                        />
                        <span>{lang === "zh" ? "同步時可選下載（共通）" : "Optional on sync (common)"}</span>
                      </label>
                      <label className="check-inline muted-xs">
                        <input
                          type="checkbox"
                          checked={batchDefaults.asDraft}
                          onChange={(e) => setBatchDefaults((d) => ({ ...d, asDraft: e.target.checked }))}
                        />
                        <span>{lang === "zh" ? "暫存草稿（共通）" : "Save as draft (common)"}</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* Upload Queue Rows */}
                {resolvedBatchRows.length === 0 ? (
                  <p className="muted-note">
                    {lang === "zh"
                      ? "目前待上傳隊列為空，請選擇或拖放 .jar／.zip 檔案。"
                      : "Upload queue is empty. Select or drop .jar / .zip files above."}
                  </p>
                ) : (
                  <div className="batch-queue-list">
                    {resolvedBatchRows.map((row) => {
                      const modInspect = row.inspect.kind === "mod" ? row.inspect : null;
                      const rpInspect = row.inspect.kind === "resourcepack" ? row.inspect : null;
                      const statusCls =
                        row.duplicateInQueue || row.status === "error"
                          ? "batch-row-error"
                          : row.status === "done"
                            ? "batch-row-done"
                            : row.existingMatch || (modInspect && modInspect.conflicts?.length)
                              ? "batch-row-warn"
                              : "";
                      return (
                        <article key={row.id} className={`batch-queue-row ${statusCls}`}>
                          <div className="batch-row-head">
                            <div className="min-w-0">
                              <div className="row-gap wrap-row">
                                <strong>{row.inspect.name}</strong>
                                <span className={`badge ${row.kind === "mod" ? "badge-both" : "badge-paxi"}`}>
                                  {row.kind === "mod"
                                    ? lang === "zh"
                                      ? ".jar 模組"
                                      : ".jar Mod"
                                    : lang === "zh"
                                      ? ".zip 資源包"
                                      : ".zip Resource Pack"}
                                </span>
                                {modInspect?.version && <span className="version-tag">{modInspect.version}</span>}
                                <span className="muted-xs">
                                  {(row.file.size / (1024 * 1024)).toFixed(1)} MB
                                </span>
                                {Object.keys(row.touchedFields).length > 0 && (
                                  <span className="badge badge-neutral">
                                    {lang === "zh" ? "已手動微調" : "Edited"}
                                  </span>
                                )}
                                {row.status !== "ready" && (
                                  <span className={`badge ${row.status === "done" ? "badge-ok" : row.status === "error" ? "badge-danger" : "badge-neutral"}`}>
                                    {row.statusMsg || row.status}
                                  </span>
                                )}
                              </div>
                              <div className="muted-xs mono break-word">
                                {row.file.name}
                                {modInspect?.modId ? ` · id=${modInspect.modId}` : ""}
                                {row.sha512 ? ` · sha512=${row.sha512.slice(0, 12)}…` : ""}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost btn-nowrap"
                              disabled={batchUploadRunning}
                              onClick={() => removeBatchRow(row.id)}
                            >
                              {lang === "zh" ? "移除" : "Remove"}
                            </button>
                          </div>

                          {/* 4-Layer Collision Alerts */}
                          <div className="batch-alerts stack-xs">
                            {row.modrinthMatch && row.status !== "done" && (
                              <div className="alert alert-ok alert-inline row-between wrap-row">
                                <span>
                                  {lang === "zh"
                                    ? `Modrinth 有官方源：${row.modrinthMatch.projectTitle} (${row.modrinthMatch.versionNumber})`
                                    : `Official Modrinth match: ${row.modrinthMatch.projectTitle} (${row.modrinthMatch.versionNumber})`}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-primary btn-nowrap"
                                  disabled={batchUploadRunning}
                                  onClick={() => handleUseOfficialModrinthSource(row)}
                                >
                                  {lang === "zh" ? "一鍵改用官方源" : "Use Official Source"}
                                </button>
                              </div>
                            )}

                            {row.existingMatch && (
                              <div className="alert alert-warn alert-inline row-between wrap-row">
                                <span>
                                  {lang === "zh"
                                    ? `與${row.existingMatch.source === "pack" ? "現有整合包" : "待發佈清單"}「${row.existingMatch.label}」重複（${row.existingMatch.reason}）`
                                    : `Matches ${row.existingMatch.source === "pack" ? "existing pack" : "publish queue"} "${row.existingMatch.label}" (${row.existingMatch.reason})`}
                                </span>
                                <select
                                  className="input input-sm"
                                  style={{ width: "auto" }}
                                  value={row.conflictAction}
                                  onChange={(e) =>
                                    patchBatchRow(row.id, {
                                      conflictAction: e.target.value as "overwrite" | "skip"
                                    })
                                  }
                                >
                                  <option value="overwrite">{lang === "zh" ? "覆寫更新" : "Overwrite"}</option>
                                  <option value="skip">{lang === "zh" ? "跳過" : "Skip"}</option>
                                </select>
                              </div>
                            )}

                            {row.duplicateInQueue && (
                              <div className="alert alert-danger alert-inline">
                                {lang === "zh"
                                  ? "隊列內部重複 Mod ID！請移除或改為跳過此項目後再開始上傳。"
                                  : "Duplicate Mod ID inside queue! Remove or skip before uploading."}
                              </div>
                            )}

                            {modInspect?.warningZh && (
                              <div className="alert alert-warn alert-inline">
                                {lang === "zh" ? modInspect.warningZh : modInspect.warningEn}
                              </div>
                            )}
                            {rpInspect?.warningZh && (
                              <div className="alert alert-warn alert-inline">
                                {lang === "zh" ? rpInspect.warningZh : rpInspect.warningEn}
                              </div>
                            )}
                          </div>

                          {/* Per-row overrides */}
                          <div className="batch-row-controls">
                            {row.kind === "mod" ? (
                              <>
                                <select
                                  className="input input-sm"
                                  value={row.jarSide}
                                  aria-label={lang === "zh" ? "安裝環境" : "Environment"}
                                  onChange={(e) =>
                                    patchBatchRow(
                                      row.id,
                                      { jarSide: e.target.value as "both" | "client" | "server" },
                                      "jarSide"
                                    )
                                  }
                                >
                                  <option value="both">{t.sideBoth}</option>
                                  <option value="client">{t.sideClient}</option>
                                  <option value="server">{t.sideServer}</option>
                                </select>
                                <select
                                  className="input input-sm"
                                  value={row.jarInstallMode}
                                  aria-label={lang === "zh" ? "安裝方式" : "Install mode"}
                                  onChange={(e) =>
                                    patchBatchRow(
                                      row.id,
                                      { jarInstallMode: e.target.value as "auto" | "direct" },
                                      "jarInstallMode"
                                    )
                                  }
                                >
                                  <option value="auto">{lang === "zh" ? "標準同步（推薦）" : "Standard sync (Recommended)"}</option>
                                  <option value="direct">{lang === "zh" ? "直連" : "Direct link"}</option>
                                </select>
                              </>
                            ) : (
                              <select
                                className="input input-sm"
                                value={row.rpMode}
                                aria-label={lang === "zh" ? "資源包模式" : "Pack mode"}
                                onChange={(e) =>
                                  patchBatchRow(row.id, { rpMode: e.target.value as "auto" | "optional" }, "rpMode")
                                }
                              >
                                <option value="auto">{lang === "zh" ? "進遊戲自動套用" : "Auto-apply on launch"}</option>
                                <option value="optional">{lang === "zh" ? "遊戲內手動啟用" : "Manual enable in-game"}</option>
                              </select>
                            )}
                            <select
                              className="input input-sm"
                              value={row.categoryId}
                              aria-label={lang === "zh" ? "類別" : "Category"}
                              onChange={(e) => patchBatchRow(row.id, { categoryId: e.target.value }, "categoryId")}
                            >
                              <option value="">{lang === "zh" ? "未分類" : "Uncategorized"}</option>
                              {packCategories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {lang === "zh" ? c.nameZh : c.nameEn}
                                </option>
                              ))}
                            </select>
                            {row.kind === "mod" && row.jarSide === "server" ? (
                              <span className="muted-xs">{serverOnlyInstallNote(lang)}</span>
                            ) : (
                              <label className="check-inline muted-xs">
                                <input
                                  type="checkbox"
                                  checked={row.isOptional}
                                  onChange={(e) => patchBatchRow(row.id, { isOptional: e.target.checked }, "isOptional")}
                                />
                                <span>{lang === "zh" ? "同步時可選下載" : "Optional on sync"}</span>
                              </label>
                            )}
                            {row.kind === "mod" && row.jarSide === "both" && row.isOptional && (
                              <span className="muted-xs">{bothOptionalWarning(lang)}</span>
                            )}
                            <label className="check-inline muted-xs">
                              <input
                                type="checkbox"
                                checked={row.asDraft}
                                onChange={(e) => patchBatchRow(row.id, { asDraft: e.target.checked }, "asDraft")}
                              />
                              <span>{lang === "zh" ? "存草稿" : "Draft"}</span>
                            </label>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <details className="card vis-sub-accordion">
                <summary className="vis-sub-summary">
                  <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                  <span>{lang === "zh" ? "進階：單檔即時檢查上傳（備用）" : "Advanced: Single-file upload (fallback)"}</span>
                </summary>
                <div className="vis-sub-body stack-sm">
                  <h3 className="section-title-sm">{t.uploadZipTitle}</h3>
                  <p className="muted-note">{t.uploadZipHint}</p>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="upload-zip-mode">
                    {lang === "zh" ? ".zip 資源包套用方式" : ".zip Resource Pack Mode"}
                  </label>
                  <select
                    id="upload-zip-mode"
                    className="input"
                    value={zipMode}
                    onChange={(e) => setZipMode(e.target.value as "auto" | "optional")}
                  >
                    <option value="auto">{t.rpAuto}</option>
                    <option value="optional">{t.rpOptional}</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="upload-jar-side">
                    {lang === "zh" ? ".jar 自訂模組安裝環境" : ".jar Custom Mod Environment"}
                  </label>
                  <select
                    id="upload-jar-side"
                    className="input"
                    value={jarSide}
                    onChange={(e) => {
                      const next = e.target.value as "both" | "client" | "server";
                      setJarSide(next);
                      setJarOptional(next === "client");
                    }}
                  >
                    <option value="both">{t.sideBoth}</option>
                    <option value="client">{t.sideClient}</option>
                    <option value="server">{t.sideServer}</option>
                  </select>
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="upload-zip-opt">
                    {lang === "zh" ? ".zip 資源包同步狀態" : ".zip Resource Pack Sync State"}
                  </label>
                  <select
                    id="upload-zip-opt"
                    className="input"
                    value={zipOptional ? "optional" : "required"}
                    onChange={(e) => setZipOptional(e.target.value === "optional")}
                  >
                    <option value="required">{t.installModeRequired}</option>
                    <option value="optional">{t.installModeOptional}</option>
                  </select>
                </div>

                {jarSide === "server" ? (
                  <div className="field">
                    <span className="muted-sm">{serverOnlyInstallNote(lang)}</span>
                  </div>
                ) : (
                  <div className="field">
                    <label htmlFor="upload-jar-install-mode">
                      {lang === "zh" ? ".jar 模組安裝方式" : ".jar Mod Install Mode"}
                    </label>
                    <select
                      id="upload-jar-install-mode"
                      className="input"
                      value={jarOptional ? "optional" : "required"}
                      onChange={(e) => setJarOptional(e.target.value === "optional")}
                    >
                      <option value="optional">{t.installModeOptional}</option>
                      <option value="required">{t.installModeRequired}</option>
                    </select>
                  </div>
                )}
              </div>

              {(zipOptional || (jarSide !== "server" && jarOptional)) && (
                <div className="optional-box stack-sm">
                  {jarSide === "both" && jarOptional && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={uploadOptDefault}
                      onChange={(e) => setUploadOptDefault(e.target.checked)}
                    />
                    <span>{t.optionalDefaultLabel}</span>
                  </label>
                  <input
                    type="text"
                    className="input input-sm"
                    value={uploadOptDesc}
                    onChange={(e) => setUploadOptDesc(e.target.value)}
                    placeholder={t.optionalDescLabel}
                    maxLength={200}
                  />
                </div>
              )}

              <div className="optional-box stack-sm">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={uploadAsDraft}
                    onChange={(e) => setUploadAsDraft(e.target.checked)}
                  />
                  <span>
                    {lang === "zh"
                      ? "暫存為未決定草稿（上傳至 suggestion-uploads 並存入 KV 草稿區，不進入待發佈隊列）"
                      : "Save upload as Undecided Draft (stages to suggestion-uploads & KV Drafts, skips publish queue)"}
                  </span>
                </label>
                {uploadAsDraft && isOwner && (
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={uploadDraftOwnerOnly}
                      onChange={(e) => setUploadDraftOwnerOnly(e.target.checked)}
                    />
                    <span className="muted-sm">
                      {lang === "zh"
                        ? "此暫存草稿設為「僅 Owner 可見」"
                        : "Mark staged draft as Owner-only"}
                    </span>
                  </label>
                )}
              </div>

              <label
                className={`dropzone ${dragOver ? "dropzone-active" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleLocalFileDropOrPick(e.dataTransfer.files?.[0]);
                }}
              >
                <input
                  type="file"
                  className="sr-only"
                  disabled={uploadingZip || checkingUploadHash}
                  onChange={(e) => {
                    void handleLocalFileDropOrPick(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
                <span className="dropzone-inner">
                  <UploadIcon size={18} />
                  <span>
                    {checkingUploadHash
                      ? lang === "zh"
                        ? "正在計算 SHA-512 指紋並向 Modrinth 反查..."
                        : "Computing SHA-512 & checking Modrinth..."
                      : uploadingZip
                        ? lang === "zh"
                          ? "正在串流上傳檔案至 GitHub Releases..."
                          : "Streaming file to GitHub Releases..."
                        : lang === "zh"
                          ? "點此選擇或拖拉 .zip 資源包或 .jar 模組到此（上限 95 MB 串流直傳）"
                          : "Click or drag & drop a .zip resource pack or .jar mod here (max 95 MB streaming upload)"}
                  </span>
                </span>
              </label>

              {uploadInspectError && (
                <div className="alert alert-danger" role="alert">
                  {uploadInspectError}
                </div>
              )}

              {/* File.slice() Instant Metadata Preview Card */}
              {uploadInspect && (
                <div className="upload-inspect-card">
                  {uploadInspect.iconDataUrl ? (
                    <img src={uploadInspect.iconDataUrl} alt="" className="upload-inspect-thumb" />
                  ) : (
                    <div className="upload-inspect-thumb" style={{ display: "grid", placeItems: "center" }}>
                      <PackageIcon size={20} />
                    </div>
                  )}
                  <div className="upload-inspect-body">
                    <div className="row-gap wrap-row">
                      <strong>{uploadInspect.name}</strong>
                      {uploadInspect.kind === "mod" && uploadInspect.version && (
                        <span className="version-tag">{uploadInspect.version}</span>
                      )}
                      <span className="badge badge-neutral">
                        {(uploadInspect.fileSize / (1024 * 1024)).toFixed(1)} MB
                      </span>
                      {uploadInspect.kind === "mod" && uploadInspect.mc1194Compat === "compatible" && (
                        <span className="badge badge-client">MC 1.19.4 ✓</span>
                      )}
                      {uploadInspect.kind === "resourcepack" && uploadInspect.isPackFormat13 && (
                        <span className="badge badge-client">pack_format 13 ✓</span>
                      )}
                    </div>
                    {uploadInspect.description && (
                      <p className="muted-sm line-clamp-2" style={{ margin: 0 }}>
                        {uploadInspect.description}
                      </p>
                    )}
                    {(uploadInspect.warningZh || uploadInspect.warningEn) && (
                      <div className="alert alert-warn" style={{ marginTop: "0.25rem", padding: "0.4rem 0.6rem" }}>
                        <AlertIcon size={14} className="alert-icon" />
                        <span>{lang === "zh" ? uploadInspect.warningZh : uploadInspect.warningEn}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* >95 MB Unified Limit Guide */}
              {uploadInspect?.exceedsDirectLimit && (
                <div className="upload-limit-guide" role="alert">
                  <strong>
                    {lang === "zh"
                      ? `檔案超過免費直傳上限（${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB）`
                      : `File exceeds free direct upload cap (${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB)`}
                  </strong>
                  <p style={{ margin: "0.3rem 0 0" }}>
                    {lang === "zh"
                      ? "已自動讀取並預填下方表單名稱與類型！此檔案超過網站免費直傳上限（95 MB），請貼上外部雲端分享連結並點擊下方「背景拉取並匯入（GitHub Actions）」（支援自動拉取：直連網址、GitHub Release、Google Drive 公開連結、Dropbox、Pixeldrain；百度網盤等需登入網盤需手動處理）。"
                      : "Metadata has been auto-filled into the External URL form below! Because this file exceeds the 95 MB free direct upload cap, paste an external cloud link below and click \"Background Import (GitHub Actions)\" (auto-fetch supports: Direct URL, GitHub Release, public Google Drive, Dropbox, Pixeldrain; login-walled drives like Baidu Netdisk require manual handling)."}
                  </p>
                </div>
              )}

              {/* Pre-upload SHA-512 & Name/Version Comparison Result Panel */}
              {pendingUploadCheck && (
                <div
                  className={`alert stack-sm ${
                    pendingUploadCheck.lookup.status === "local_newer"
                      ? "alert-warn"
                      : "alert-ok"
                  }`}
                  role="status"
                >
                  <div className="alert-title-row">
                    <AlertIcon size={16} className="alert-icon" />
                    <div className="min-w-0">
                      <strong>
                        {pendingUploadCheck.lookup.status === "local_newer"
                          ? lang === "zh"
                            ? "手上版本可能較新／Modrinth 未收錄，建議照常上傳"
                            : "Local version appears newer / not on Modrinth — recommended to upload as-is"
                          : lang === "zh"
                            ? "Modrinth 反查命中相容來源"
                            : "Matching Modrinth Project Found"}
                      </strong>
                      <p>
                        {lang === "zh"
                          ? pendingUploadCheck.lookup.messageZh
                          : pendingUploadCheck.lookup.messageEn}
                      </p>
                    </div>
                  </div>

                  <div className="muted-sm mono break-word">
                    {pendingUploadCheck.file.name} · SHA-512: {pendingUploadCheck.sha512.slice(0, 16)}…
                    {pendingUploadCheck.lookup.project && (
                      <>
                        {" · "}
                        <a
                          href={
                            pendingUploadCheck.lookup.recommendedVersion?.url ||
                            pendingUploadCheck.lookup.latestCompatibleVersion?.url ||
                            pendingUploadCheck.lookup.project.pageUrl
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="text-link"
                        >
                          <span>
                            {pendingUploadCheck.lookup.project.title}
                            {pendingUploadCheck.lookup.latestCompatibleVersion
                              ? ` (${pendingUploadCheck.lookup.latestCompatibleVersion.version_number})`
                              : ""}
                          </span>
                          <ExternalLinkIcon size={12} />
                        </a>
                      </>
                    )}
                  </div>

                  <div className="row-gap wrap-row">
                    {pendingUploadCheck.lookup.status === "local_newer" ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary btn-nowrap"
                          disabled={uploadingZip}
                          onClick={() =>
                            void uploadLocalFileToReleaseAndQueue(pendingUploadCheck.file, uploadInspect?.name)
                          }
                        >
                          <UploadIcon size={13} />
                          <span>{t.uploadAnywayBtn}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-nowrap"
                          disabled={uploadingZip}
                          onClick={() => setPendingUploadCheck(null)}
                        >
                          {t.cancel}
                        </button>
                      </>
                    ) : (
                      <>
                        {pendingUploadCheck.lookup.canSwitchToModrinth &&
                          pendingUploadCheck.lookup.recommendedVersion && (
                            <button
                              type="button"
                              className="btn btn-sm btn-success btn-nowrap"
                              disabled={uploadingZip}
                              onClick={handleUseModrinthFromUploadCheck}
                            >
                              <CheckIcon size={13} />
                              <span>{t.switchToModrinthBtn}</span>
                            </button>
                          )}
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          disabled={uploadingZip}
                          onClick={() =>
                            void uploadLocalFileToReleaseAndQueue(pendingUploadCheck.file, uploadInspect?.name)
                          }
                        >
                          <UploadIcon size={13} />
                          <span>{t.uploadAnywayBtn}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-nowrap"
                          disabled={uploadingZip}
                          onClick={() => setPendingUploadCheck(null)}
                        >
                          {t.cancel}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
                </div>
              </details>
            </div>

            {/* Tab 3: External URL & Large File Background Import */}
            <div
              role="tabpanel"
              aria-labelledby="add-tab-external"
              hidden={addTab !== "external"}
              className="stack-md"
            >
            <section className="card stack-sm">
              <h2 className="section-title">{t.externalUrlTitle}</h2>
              <p className="muted-sm" style={{ margin: 0 }}>
                {lang === "zh"
                  ? "支援自動背景拉取超大檔案（>95 MB）：直連網址、GitHub Release、Google Drive 公開連結、Dropbox、Pixeldrain（百度網盤等需登入網盤需手動處理）。"
                  : "Supports background auto-fetch for large files (>95 MB): Direct URL, GitHub Release, public Google Drive, Dropbox, Pixeldrain (login-walled drives require manual handling)."}
              </p>
              {(() => {
                const extDup = findDuplicateMatch(extName, extUrl);
                return extDup ? (
                  <div className="alert alert-warn alert-inline" role="status">
                    <AlertIcon size={14} />
                    <span>{extDup}</span>
                  </div>
                ) : null;
              })()}
              <form className="stack-sm" onSubmit={handleAddExternal}>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="ext-kind-select">{lang === "zh" ? "加入類型" : "Operation Type"}</label>
                    <select
                      id="ext-kind-select"
                      className="input"
                      value={extKind}
                      onChange={(e) => {
                        const v = e.target.value as typeof extKind;
                        setExtKind(v);
                        setExtOptional(v === "mod_client");
                      }}
                    >
                      <option value="rp_auto">{t.rpAuto} (.zip URL)</option>
                      <option value="rp_optional">{t.rpOptional} (.zip URL)</option>
                      <option value="mod_both">{lang === "zh" ? "外部直鏈模組（客戶端及伺服器端）" : "Direct Mod URL (Client & Server)"}</option>
                      <option value="mod_client">{lang === "zh" ? "外部直鏈模組（客戶端）" : "Direct Mod URL (Client)"}</option>
                      <option value="mod_server">{lang === "zh" ? "外部直鏈模組（伺服器端／免玩家下載）" : "Direct Mod URL (Server / No Client Download)"}</option>
                      <option value="curseforge">CurseForge Mod URL</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="ext-name-input">{lang === "zh" ? "顯示名稱（可留空自動產生）" : "Display Name (optional)"}</label>
                    <input
                      id="ext-name-input"
                      type="text"
                      className="input"
                      value={extName}
                      onChange={(e) => setExtName(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="ext-url-input">URL</label>
                  <input
                    id="ext-url-input"
                    type="url"
                    className="input"
                    value={extUrl}
                    onChange={(e) => setExtUrl(e.target.value)}
                    placeholder={
                      lang === "zh"
                        ? "https://drive.google.com/file/d/... 或 https://github.com/..."
                        : "https://drive.google.com/file/d/... or https://github.com/..."
                    }
                    required
                  />
                </div>
                {extKind === "mod_server" && <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>}
                {(extKind === "mod_client" ||
                  extKind === "mod_both" ||
                  extKind === "rp_auto" ||
                  extKind === "rp_optional") && (
                  <div className="optional-box stack-sm">
                    {extKind === "mod_both" && extOptional && (
                      <p className="muted-sm">{bothOptionalWarning(lang)}</p>
                    )}
                    <div className="field">
                      <label htmlFor="ext-install-mode">{t.installModeLabel}</label>
                      <select
                        id="ext-install-mode"
                        className="input"
                        value={extOptional ? "optional" : "required"}
                        onChange={(e) => setExtOptional(e.target.value === "optional")}
                      >
                        <option value="optional">{t.installModeOptional}</option>
                        <option value="required">{t.installModeRequired}</option>
                      </select>
                    </div>
                    {extOptional && (
                      <>
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={extOptDefault}
                            onChange={(e) => setExtOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={extOptDesc}
                          onChange={(e) => setExtOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </>
                    )}
                  </div>
                )}
                {isOwner && (
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={extDraftOwnerOnly}
                      onChange={(e) => setExtDraftOwnerOnly(e.target.checked)}
                    />
                    <span className="muted-sm">
                      {lang === "zh"
                        ? "暫存草稿時設為「僅 Owner 可見」"
                        : "Mark as Owner-only when saving as draft"}
                    </span>
                  </label>
                )}
                <div className="row-gap wrap-row">
                  <button type="submit" className="btn btn-primary btn-nowrap">
                    + {t.addToQueue}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-nowrap"
                    disabled={savingDraft || isOffline || (!extName.trim() && !extUrl.trim())}
                    onClick={() => void handleSaveExternalAsDraft()}
                  >
                    <PackageIcon size={14} />
                    <span>
                      {savingDraft
                        ? lang === "zh"
                          ? "暫存中..."
                          : "Saving..."
                        : lang === "zh"
                          ? "暫存為未決定草稿"
                          : "Save as Undecided Draft"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-nowrap"
                    disabled={importingExternal || isOffline}
                    onClick={() => void handleBackgroundImportExternal()}
                  >
                    <RocketIcon size={14} />
                    <span>
                      {importingExternal
                        ? lang === "zh"
                          ? "觸發背景拉取中..."
                          : "Triggering Import..."
                        : lang === "zh"
                          ? "背景拉取並匯入（GitHub Actions）"
                          : "Background Import (GitHub Actions)"}
                    </span>
                  </button>
                </div>
                {importWorkflowUrl && (
                  <div className="alert alert-ok">
                    <a href={importWorkflowUrl} target="_blank" rel="noreferrer" className="text-link">
                      <span>
                        {lang === "zh"
                          ? "已觸發背景拉取工作流，點此查看 GitHub Actions 進度"
                          : "Background import workflow triggered — view GitHub Actions run"}
                      </span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  </div>
                )}
              </form>
            </section>
            </div>
          </div>
        )}

        {/* 4. Existing Inventory + Check Mod Updates + Scan Custom Files */}
        {subTab === "manage" && (
          <div className="stack-md">
            <section className="card stack-sm">
              <div className="section-toolbar">
                <h2 className="section-title icon-heading">
                  <RefreshIcon size={16} />
                  <span>{t.checkUpdatesBtn}</span>
                </h2>
                <div className="row-gap wrap-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm btn-nowrap"
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdates}
                  >
                    {checkingUpdates ? t.checkingUpdates : t.checkUpdatesBtn}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm btn-nowrap"
                    onClick={() => void handleScanCustomFiles(false)}
                    disabled={scanningCustom}
                  >
                    <LinkSyncIcon size={13} />
                    <span>{scanningCustom ? t.scanningCustomFiles : t.scanCustomFilesBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm btn-nowrap"
                    onClick={() => void handleBackfillMissingDescriptions()}
                    disabled={backfillingDesc || isOffline || isPreviewing}
                  >
                    <SparklesIcon size={13} />
                    <span>
                      {backfillingDesc
                        ? lang === "zh"
                          ? "AI 補齊中…"
                          : "Backfilling…"
                        : lang === "zh"
                          ? "✨ 一鍵補齊缺少簡介"
                          : "✨ Auto-Fill Missing Descriptions"}
                    </span>
                  </button>
                </div>
              </div>
              <p className="muted-xs scan-custom-hint">{t.scanCustomFilesHint}</p>

              {updateItems.length > 0 && (
                <div className="update-list">
                  {updateItems.map((u) => (
                    <div key={u.path} className="update-row">
                      <div className="update-row-info">
                        <div className="row-gap wrap-row">
                          <strong>{u.name}</strong>
                          <span
                            className={`badge ${
                              u.side === "client" ? "badge-client" : u.side === "server" ? "badge-server" : "badge-both"
                            }`}
                          >
                            {u.side === "client" ? t.sideClient : u.side === "server" ? t.sideServerShort : t.sideBoth}
                          </span>
                        </div>
                        <div className="muted-sm mono break-word">
                          {u.currentVersionLabel} → {u.latestVersionNumber || "?"}
                        </div>
                        {isDevMode && (
                          <div className="dev-meta-line mono break-word">
                            {u.path} · side=&quot;{u.side}&quot;
                          </div>
                        )}
                      </div>
                      <div className="row-gap wrap-row">
                        {u.latestIsMtr4Risk && (
                          <span className="badge badge-danger">
                            <AlertIcon size={12} />
                            <span>{t.mtr4RiskBadge}</span>
                          </span>
                        )}
                        {u.hasSafeUpdate && u.safeUpdateVersionUrl ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-success btn-nowrap"
                            onClick={() =>
                              pushQueue([
                                {
                                  op: "modrinth_update",
                                  path: u.path,
                                  name: u.name,
                                  url: u.safeUpdateVersionUrl!,
                                  side: u.side,
                                  currentVersion: u.currentVersionLabel,
                                  newVersion: u.safeUpdateVersionNumber
                                }
                              ])
                            }
                          >
                            <ArrowUpIcon size={13} />
                            <span>
                              {t.safeUpdateAvailable} ({u.safeUpdateVersionNumber})
                            </span>
                          </button>
                        ) : u.hasAnyNewer && u.latestIsMtr4Risk ? (
                          <span className="badge badge-warn-subtle">{t.onlyMtr4Newer}</span>
                        ) : (
                          <span className="badge badge-neutral">
                            <CheckIcon size={12} />
                            <span>{t.upToDate}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Custom / External Files Modrinth Reverse-Lookup Results */}
              {customScannedOnce && (
                <div className="stack-sm custom-scan-section">
                  <hr className="divider" />
                  <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
                    <strong className="section-title-sm">
                      {lang === "zh"
                        ? `自訂檔案反查結果（共掃描 ${customTotalCount} 項，顯示 ${customFindings.length} 條提示）`
                        : `Custom File Scan Results (${customTotalCount} scanned, ${customFindings.length} alert(s))`}
                    </strong>
                  </div>

                  {customFindings.length === 0 ? (
                    <p className="muted-sm">
                      {lang === "zh"
                        ? "目前沒有未忽略的自訂檔案對應提示。"
                        : "No active Modrinth matches or alerts for custom files."}
                    </p>
                  ) : (
                    <div className="update-list">
                      {customFindings.map((f) => {
                        const isLocalNewer = f.lookup.status === "local_newer";
                        const targetVer = f.lookup.recommendedVersion || f.lookup.latestCompatibleVersion;
                        return (
                          <div
                            key={f.path}
                            className={`update-row ${isLocalNewer ? "custom-finding-warn" : ""}`}
                          >
                            <div className="update-row-info">
                              <div className="row-gap wrap-row">
                                <strong>{f.name}</strong>
                                <span className="badge badge-neutral">
                                  {f.kind === "mod" ? t.tabMods : t.tabRps}
                                </span>
                                <span className={`badge ${isLocalNewer ? "badge-warn-subtle" : "badge-both"}`}>
                                  {f.lookup.matchedBy === "sha512"
                                    ? "SHA-512"
                                    : lang === "zh"
                                      ? "名稱比對"
                                      : "Name Match"}
                                </span>
                                {targetVer?.isMtr4Risk && (
                                  <span className="badge badge-danger">
                                    <AlertIcon size={12} />
                                    <span>{t.mtr4RiskBadge}</span>
                                  </span>
                                )}
                              </div>
                              <p className="muted-sm" style={{ margin: "0.25rem 0 0" }}>
                                {lang === "zh" ? f.lookup.messageZh : f.lookup.messageEn}
                              </p>
                              {f.lookup.project && (
                                <div className="muted-sm" style={{ marginTop: "0.2rem" }}>
                                  <a
                                    href={targetVer?.url || f.lookup.project.pageUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-link"
                                  >
                                    <span>
                                      Modrinth: {f.lookup.project.title}
                                      {targetVer ? ` (${targetVer.version_number})` : ""}
                                    </span>
                                    <ExternalLinkIcon size={12} />
                                  </a>
                                </div>
                              )}
                              {isDevMode && (
                                <div className="dev-meta-line mono break-word">
                                  {f.path} · {f.filename}
                                  {f.hash ? ` · sha512=${f.hash.slice(0, 12)}…` : ""}
                                </div>
                              )}
                            </div>

                            <div className="row-gap wrap-row">
                              {!isLocalNewer && f.lookup.canSwitchToModrinth && targetVer && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-success btn-nowrap"
                                  onClick={() => handleSwitchCustomFindingToModrinth(f)}
                                >
                                  <CheckIcon size={13} />
                                  <span>{t.switchToModrinthBtn}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost btn-nowrap"
                                disabled={dismissBusyPath === f.path}
                                onClick={() => void handleDismissCustomFinding(f)}
                              >
                                {t.dismissAlertBtn}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible Cross-Device Dismissed Items List (Collapsed by default) */}
              <details className="dismissed-disclosure">
                <summary className="dismissed-summary">
                  <span>
                    {t.dismissedItemsLabel} ({dismissedScans.length})
                  </span>
                  <ChevronDownIcon size={15} className="details-chevron" />
                </summary>
                <div className="dismissed-body">
                  {dismissedScans.length === 0 ? (
                    <p className="muted-sm" style={{ margin: 0 }}>
                      {lang === "zh" ? "目前沒有已忽略的提示項目。" : "No dismissed items."}
                    </p>
                  ) : (
                    <div className="update-list">
                      {dismissedScans.map((rec) => (
                        <div key={rec.path} className="update-row">
                          <div className="update-row-info">
                            <div className="row-gap wrap-row">
                              <strong>{rec.name}</strong>
                              <span className="badge badge-neutral">
                                {rec.kind === "mod" ? t.tabMods : t.tabRps}
                              </span>
                            </div>
                            <div className="muted-sm mono break-word">
                              {rec.path} · {rec.dismissedBy} · {new Date(rec.dismissedAt).toLocaleString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary btn-nowrap"
                            disabled={dismissBusyPath === rec.path}
                            onClick={() => void handleRestoreDismissedScan(rec)}
                          >
                            {t.restoreAlertBtn}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            </section>

            <AdminVisibilityPanel
              mode="items_only"
              lang={lang}
              isOwner={isOwner}
              users={users}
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
              onEditDesc={(target) => openUnifiedEditor(target)}
              onEditOptional={(target) => openUnifiedEditor(target)}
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

        {/* 5. Review Player Suggestions */}
        {subTab === "review" && (
          <section className="card stack-md">
            <h2 className="section-title icon-heading">
              <InboxIcon size={17} />
              <span>
                {t.adminTabReview} ({pendingSuggestions.length})
              </span>
            </h2>
            {pendingSuggestions.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "目前沒有待審核嘅玩家建議。" : "No pending suggestions."}</p>
            ) : (
              <div className="board-list">
                {pendingSuggestions.map((s) => {
                  const isFeedback = s.type === "feedback";
                  const itemKey = s.id || String(s.issueNumber);
                  return (
                    <article key={itemKey} className="board-item">
                      <div className="board-item-head">
                        <div className="board-item-title-row">
                          <span className="badge badge-neutral">
                            {s.type === "mod"
                              ? t.typeNewMod
                              : s.type === "resourcepack"
                                ? t.typeNewRp
                                : s.type === "mod-update"
                                  ? t.typeModUpdate
                                  : t.typeFeedback}
                          </span>
                          {s.subType && <span className="badge badge-both">{s.subType}</span>}
                          {s.privateToAdmins && (
                            <span className="badge badge-warn-subtle">
                              {lang === "zh" ? "僅管理員可見" : "Admin Only"}
                            </span>
                          )}
                          {s.issueUrl ? (
                            <a href={s.issueUrl} target="_blank" rel="noreferrer" className="issue-link">
                              #{s.issueNumber} {s.targetName}
                            </a>
                          ) : (
                            <strong className="issue-link">{s.targetName}</strong>
                          )}
                          {s.upvotes > 0 && (
                            <span className="upvote-pill">
                              <ArrowUpIcon size={12} />
                              <span>+{s.upvotes}</span>
                            </span>
                          )}
                        </div>
                        <div className="submitter-mini">
                          <Avatar
                            name={s.submitterName}
                            color={s.submitterAvatarColor}
                            src={s.submitterAvatarUrl}
                            size={22}
                          />
                          <span>{s.submitterName}</span>
                        </div>
                      </div>
                      {s.targetUrl && (
                        <p className="board-meta">
                          <a href={s.targetUrl} target="_blank" rel="noreferrer" className="text-link">
                            <span>{s.targetUrl}</span>
                            <ExternalLinkIcon size={12} />
                          </a>
                        </p>
                      )}
                      {s.notes && <p className="board-notes">{s.notes}</p>}
                      {Array.isArray(s.kvAttachments) && s.kvAttachments.length > 0 && (
                        <div className="row-gap wrap-row">
                          {s.kvAttachments.map((att) => (
                            <a
                              key={att.id}
                              href={`/api/suggestions/attachments/${encodeURIComponent(att.id)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="badge badge-category text-link"
                            >
                              <span>{att.fileName}</span>
                              <ExternalLinkIcon size={11} />
                            </a>
                          ))}
                        </div>
                      )}
                      <div className="row-gap wrap-row">
                        {!isFeedback && (
                          <button
                            type="button"
                            className="btn btn-sm btn-success btn-nowrap"
                            onClick={() => handleApproveSuggestion(s, true)}
                          >
                            <CheckIcon size={13} />
                            <span>{lang === "zh" ? "批核並加入隊列" : "Approve & Queue"}</span>
                          </button>
                        )}
                        {!isFeedback && s.targetUrl && s.type !== "mod-update" && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary btn-nowrap"
                            disabled={importingExternal || isOffline}
                            onClick={() => void handleApproveAndBackgroundImport(s)}
                          >
                            <RocketIcon size={13} />
                            <span>
                              {lang === "zh"
                                ? "批准並背景拉取（GitHub Actions）"
                                : "Approve & Background Import (Actions)"}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          onClick={() => handleApproveSuggestion(s, false)}
                        >
                          <CheckIcon size={13} />
                          <span>
                            {isFeedback
                              ? lang === "zh"
                                ? "標記已處理"
                                : "Mark Resolved"
                              : lang === "zh"
                                ? "僅標記通過／已更新"
                                : "Mark Resolved Only"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger btn-nowrap"
                          onClick={() => {
                            setDeclineTarget(s);
                            setDeclineReason(DECLINE_PRESETS[0].bilingual);
                          }}
                        >
                          {lang === "zh" ? "拒絕（移入回收桶）" : "Decline (Move to Trash)"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* 7-Day Soft-Delete Trash Bin */}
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
                  : "Declined suggestions and their staging attachments are kept for 7 days before deletion. Restoring returns them to \"pending\" (never auto-published)."}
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
          </section>
        )}

        {/* 5b. Server Connection Settings & Site Content (Announcements / Map / FAQ / Launcher Statuses) */}
        {subTab === "server" && (() => {
          const isServerInfoDirty =
            srvAddress.trim() !== (serverInfo?.address ?? "").trim() ||
            srvBackupAddress.trim() !== (serverInfo?.backupAddress ?? "").trim() ||
            srvNoteZh.trim() !== (serverInfo?.noteZh ?? "").trim() ||
            srvNoteEn.trim() !== (serverInfo?.noteEn ?? "").trim() ||
            srvHelperUrl.trim() !== (serverInfo?.helperUrl ?? "").trim();
          return (
          <div className="stack-md">
          <section className={`card stack-md ${isServerInfoDirty ? "vis-admin-card-dirty" : ""}`}>
            <div className="section-toolbar">
              <div className="row-gap wrap-row">
                <h2 className="section-title icon-heading">
                  <ServerIcon size={17} />
                  <span>{lang === "zh" ? "伺服器連線設定 (Server IP)" : "Server Connection Settings"}</span>
                </h2>
                {isServerInfoDirty && (
                  <span className="badge badge-warn-subtle vis-dirty-badge">
                    {lang === "zh" ? "未儲存" : "Unsaved"}
                  </span>
                )}
              </div>
              {serverInfo?.updatedAt && (
                <span className="muted-sm">
                  {lang === "zh" ? "最後更新：" : "Last updated: "}
                  {new Date(serverInfo.updatedAt).toLocaleString(lang === "zh" ? "zh-HK" : "en-US")}
                  {serverInfo.updatedBy ? ` · ${serverInfo.updatedBy}` : ""}
                </span>
              )}
            </div>
            <p className="muted-sm">
              {lang === "zh"
                ? "此處設定僅會於後端嚴格開放予「已批核會員」與管理員查看；訪客與待批核帳號絕不會收到任何真實 IP 或輔助連結。每次儲存均會寫入操作審計紀錄並通知私人管理員 Discord。"
                : "Strictly restricted on the backend to approved members and staff. Guests and pending accounts never receive any real IP or helper URL. Every save is recorded in the immutable Audit Log and sent to the private admin Discord webhook."}
            </p>

            {!isOnline && (
              <div className="alert alert-warn" role="alert">
                <div className="alert-title-row">
                  <AlertIcon size={15} />
                  <strong>
                    {lang === "zh"
                      ? "目前處於離線狀態，暫不可儲存設定"
                      : "You are offline — saving is currently disabled"}
                  </strong>
                </div>
                <p>
                  {lang === "zh"
                    ? "請確認網絡連線恢復後再點擊儲存。"
                    : "Please reconnect to the internet before saving changes."}
                </p>
              </div>
            )}

            {srvError && (
              <div className="alert alert-danger" role="alert">
                {srvError}
              </div>
            )}

            <form className="stack-md" onSubmit={handleSaveServerInfo}>
              <label className="field">
                <span>
                  {lang === "zh"
                    ? "主連線位址（可留空；留空時首頁顯示「管理員尚未設定主連線位址」）"
                    : 'Primary Server Address (optional; leave blank to show "Server address has not been configured yet.")'}
                </span>
                <input
                  className="input mono"
                  type="text"
                  maxLength={200}
                  value={srvAddress}
                  onChange={(e) => setSrvAddress(e.target.value)}
                  placeholder="play.example.com"
                />
              </label>

              <label className="field">
                <span>
                  {lang === "zh"
                    ? "備用／動態位址含 Port（可選，留空時前端完全隱藏）"
                    : "Backup / Dynamic Address with Port (optional; hidden when empty)"}
                </span>
                <input
                  className="input mono"
                  type="text"
                  maxLength={200}
                  value={srvBackupAddress}
                  onChange={(e) => setSrvBackupAddress(e.target.value)}
                  placeholder="node.example.com:25565"
                />
              </label>

              <div className="two-col-grid">
                <label className="field">
                  <span>
                    {lang === "zh"
                      ? "中文連線備註／開服提示（可清空）"
                      : "Chinese Connection Note (optional, clear to hide)"}
                  </span>
                  <textarea
                    className="input"
                    rows={3}
                    maxLength={400}
                    value={srvNoteZh}
                    onChange={(e) => setSrvNoteZh(e.target.value)}
                    placeholder={
                      lang === "zh"
                        ? "伺服器按需開啟，如顯示離線請於 Discord 通知管理員開服"
                        : "Optional Traditional Chinese note shown in Chinese mode"
                    }
                  />
                </label>

                <label className="field">
                  <span>
                    {lang === "zh"
                      ? "英文連線備註／開服提示（可清空）"
                      : "English Connection Note (optional, clear to hide)"}
                  </span>
                  <textarea
                    className="input"
                    rows={3}
                    maxLength={400}
                    value={srvNoteEn}
                    onChange={(e) => setSrvNoteEn(e.target.value)}
                    placeholder="Server starts on demand. If offline, ping an admin on Discord."
                  />
                </label>
              </div>

              <label className="field">
                <span>
                  {lang === "zh"
                    ? "輔助開服／狀態連結（可選 https:// 網址，留空時前端完全隱藏）"
                    : "Optional Status / Start Helper URL (https://..., hidden when empty)"}
                </span>
                <input
                  className="input mono"
                  type="url"
                  maxLength={500}
                  value={srvHelperUrl}
                  onChange={(e) => setSrvHelperUrl(e.target.value)}
                  placeholder="https://..."
                />
              </label>

              <div className="row-gap wrap-row">
                <button
                  type="submit"
                  className="btn btn-primary btn-nowrap"
                  disabled={srvSaving || !isOnline || isPreviewing || !isServerInfoDirty}
                >
                  <CheckIcon size={14} />
                  <span>
                    {srvSaving
                      ? lang === "zh"
                        ? "儲存中..."
                        : "Saving..."
                      : !isOnline
                        ? lang === "zh"
                          ? "離線中（不可儲存）"
                          : "Offline (Cannot Save)"
                        : lang === "zh"
                          ? "儲存伺服器連線設定"
                          : "Save Server Connection"}
                  </span>
                </button>
              </div>
            </form>
          </section>

          <AdminSiteContentPanel
            lang={lang}
            config={config}
            isOffline={isOffline}
            isPreviewing={isPreviewing}
            onSaved={onRefreshAll}
            onDirtyChange={setSiteContentDirty}
            onToast={onToast}
          />
          </div>
          );
        })()}

        {/* 5c. Page & Section Visibility Settings */}
        {subTab === "visibility" && (
          <AdminVisibilityPanel
            mode="sections_only"
            onGoManageItems={() => setSubTab("manage")}
            onPreviewDraftVisibility={onPreviewDraftVisibility}
            lang={lang}
            isOwner={isOwner}
            users={users}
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
          <section className="card stack-md">
            <div className="section-toolbar">
              <h2 className="section-title icon-heading">
                <ListIcon size={17} />
                <span>
                  {lang === "zh" ? "操作審計紀錄 (Audit Log)" : "Admin Audit Log"} ({auditTotal})
                </span>
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-nowrap"
                disabled={auditLoading}
                onClick={() => loadAuditLogs(0, false)}
              >
                <RefreshIcon size={13} />
                <span>{t.refresh}</span>
              </button>
            </div>
            <p className="muted-sm">
              {lang === "zh"
                ? "所有管理員關鍵操作均自動寫入不可刪除紀錄，並即時推送私人 Discord 通知予主管理員。"
                : "All critical admin actions are recorded immutably and pushed to the private admin Discord webhook."}
            </p>
            {auditLoading && auditLogs.length === 0 ? (
              <p className="muted-note">{t.loading}</p>
            ) : auditLogs.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "暫無操作紀錄。" : "No audit logs recorded yet."}</p>
            ) : (
              <div className="board-list">
                {auditLogs.map((log) => (
                  <article key={log.id} className="board-item">
                    <div className="board-item-head">
                      <div className="board-item-title-row">
                        <span className={`badge ${log.actorRole === "owner" ? "badge-danger" : "badge-both"}`}>
                          {log.actorRole === "owner" ? (lang === "zh" ? "主管理員" : "Owner") : (lang === "zh" ? "管理員" : "Admin")}
                        </span>
                        <strong>{log.actorName}</strong>
                        <span className="muted-sm">{log.hkTime}</span>
                      </div>
                      {isDevMode && <span className="badge badge-neutral mono">{log.action}</span>}
                    </div>
                    <p className="board-notes">{lang === "zh" ? log.summaryZh : log.summaryEn}</p>
                    {isDevMode && log.details && (
                      <pre className="cmd-code mono" style={{ fontSize: "0.75rem", maxHeight: "180px", overflow: "auto" }}>
                        {JSON.stringify(log.details, null, 2)}
                      </pre>
                    )}
                  </article>
                ))}
                {auditHasMore && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={auditLoading}
                    onClick={() => loadAuditLogs(auditLogs.length, true)}
                  >
                    {auditLoading ? t.loadingMore : t.loadMoreBtn}
                  </button>
                )}
              </div>
            )}
          </section>
        )}
      </div>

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
                <button type="button" className="btn btn-xs btn-secondary btn-nowrap" onClick={undoQueueRemoval}>
                  <RefreshIcon size={12} />
                  <span>{lang === "zh" ? "撤銷移除" : "Undo"}</span>
                </button>
              )}
              {queue.length > 0 && (
                <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={clearQueueWithUndo}>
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
                  <span className="queue-label">{describeOp(op)}</span>
                  <button
                    type="button"
                    className="btn-icon-sm"
                    onClick={() => removeQueueAt(i)}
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
            onClick={handlePublishBatch}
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
            onClick={() => setMobileQueueOpen(true)}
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
            onClick={handlePublishBatch}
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
        onClose={() => setMobileQueueOpen(false)}
        closeLabel={t.close}
      >
        <div className="stack-md">
          <div className="row-gap wrap-row" style={{ justifyContent: "flex-end" }}>
            {queueUndoSnapshot && (
              <button type="button" className="btn btn-xs btn-secondary btn-nowrap" onClick={undoQueueRemoval}>
                <RefreshIcon size={12} />
                <span>{lang === "zh" ? "撤銷移除" : "Undo"}</span>
              </button>
            )}
            {queue.length > 0 && (
              <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={clearQueueWithUndo}>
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
                  <span className="queue-label">{describeOp(op)}</span>
                  <button
                    type="button"
                    className="btn-icon-sm"
                    onClick={() => removeQueueAt(i)}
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
            onClick={handlePublishBatch}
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
        onClose={() => setAternosResult(null)}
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
        onClose={() => setWhatsappModal(null)}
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
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setWhatsappModal(null)}>
                {t.close}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Decline Suggestion Modal */}
      <ModalDialog
        open={Boolean(declineTarget)}
        title={t.declineModalTitle}
        onClose={() => setDeclineTarget(null)}
        closeLabel={t.close}
      >
        {declineTarget && (
          <form className="stack-md" onSubmit={handleConfirmDecline}>
            <p>
              {declineTarget.issueNumber ? `#${declineTarget.issueNumber} ` : ""}
              <strong>{declineTarget.targetName}</strong>
            </p>
            <div className="preset-chips">
              {DECLINE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => setDeclineReason(p.bilingual)}
                >
                  {lang === "zh" ? p.zh : p.en}
                </button>
              ))}
            </div>
            <textarea
              className="input textarea"
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              required
            />
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-danger btn-nowrap" disabled={isOffline}>
                {t.confirmDecline}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setDeclineTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Reset Member Password Modal (Owner-only) */}
      <ModalDialog
        open={Boolean(resetTarget)}
        title={`${t.resetPwdBtn}: ${resetTarget?.displayName || ""}`}
        onClose={() => {
          setResetTarget(null);
          setResetPwd("");
          setResetMustChangePwd(false);
        }}
        closeLabel={t.close}
      >
        {resetTarget && (
          <form className="stack-md" onSubmit={handleResetPasswordSubmit}>
            <div className="field">
              <div className="row-between">
                <label htmlFor="reset-pwd-input">{t.passwordLabel}</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setResetPwd(generateStrongPassword(12))}
                >
                  {lang === "zh" ? "隨機產生高強度密碼" : "Generate Strong Password"}
                </button>
              </div>
              <input
                id="reset-pwd-input"
                type="text"
                autoComplete="new-password"
                minLength={6}
                className="input mono"
                value={resetPwd}
                onChange={(e) => setResetPwd(e.target.value)}
                required
              />
            </div>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={resetMustChangePwd}
                onChange={(e) => setResetMustChangePwd(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "要求下次登入更改密碼 (mustChangePassword)"
                  : "Require password change on next login (mustChangePassword)"}
              </span>
            </label>
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={isOffline}>
                {t.resetPwdBtn}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => {
                  setResetTarget(null);
                  setResetPwd("");
                  setResetMustChangePwd(false);
                }}
              >
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Owner-only: Direct Create Account Modal + One-Time Copy Credentials */}
      <ModalDialog
        open={isOwner && createUserOpen}
        title={lang === "zh" ? "直接建立帳號（主管理員專屬）" : "Create Account (Owner Only)"}
        onClose={() => {
          setCreateUserOpen(false);
          setCreatedCredentials(null);
          setCreatePassword("");
        }}
        closeLabel={t.close}
      >
        {createdCredentials ? (
          <div className="stack-md">
            <div className="alert alert-warn">
              <strong>
                {lang === "zh"
                  ? "帳號已建立！以下密碼僅顯示此一次，關閉視窗後系統不再明文顯示。"
                  : "Account created! The plaintext password is shown once only and will not be displayed again after closing."}
              </strong>
            </div>
            <div className="copy-box">
              <p className="mono" style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                {lang === "zh"
                  ? `帳號名稱：${createdCredentials.displayName}\n初始密碼：${createdCredentials.password}\n初始角色：${createdCredentials.roleLabel}`
                  : `Display Name: ${createdCredentials.displayName}\nPassword: ${createdCredentials.password}\nRole: ${createdCredentials.roleLabel}`}
              </p>
            </div>
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-primary btn-nowrap"
                onClick={async () => {
                  const text =
                    lang === "zh"
                      ? `JustinTse257MTR 網站登入資料\n帳號名稱：${createdCredentials.displayName}\n初始密碼：${createdCredentials.password}`
                      : `JustinTse257MTR Portal Login\nDisplay Name: ${createdCredentials.displayName}\nPassword: ${createdCredentials.password}`;
                  try {
                    await navigator.clipboard.writeText(text);
                    onToast(lang === "zh" ? "已一鍵複製帳密！" : "Copied credentials!", "ok");
                  } catch {
                    onToast(lang === "zh" ? "無法存取剪貼簿" : "Clipboard unavailable", "err");
                  }
                }}
              >
                <CopyIcon size={14} />
                <span>{lang === "zh" ? "一鍵複製帳密" : "Copy Credentials"}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => {
                  setCreatedCredentials(null);
                  setCreateUserOpen(false);
                }}
              >
                {t.close}
              </button>
            </div>
          </div>
        ) : (
          <form className="stack-md" onSubmit={handleCreateUserSubmit}>
            <div className="field">
              <label htmlFor="create-user-name">{t.displayNameLabel}</label>
              <input
                id="create-user-name"
                type="text"
                className="input"
                minLength={2}
                maxLength={20}
                value={createDisplayName}
                onChange={(e) => setCreateDisplayName(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <div className="row-between">
                <label htmlFor="create-user-pwd">{lang === "zh" ? "初始密碼" : "Initial Password"}</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setCreatePassword(generateStrongPassword(12))}
                >
                  {lang === "zh" ? "隨機產生高強度密碼" : "Generate Strong Password"}
                </button>
              </div>
              <input
                id="create-user-pwd"
                type="text"
                className="input mono"
                autoComplete="new-password"
                minLength={6}
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="create-user-role">{lang === "zh" ? "初始角色／狀態" : "Initial Role / Status"}</label>
              <select
                id="create-user-role"
                className="input"
                value={createInitialRole}
                onChange={(e) => setCreateInitialRole(e.target.value as "pending" | "approved" | "admin")}
              >
                <option value="approved">{lang === "zh" ? "已批核會員 (approved · 預設)" : "Approved Member (default)"}</option>
                <option value="pending">{lang === "zh" ? "待審核會員 (pending)" : "Pending Member"}</option>
                <option value="admin">{lang === "zh" ? "普通管理員 (admin)" : "Admin"}</option>
              </select>
            </div>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={createMustChangePwd}
                onChange={(e) => setCreateMustChangePwd(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "要求首次登入更改密碼 (mustChangePassword)"
                  : "Require password change on first login (mustChangePassword)"}
              </span>
            </label>

            {createUserError && (
              <div className="alert alert-danger" role="alert">
                {createUserError}
              </div>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={createUserBusy || isOffline}>
                {createUserBusy ? "..." : lang === "zh" ? "建立帳號" : "Create Account"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => setCreateUserOpen(false)}
              >
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Owner-only: Direct Edit Member Modal (reuses ProfileSettingsModal with mode="owner-edit", hides Sign Out) */}
      <ProfileSettingsModal
        open={isOwner && Boolean(ownerEditUser)}
        mode="owner-edit"
        lang={lang}
        user={ownerEditUser}
        isOffline={isOffline}
        onClose={() => setOwnerEditUser(null)}
        onUpdated={() => {
          loadUsers();
          onRefreshAll();
        }}
        onToast={onToast}
      />

      {/* Unified Full-Field Item Editor Modal (Bilingual Desc + AI Regenerate + Optional / unsup Prefix + RP Mode) */}
      <ModalDialog
        open={Boolean(editItemTarget)}
        title={lang === "zh" ? "編輯項目設定與簡介" : "Edit Item Settings & Description"}
        onClose={() => setEditItemTarget(null)}
        closeLabel={t.close}
      >
        {editItemTarget && (() => {
          const previewBase =
            optDesc.trim() ||
            (descZh.trim() && descEn.trim()
              ? `${descZh.trim()} / ${descEn.trim()}`
              : descZh.trim() || descEn.trim() || editItemTarget.name);
          const unsupPreview = optEnabled
            ? formatUnsupOptionDescription({
                kind: editItemTarget.kind,
                rpMode: editItemTarget.kind === "resourcepack" ? editRpMode : undefined,
                baseDescription: previewBase
              })
            : "";
          return (
          <form className="stack-md" onSubmit={handleSaveUnifiedEditor}>
            <div className="section-toolbar">
              <div className="min-w-0">
                <strong>{editItemTarget.name}</strong>
                {isDevMode && (
                  <div className="dev-meta-line mono break-word">
                    {editItemTarget.path} · {editItemTarget.filename}
                    {editItemTarget.side ? ` · side="${editItemTarget.side}"` : ""}
                  </div>
                )}
              </div>
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap"
                  onClick={() => void handleAiGenerateDescription(false)}
                  disabled={aiGenerating || isOffline}
                >
                  <SparklesIcon size={14} />
                  <span>{aiGenerating ? t.aiGenerating : t.aiGenerateBtn}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  onClick={() => void handleAiGenerateDescription(true)}
                  disabled={aiGenerating || isOffline}
                >
                  <RefreshIcon size={13} />
                  <span>{lang === "zh" ? "AI 重生" : "AI Regenerate"}</span>
                </button>
              </div>
            </div>

            {aiNotice && <div className="alert alert-ok">{aiNotice}</div>}

            <div className="field">
              <label htmlFor="edit-desc-zh">{t.descZhLabel}</label>
              <input
                id="edit-desc-zh"
                type="text"
                className="input"
                maxLength={200}
                value={descZh}
                onChange={(e) => setDescZh(e.target.value)}
                placeholder={lang === "zh" ? "留空則使用預設簡介" : "Leave empty for default summary"}
              />
            </div>

            <div className="field">
              <label htmlFor="edit-desc-en">{t.descEnLabel}</label>
              <input
                id="edit-desc-en"
                type="text"
                className="input"
                maxLength={200}
                value={descEn}
                onChange={(e) => setDescEn(e.target.value)}
                placeholder="Leave empty for default summary"
              />
            </div>

            {editItemTarget.kind === "resourcepack" && (
              <div className="field">
                <label htmlFor="edit-rp-mode">
                  {lang === "zh" ? "資源包套用模式（變更將加入待發佈隊列）" : "Resource Pack Mode (queued on change)"}
                </label>
                <select
                  id="edit-rp-mode"
                  className="input"
                  value={editRpMode}
                  onChange={(e) => setEditRpMode(e.target.value as "auto" | "optional")}
                >
                  <option value="auto">{t.rpAuto}</option>
                  <option value="optional">{t.rpOptional}</option>
                </select>
              </div>
            )}

            {editItemTarget.side === "server" ? (
              <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>
            ) : (
              <div className="optional-box stack-sm">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={optEnabled}
                    onChange={(e) => setOptEnabled(e.target.checked)}
                  />
                  <span>{t.optionalEnableLabel}</span>
                </label>
                {editItemTarget.side === "both" && optEnabled && (
                  <p className="muted-xs" style={{ margin: 0 }}>{bothOptionalWarning(lang)}</p>
                )}
                {optEnabled && (
                  <>
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={optDefault}
                        onChange={(e) => setOptDefault(e.target.checked)}
                      />
                      <span>{t.optionalDefaultLabel}</span>
                    </label>
                    <div className="field">
                      <label htmlFor="opt-mod-desc">{t.optionalDescLabel}</label>
                      <input
                        id="opt-mod-desc"
                        type="text"
                        className="input input-sm"
                        maxLength={200}
                        value={optDesc}
                        onChange={(e) => setOptDesc(e.target.value)}
                        placeholder={
                          lang === "zh"
                            ? "留空將自動套用上方雙語簡介並加上前綴"
                            : "Leave empty to use bilingual description with prefix"
                        }
                      />
                    </div>
                    {unsupPreview && (
                      <div className="unsup-preview-box">
                        <span className="muted-xs">
                          {lang === "zh" ? "更新器選項說明預覽：" : "Updater option preview:"}
                        </span>
                        <div className="mono muted-xs break-word">{unsupPreview}</div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={descSaving || isOffline}>
                {descSaving ? "..." : lang === "zh" ? "儲存設定與簡介" : "Save Settings & Description"}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setEditItemTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
          );
        })()}
      </ModalDialog>

      {/* Pre-Approval Tweak Modal: configure side / optional / RP mode & formal bilingual description */}
      <ModalDialog
        open={Boolean(approveTarget)}
        title={lang === "zh" ? "批核並設定參數" : "Approve & Configure Parameters"}
        onClose={() => setApproveTarget(null)}
        closeLabel={t.close}
      >
        {approveTarget && (
          <form className="stack-md" onSubmit={handleConfirmApprove}>
            <div>
              <strong>
                #{approveTarget.issueNumber} {approveTarget.targetName}
              </strong>
              {approveTarget.notes && (
                <p className="muted-sm" style={{ marginTop: "0.3rem" }}>
                  {lang === "zh" ? "玩家建議理由（僅供參考，不會覆蓋正式描述）：" : "Player note (reference only): "}
                  {approveTarget.notes}
                </p>
              )}
            </div>

            {approveTarget.type !== "resourcepack" ? (
              <>
                <div className="field">
                  <label htmlFor="approve-side">{lang === "zh" ? "模組安裝環境" : "Mod Environment"}</label>
                  <select
                    id="approve-side"
                    className="input"
                    value={approveSide}
                    onChange={(e) => {
                      const next = e.target.value as "both" | "client" | "server";
                      setApproveSide(next);
                      setApproveOptional(next === "client");
                    }}
                  >
                    <option value="both">{t.sideBoth}</option>
                    <option value="client">{t.sideClient}</option>
                    <option value="server">{t.sideServer}</option>
                  </select>
                </div>

                {approveTarget.type === "mod" && (
                  <>
                    {approveSide === "server" ? (
                      <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>
                    ) : (
                      <div className="field">
                        <label htmlFor="approve-install-mode">{t.installModeLabel}</label>
                        <select
                          id="approve-install-mode"
                          className="input"
                          value={approveOptional ? "optional" : "required"}
                          onChange={(e) => setApproveOptional(e.target.value === "optional")}
                        >
                          <option value="optional">{t.installModeOptional}</option>
                          <option value="required">{t.installModeRequired}</option>
                        </select>
                      </div>
                    )}
                    {approveSide !== "server" && approveOptional && (
                      <div className="optional-box stack-sm">
                        {approveSide === "both" && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={approveOptDefault}
                            onChange={(e) => setApproveOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={approveOptDesc}
                          onChange={(e) => setApproveOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="approve-rp-mode">{lang === "zh" ? "資源包套用模式" : "Resource Pack Mode"}</label>
                    <select
                      id="approve-rp-mode"
                      className="input"
                      value={approveRpMode}
                      onChange={(e) => setApproveRpMode(e.target.value as "auto" | "optional")}
                    >
                      <option value="auto">{t.rpAuto}</option>
                      <option value="optional">{t.rpOptional}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="approve-rp-opt">
                      {lang === "zh" ? "同步狀態（必定 / 可選）" : "Sync State (Required / Optional)"}
                    </label>
                    <select
                      id="approve-rp-opt"
                      className="input"
                      value={approveRpOptional ? "optional" : "required"}
                      onChange={(e) => setApproveRpOptional(e.target.value === "optional")}
                    >
                      <option value="required">{t.installModeRequired}</option>
                      <option value="optional">{t.installModeOptional}</option>
                    </select>
                  </div>
                </div>
                {approveRpOptional && (
                  <div className="optional-box stack-sm">
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={approveOptDefault}
                        onChange={(e) => setApproveOptDefault(e.target.checked)}
                      />
                      <span>{t.optionalDefaultLabel}</span>
                    </label>
                    <input
                      type="text"
                      className="input input-sm"
                      value={approveOptDesc}
                      onChange={(e) => setApproveOptDesc(e.target.value)}
                      placeholder={t.optionalDescLabel}
                      maxLength={200}
                    />
                  </div>
                )}
              </>
            )}

            <div className="stack-sm">
              <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
                <span className="muted-sm">
                  {lang === "zh"
                    ? "正式繁／英用途描述（可選項目若未自訂 unsup 說明會自動帶入）"
                    : "Formal bilingual description (fallback for unsup optional prompt)"}
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  disabled={approveAiLoading}
                  onClick={handleGenerateApproveDesc}
                >
                  {approveAiLoading
                    ? lang === "zh"
                      ? "AI 生成中..."
                      : "Generating..."
                    : lang === "zh"
                      ? "✨ AI 預填正式描述"
                      : "✨ AI Prefill Description"}
                </button>
              </div>
              <input
                type="text"
                className="input"
                placeholder={lang === "zh" ? "繁體中文正式用途描述（選填）" : "Traditional Chinese description (optional)"}
                value={approveDescZh}
                onChange={(e) => setApproveDescZh(e.target.value)}
                maxLength={200}
              />
              <input
                type="text"
                className="input"
                placeholder={lang === "zh" ? "English formal purpose description (optional)" : "English formal description (optional)"}
                value={approveDescEn}
                onChange={(e) => setApproveDescEn(e.target.value)}
                maxLength={200}
              />
            </div>

            {isOwner && approveTarget.type !== "mod-update" && (
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={approveDraftOwnerOnly}
                  onChange={(e) => setApproveDraftOwnerOnly(e.target.checked)}
                />
                <span className="muted-sm">
                  {lang === "zh"
                    ? "暫存為草稿時設為「僅 Owner 可見」"
                    : "Mark as Owner-only when saving as draft"}
                </span>
              </label>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={approveSubmitting || isOffline}>
                {approveSubmitting
                  ? "..."
                  : lang === "zh"
                    ? "確認批核並加入隊列"
                    : "Confirm Approve & Queue"}
              </button>
              {approveTarget.type !== "mod-update" && (
                <button
                  type="button"
                  className="btn btn-secondary btn-nowrap"
                  disabled={approveSubmitting || isOffline}
                  onClick={() => void handleSaveApproveAsDraft()}
                >
                  <PackageIcon size={14} />
                  <span>{lang === "zh" ? "暫存為未決定草稿" : "Save as Draft"}</span>
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setApproveTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
      {/* Permanent Trash Delete Second-Confirmation Modal */}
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
    </div>
  );
}
