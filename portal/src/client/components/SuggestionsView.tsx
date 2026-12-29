import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminRequestTarget,
  FeedbackAttachmentMeta,
  FeedbackSubType,
  Lang,
  ModrinthSearchHit,
  ModrinthVersionOption,
  PackInventory,
  PublicUser,
  SectionVisibilityState,
  SuggestionItem,
  SuggestionType
} from "../../shared/types";
import { api } from "../api";
import type { SuggestionPrefillRequest } from "../App";
import { getDict, MTR3_LOCKED_WARNING, SAFE_RESOURCE_SITES } from "../i18n";
import {
  inspectModJar,
  inspectResourcePackZip,
  MAX_DIRECT_UPLOAD_BYTES,
  type ModJarInspectSuccess,
  type ResourcePackZipInspectSuccess
} from "../zipInspect";
import { Avatar } from "./Avatar";
import {
  AlertIcon,
  ArrowUpIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  CopyIcon,
  ExternalLinkIcon,
  LockIcon,
  PackageIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  TrashIcon,
  UploadIcon
} from "./Icons";
import { TargetVersionField } from "./TargetVersionField";
import { VisibilityNoticeOverlay } from "./VisibilityNoticeOverlay";

interface SuggestionsViewProps {
  lang: Lang;
  user: PublicUser | null;
  pack: PackInventory | null;
  suggestions: SuggestionItem[];
  draftPolls?: import("../../shared/types").PublicDraftPoll[];
  visibility?: SectionVisibilityState;
  suggestionBoard?: import("../../shared/types").SuggestionBoardSettings;
  loading: boolean;
  isOffline?: boolean;
  isPreviewing?: boolean;
  prefill?: SuggestionPrefillRequest | null;
  onConsumePrefill?: () => void;
  onRefreshSuggestions: () => void;
  onRefreshPolls?: () => void;
  onOpenAuth: (tab: "login" | "register") => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onCopy: (text: string) => void;
}

const FEEDBACK_SUBTYPES: ReadonlyArray<{ id: FeedbackSubType; zh: string; en: string }> = [
  { id: "server_bug", zh: "伺服器問題", en: "Server Bug" },
  { id: "web_bug", zh: "網站問題", en: "Website Bug" },
  { id: "installer_bug", zh: "安裝腳本/更新器 Bug", en: "Installer & Updater Bug" },
  { id: "feature", zh: "功能建議", en: "Feature Request" },
  { id: "admin_request", zh: "申請成為管理員（伺服器／網站）", en: "Apply for Admin (Server / Web)" },
  { id: "other", zh: "其他", en: "Other" }
];

const ADMIN_TARGET_OPTIONS: ReadonlyArray<{ id: AdminRequestTarget; zh: string; en: string }> = [
  { id: "server_op", zh: "伺服器管理員", en: "Server Admin" },
  { id: "web_admin", zh: "網站管理員", en: "Web Admin" },
  { id: "both", zh: "兩者皆申請", en: "Both" }
];

const MTR3_WARN_SLUGS = new Set([
  "minecraft-transit-railway",
  "jcm",
  "the-tube",
  "station-decoration",
  "mtr-ante",
  "mtr-nte",
  "fangsu-mtr-addon",
  "reality-city-construction"
]);

function formatFileSizeMb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function stripLoginPrefixForPending(msg: string, lang: Lang): string {
  if (lang === "zh") {
    return msg
      .replace(/^請先登入並/, "")
      .replace(/^登入並/, "帳號")
      .replace(/需登入已獲批核/, "需待帳號獲批核");
  }
  return msg
    .replace(/^Sign in and\s+/i, "Once ")
    .replace(/^Sign in with an approved member account to\s+/i, "Wait for admin approval to ");
}

export function SuggestionsView({
  lang,
  user,
  pack,
  suggestions,
  draftPolls = [],
  visibility,
  suggestionBoard,
  loading,
  isOffline = false,
  isPreviewing = false,
  prefill,
  onConsumePrefill,
  onRefreshSuggestions,
  onRefreshPolls,
  onOpenAuth,
  onToast,
  onCopy
}: SuggestionsViewProps) {
  const t = getDict(lang);
  const [pollCommentInputs, setPollCommentInputs] = useState<Record<string, string>>({});
  const [pollBusyId, setPollBusyId] = useState<string | null>(null);

  const [reqType, setReqType] = useState<SuggestionType>("mod");
  const [mrQuery, setMrQuery] = useState("");
  const [rpOnly1194, setRpOnly1194] = useState(true);
  const [mrHits, setMrHits] = useState<ModrinthSearchHit[]>([]);
  const [mrTotalHits, setMrTotalHits] = useState(0);
  const [mrHasMore, setMrHasMore] = useState(false);
  const [mrSearched, setMrSearched] = useState(false);
  const [mrActiveQuery, setMrActiveQuery] = useState("");
  const [mrError, setMrError] = useState("");
  const [mrSearching, setMrSearching] = useState(false);
  const [mrLoadingMore, setMrLoadingMore] = useState(false);

  const [targetName, setTargetName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [selectedModPath, setSelectedModPath] = useState("");
  const [suggestedSide, setSuggestedSide] = useState<"both" | "client" | "server" | "unknown">("unknown");
  const [suggestedOptional, setSuggestedOptional] = useState(false);
  const [suggestedRpMode, setSuggestedRpMode] = useState<"admin" | "auto" | "optional">("admin");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Tab 4 (Feedback / Bug Report / Admin Application) state
  const [feedbackSubType, setFeedbackSubType] = useState<FeedbackSubType>("server_bug");
  const [adminTarget, setAdminTarget] = useState<AdminRequestTarget>("both");
  const [privateToAdmins, setPrivateToAdmins] = useState(false);
  const [fbAttachments, setFbAttachments] = useState<FeedbackAttachmentMeta[]>([]);
  const [uploadingFbAtt, setUploadingFbAtt] = useState(false);

  // Local .jar / .zip File.slice() inspection + 95 MB streaming staging upload
  const [inspectResult, setInspectResult] = useState<ModJarInspectSuccess | ResourcePackZipInspectSuccess | null>(
    null
  );
  const [inspectError, setInspectError] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadedAttachment, setUploadedAttachment] = useState<{
    assetId?: number;
    assetName: string;
    releaseTag: string;
    downloadUrl: string;
    remainingToday: number;
    limitPerDay: number;
  } | null>(null);

  // Standalone Target Version dropdown state (strictly cleared on project/input/tab/submit changes)
  const [hasSelectedProject, setHasSelectedProject] = useState(false);
  const [nonModrinthProject, setNonModrinthProject] = useState(false);
  const [versionOptions, setVersionOptions] = useState<ModrinthVersionOption[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState("");

  const verAbortRef = useRef<AbortController | null>(null);
  const verReqSeqRef = useRef(0);

  const [boardFilter, setBoardFilter] = useState<"all" | "mine">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "updated" | "declined">("all");

  useEffect(() => {
    return () => {
      verAbortRef.current?.abort();
    };
  }, []);

  // Apply external prefill (e.g. from LauncherGuideModal -> Tab 4 installer_bug + launcher name)
  useEffect(() => {
    if (!prefill) return;
    if (prefill.tab) setReqType(prefill.tab);
    if (prefill.subType) {
      setFeedbackSubType(prefill.subType);
      setPrivateToAdmins(prefill.subType === "admin_request");
    }
    if (prefill.targetName !== undefined) {
      setTargetName(prefill.targetName);
    }
    onConsumePrefill?.();
  }, [prefill, onConsumePrefill]);

  const allowSubmitRoles = suggestionBoard?.allowSubmitRoles || ["approved"];
  const canSubmit = Boolean(
    user &&
      (user.role === "owner" ||
        user.role === "admin" ||
        (user.status === "approved" && allowSubmitRoles.includes("approved")) ||
        (user.status === "pending" && allowSubmitRoles.includes("pending")))
  );
  const isPendingMember = Boolean(user && user.role === "member" && user.status === "pending");
  const blockedMessage =
    lang === "zh"
      ? suggestionBoard?.blockedMessageZh || t.suggestNeedLogin
      : suggestionBoard?.blockedMessageEn || t.suggestNeedLogin;
  const pendingBlockedMessage = stripLoginPrefixForPending(blockedMessage, lang);
  const blockedShowAuth = suggestionBoard ? suggestionBoard.blockedShowAuthButtons : true;

  const selectedMod = useMemo(() => {
    return (pack?.mods || []).find((m) => m.path === selectedModPath) || null;
  }, [pack, selectedModPath]);

  const showMtr3LockWarning = Boolean(
    reqType === "mod-update" && selectedMod && MTR3_WARN_SLUGS.has(selectedMod.slug)
  );

  const abortAndClearVersions = (resetSide = true) => {
    verAbortRef.current?.abort();
    verAbortRef.current = null;
    verReqSeqRef.current += 1;
    setHasSelectedProject(false);
    setNonModrinthProject(false);
    setVersionOptions([]);
    setSelectedVersionId("");
    setVersionsLoading(false);
    setVersionsError("");
    if (resetSide) {
      setSuggestedSide("unknown");
      setSuggestedOptional(false);
    }
  };

  const clearUploadState = () => {
    setInspectResult(null);
    setInspectError("");
    setUploadedAttachment(null);
  };

  const resetAllFormState = () => {
    abortAndClearVersions(true);
    clearUploadState();
    setTargetName("");
    setTargetUrl("");
    setSelectedModPath("");
    setSuggestedRpMode("admin");
    setNotes("");
  };

  const clearMrResults = () => {
    setMrHits([]);
    setMrTotalHits(0);
    setMrHasMore(false);
    setMrSearched(false);
    setMrActiveQuery("");
    setMrError("");
  };

  const loadProjectVersions = async (params: {
    projectIdOrSlug: string;
    type: "mod" | "resourcepack";
    only1194: boolean;
    slug?: string;
    currentVersionId?: string;
    fallbackUrl?: string;
  }) => {
    verAbortRef.current?.abort();
    const controller = new AbortController();
    verAbortRef.current = controller;
    const seq = ++verReqSeqRef.current;

    setHasSelectedProject(true);
    setNonModrinthProject(false);
    setVersionOptions([]);
    setSelectedVersionId("");
    setVersionsError("");
    setVersionsLoading(true);

    try {
      const res = await api.getModrinthVersions(
        params.projectIdOrSlug,
        params.type,
        params.only1194,
        params.slug,
        controller.signal
      );
      if (seq !== verReqSeqRef.current || controller.signal.aborted) return;

      const list = Array.isArray(res.versions) ? res.versions : [];
      setVersionOptions(list);

      const preferred =
        (params.currentVersionId
          ? list.find((v) => !v.isMtr4Risk && v.id !== params.currentVersionId)
          : undefined) ||
        list.find((v) => !v.isMtr4Risk) ||
        list[0];

      if (preferred) {
        setSelectedVersionId(preferred.id);
        setTargetUrl(preferred.url || preferred.pageUrl);
      } else if (params.fallbackUrl) {
        setTargetUrl(params.fallbackUrl);
      }
    } catch (err) {
      if (seq !== verReqSeqRef.current || controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Failed to load versions";
      setVersionsError(msg);
      setVersionOptions([]);
      setSelectedVersionId("");
    } finally {
      if (seq === verReqSeqRef.current) {
        setVersionsLoading(false);
      }
    }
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
    setMrSearching(true);
    setMrError("");
    try {
      const res = await api.searchModrinth({
        q,
        type: reqType === "resourcepack" ? "resourcepack" : "mod",
        only1194: reqType === "resourcepack" ? rpOnly1194 : true,
        limit: 15,
        offset: 0
      });
      setMrHits(res.hits);
      setMrTotalHits(res.total_hits);
      setMrHasMore(res.hasMore);
      setMrSearched(true);
      setMrActiveQuery(q);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Search failed";
      setMrError(msg);
      onToast(msg, "err");
    } finally {
      setMrSearching(false);
    }
  };

  const handleMrLoadMore = async () => {
    if (!mrActiveQuery || mrLoadingMore || !mrHasMore) return;
    setMrLoadingMore(true);
    setMrError("");
    try {
      const res = await api.searchModrinth({
        q: mrActiveQuery,
        type: reqType === "resourcepack" ? "resourcepack" : "mod",
        only1194: reqType === "resourcepack" ? rpOnly1194 : true,
        limit: 15,
        offset: mrHits.length
      });
      setMrHits((prev) => {
        const seen = new Set(prev.map((x) => x.projectId));
        return [...prev, ...res.hits.filter((x) => !seen.has(x.projectId))];
      });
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

  const applyHit = (hit: ModrinthSearchHit) => {
    // Strictly clear previous selection & abort any in-flight version query first
    abortAndClearVersions(true);
    clearUploadState();
    setTargetName(hit.title);
    setTargetUrl(hit.latestVersionUrl || hit.pageUrl);
    if (reqType === "mod") {
      if (hit.clientSide === "unsupported" && hit.serverSide !== "unsupported") {
        setSuggestedSide("server");
        setSuggestedOptional(false);
      } else if (hit.serverSide === "unsupported" && hit.clientSide !== "unsupported") {
        setSuggestedSide("client");
        setSuggestedOptional(true);
      } else if (hit.serverSide === "required" || hit.clientSide === "required") {
        setSuggestedSide("both");
        setSuggestedOptional(false);
      } else {
        setSuggestedSide("unknown");
        setSuggestedOptional(false);
      }
    }
    clearMrResults();

    void loadProjectVersions({
      projectIdOrSlug: hit.projectId,
      type: reqType === "resourcepack" ? "resourcepack" : "mod",
      only1194: reqType === "resourcepack" ? rpOnly1194 : true,
      slug: hit.slug,
      fallbackUrl: hit.latestVersionUrl || hit.pageUrl
    });
  };

  const handleSuggestionFilePick = async (file: File | null | undefined) => {
    if (!file || reqType === "mod-update") return;
    setInspectError("");
    setInspectResult(null);
    setUploadedAttachment(null);

    const inspected =
      reqType === "mod" ? await inspectModJar(file) : await inspectResourcePackZip(file);

    if (!inspected.ok) {
      const msg = lang === "zh" ? inspected.errorZh : inspected.errorEn;
      setInspectError(msg);
      onToast(msg, "err");
      return;
    }

    abortAndClearVersions(true);
    setInspectResult(inspected);
    setTargetName(inspected.name);

    if (inspected.kind === "mod") {
      if (inspected.environment === "client") {
        setSuggestedSide("client");
        setSuggestedOptional(true);
      } else if (inspected.environment === "server") {
        setSuggestedSide("server");
        setSuggestedOptional(false);
      } else if (inspected.environment === "*") {
        setSuggestedSide("both");
        setSuggestedOptional(false);
      }
      const autoNote = [
        inspected.version ? `v${inspected.version}` : "",
        inspected.description
      ]
        .filter(Boolean)
        .join(" — ");
      if (autoNote && !notes.trim()) {
        setNotes(autoNote.slice(0, 900));
      }
    } else if (inspected.description && !notes.trim()) {
      setNotes(inspected.description.slice(0, 900));
    }

    // Files > 95 MB: keep File.slice() auto-prefill, do NOT attempt direct upload
    if (inspected.exceedsDirectLimit) {
      setTargetUrl("");
      return;
    }

    setUploadingFile(true);
    try {
      const uploaded = await api.uploadSuggestionAttachment(file, inspected.kind);
      setUploadedAttachment({
        assetId: uploaded.assetId,
        assetName: uploaded.assetName,
        releaseTag: uploaded.releaseTag,
        downloadUrl: uploaded.downloadUrl,
        remainingToday: uploaded.remainingToday,
        limitPerDay: uploaded.limitPerDay
      });
      setTargetUrl(uploaded.downloadUrl);
      onToast(
        lang === "zh"
          ? `檔案已上傳至暫存區（今日剩餘 ${uploaded.remainingToday}/${uploaded.limitPerDay} 次）`
          : `File uploaded to staging (${uploaded.remainingToday}/${uploaded.limitPerDay} left today)`,
        "ok"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setInspectError(msg);
      onToast(msg, "err");
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSelectExistingMod = (modPath: string) => {
    abortAndClearVersions(true);
    clearUploadState();
    setSelectedModPath(modPath);
    setTargetUrl("");
    if (!modPath) return;

    const found = (pack?.mods || []).find((m) => m.path === modPath);
    if (!found) return;

    if (found.modrinthProjectId) {
      void loadProjectVersions({
        projectIdOrSlug: found.modrinthProjectId,
        type: "mod",
        only1194: true,
        slug: found.slug,
        currentVersionId: found.modrinthVersionId,
        fallbackUrl: found.sourceUrl
      });
    } else {
      setHasSelectedProject(true);
      setNonModrinthProject(true);
      setTargetUrl(found.sourceUrl || "");
    }
  };

  const handleManualTargetNameChange = (val: string) => {
    setTargetName(val);
    if (hasSelectedProject || versionOptions.length > 0 || suggestedSide !== "unknown") {
      abortAndClearVersions(true);
    }
  };

  const handleManualTargetUrlChange = (val: string) => {
    setTargetUrl(val);
    if (uploadedAttachment && val.trim() !== uploadedAttachment.downloadUrl) {
      setUploadedAttachment(null);
    }
    if (hasSelectedProject || versionOptions.length > 0 || suggestedSide !== "unknown") {
      abortAndClearVersions(true);
    }
  };

  const handleUploadFeedbackFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingFbAtt || isOffline) return;
    const remainingSlots = Math.max(0, 3 - fbAttachments.length);
    if (remainingSlots <= 0) {
      onToast(lang === "zh" ? "每次回報最多可附加 3 個檔案" : "Up to 3 attachments per report", "err");
      return;
    }
    const picked = Array.from(files).slice(0, remainingSlots);
    setUploadingFbAtt(true);
    try {
      for (const file of picked) {
        const res = await api.uploadFeedbackAttachment(file);
        setFbAttachments((prev) => [...prev, res.attachment]);
      }
      onToast(lang === "zh" ? "附件已上傳" : "Attachment uploaded", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Upload failed", "err");
    } finally {
      setUploadingFbAtt(false);
    }
  };

  const handleRemoveFeedbackAttachment = async (attId: string) => {
    setFbAttachments((prev) => prev.filter((a) => a.id !== attId));
    try {
      await api.deleteFeedbackAttachment(attId);
    } catch {
      // ignore if already removed
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      onToast(
        lang === "zh" ? "目前離線，建議提交已暫停" : "Currently offline — suggestion submission is paused",
        "err"
      );
      return;
    }

    let finalName = targetName.trim();
    let finalModFile: string | undefined;
    let finalCurVer: string | undefined;

    if (reqType === "mod-update") {
      if (!selectedMod) {
        onToast(lang === "zh" ? "請先選擇要更新嘅現有模組" : "Please select an existing mod", "err");
        return;
      }
      finalName = selectedMod.name;
      finalModFile = selectedMod.path;
      finalCurVer = selectedMod.versionLabel;
    } else if (!finalName) {
      onToast(
        reqType === "feedback"
          ? lang === "zh"
            ? "請輸入標題／問題摘要"
            : "Please enter a title or summary"
          : lang === "zh"
            ? "請輸入項目名稱或從 Modrinth 搜尋揀選"
            : "Please enter item name or pick from Modrinth",
        "err"
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitSuggestion({
        type: reqType,
        targetName: finalName,
        targetUrl: targetUrl.trim() || undefined,
        modFile: finalModFile,
        currentVersion: finalCurVer,
        suggestedSide: reqType === "mod" ? suggestedSide : undefined,
        suggestedOptional:
          reqType === "mod" && (suggestedSide === "client" || suggestedSide === "both") ? suggestedOptional : undefined,
        suggestedRpMode: reqType === "resourcepack" ? suggestedRpMode : undefined,
        notes: notes.trim() || undefined,
        attachmentAssetId: reqType === "feedback" ? undefined : uploadedAttachment?.assetId,
        attachmentAssetName: reqType === "feedback" ? undefined : uploadedAttachment?.assetName,
        attachmentReleaseTag: reqType === "feedback" ? undefined : uploadedAttachment?.releaseTag,
        ...(reqType === "feedback"
          ? {
              subType: feedbackSubType,
              adminTarget: feedbackSubType === "admin_request" ? adminTarget : undefined,
              privateToAdmins,
              attachmentIds: fbAttachments.map((a) => a.id)
            }
          : {})
      });
      if (res.deduplicated) {
        onToast(
          lang === "zh"
            ? `此模組已有更新申請，已為你於 #${res.issueNumber} 加上 +1！`
            : `Existing update request found — added your +1 to #${res.issueNumber}!`,
          "ok"
        );
      } else if (reqType === "feedback") {
        onToast(
          privateToAdmins
            ? lang === "zh"
              ? "已送出私密回報（僅管理員可見）！"
              : "Private report submitted (admins only)!"
            : lang === "zh"
              ? "已成功提交回報！"
              : "Report submitted!",
          "ok"
        );
      } else {
        onToast(
          lang === "zh" ? `已成功提交建議 #${res.issueNumber}！` : `Suggestion #${res.issueNumber} submitted!`,
          "ok"
        );
      }
      resetAllFormState();
      setFbAttachments([]);
      setPrivateToAdmins(feedbackSubType === "admin_request");
      clearMrResults();
      onRefreshSuggestions();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Submit failed", "err");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleSuggestions = useMemo(() => {
    return suggestions.filter((s) => {
      if (boardFilter === "mine" && user) {
        const isMine =
          s.submitterId === user.id ||
          s.submitterName.toLowerCase() === user.displayName.toLowerCase() ||
          s.upvoters.some((u) => u.toLowerCase() === user.displayName.toLowerCase());
        if (!isMine) return false;
      }
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      return true;
    });
  }, [suggestions, boardFilter, statusFilter, user]);

  const notifyAdminMsg = user
    ? lang === "zh"
      ? `我喺 JustinTse257MTR 伺服器網站申請咗帳號《${user.displayName}》，麻煩幫手批核！`
      : `I just registered an account "${user.displayName}" on the JustinTse257MTR Server portal, please approve!`
    : "";

  const statusBadge = (status: SuggestionItem["status"]) => {
    const labelMap = {
      pending: t.statusPending,
      approved: t.statusApproved,
      updated: t.statusUpdated,
      declined: t.statusDeclined
    };
    return (
      <span className={`status-badge status-${status}`}>
        <span className={`status-dot dot-${status}`} aria-hidden="true" />
        <span>{labelMap[status]}</span>
      </span>
    );
  };

  const typeLabel = (tp: SuggestionType) => {
    if (tp === "mod") return t.typeNewMod;
    if (tp === "resourcepack") return t.typeNewRp;
    if (tp === "feedback") return t.typeFeedback;
    return t.typeModUpdate;
  };

  const feedbackSubTypeLabel = (sub?: FeedbackSubType) => {
    const found = FEEDBACK_SUBTYPES.find((x) => x.id === sub);
    if (!found) return lang === "zh" ? "其他" : "Other";
    return lang === "zh" ? found.zh : found.en;
  };

  if (visibility && !visibility.visible) {
    if (visibility.displayMode === "hidden") {
      return null;
    }
    return (
      <section className="card">
        <VisibilityNoticeOverlay
          lang={lang}
          title={t.boardTitle}
          messageZh={visibility.messageZh}
          messageEn={visibility.messageEn}
          hideMessage={visibility.hideMessage}
          variant="board"
          action={
            !user && visibility.showAuthButtons ? (
              <div className="row-gap wrap-row" style={{ justifyContent: "center" }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary btn-nowrap"
                  disabled={isOffline || isPreviewing}
                  title={isPreviewing ? (lang === "zh" ? "預覽模式唯讀" : "Read-only in preview mode") : undefined}
                  onClick={() => onOpenAuth("login")}
                >
                  {t.authTabLogin}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap"
                  disabled={isOffline || isPreviewing}
                  title={isPreviewing ? (lang === "zh" ? "預覽模式唯讀" : "Read-only in preview mode") : undefined}
                  onClick={() => onOpenAuth("register")}
                >
                  {t.authTabRegister}
                </button>
                {isPreviewing && (
                  <span className="muted-xs">
                    {lang === "zh" ? "（預覽模式唯讀）" : "(Preview read-only)"}
                  </span>
                )}
              </div>
            ) : undefined
          }
        />
      </section>
    );
  }

  return (
    <div className="stack-lg">
      {/* Submission Form + Resource Sites (align-items: start avoids stretching compact cards) */}
      <div className="suggest-layout">
        <section className="card">
          <h2 className="section-title">{t.suggestSectionTitle}</h2>

          {!user ? (
            <div className="auth-gate">
              <p>{blockedMessage}</p>
              {blockedShowAuth && (
                <div className="row-gap wrap-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-nowrap"
                    disabled={isOffline || isPreviewing}
                    title={isPreviewing ? (lang === "zh" ? "預覽模式唯讀" : "Read-only in preview mode") : undefined}
                    onClick={() => onOpenAuth("login")}
                  >
                    {t.submitLogin}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-nowrap"
                    disabled={isOffline || isPreviewing}
                    title={isPreviewing ? (lang === "zh" ? "預覽模式唯讀" : "Read-only in preview mode") : undefined}
                    onClick={() => onOpenAuth("register")}
                  >
                    {t.memberRegisterTitle}
                  </button>
                  {isPreviewing && (
                    <span className="muted-xs">
                      {lang === "zh" ? "（預覽模式唯讀，登入／註冊已停用）" : "(Preview read-only — auth disabled)"}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : !canSubmit ? (
            isPendingMember ? (
              <div className="pending-compact-card" role="status">
                <div className="pending-compact-head">
                  <ClockIcon size={18} />
                  <strong>{t.pendingBannerTitle}</strong>
                </div>
                <p className="pending-compact-desc">{pendingBlockedMessage}</p>
                <div className="pending-compact-copy">
                  <code className="copy-preview">{notifyAdminMsg}</code>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary btn-nowrap"
                    onClick={() => onCopy(notifyAdminMsg)}
                  >
                    <CopyIcon size={13} />
                    <span>{t.copyNotifyAdmin}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="auth-gate">
                <p>{blockedMessage}</p>
              </div>
            )
          ) : (
            <div className="stack-md">
              <div className="submitter-pill">
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor}
                  initials={user.initials}
                  src={user.avatarDataUrl}
                  size={24}
                />
                <span>
                  {lang === "zh" ? "以會員身分提交：" : "Submitting as: "}
                  <strong>{user.displayName}</strong>
                </span>
              </div>

              {/* 4 Request Tabs */}
              <div className="seg-control seg-4" role="tablist" aria-label="Suggestion Type">
                {(["mod", "resourcepack", "mod-update", "feedback"] as SuggestionType[]).map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    role="tab"
                    aria-selected={reqType === tp}
                    className={`seg-btn ${reqType === tp ? "active" : ""}`}
                    onClick={() => {
                      if (tp === reqType) return;
                      setReqType(tp);
                      clearMrResults();
                      resetAllFormState();
                    }}
                  >
                    {typeLabel(tp)}
                  </button>
                ))}
              </div>

              {/* Built-in Modrinth Search (clean single-layer container, no redundant double border) */}
              {(reqType === "mod" || reqType === "resourcepack") && (
                <div className="search-box-flat">
                  <form className="search-row" onSubmit={handleMrSearch}>
                    <div className="search-input-wrap">
                      <input
                        type="text"
                        className="input search-input-with-clear"
                        value={mrQuery}
                        onChange={(e) => handleMrQueryChange(e.target.value)}
                        placeholder={
                          reqType === "mod" ? t.modrinthSearchPlaceholder : t.modrinthRpSearchPlaceholder
                        }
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
                    {reqType === "resourcepack" && (
                      <label className="toggle-pill">
                        <input
                          type="checkbox"
                          checked={rpOnly1194}
                          onChange={(e) => {
                            setRpOnly1194(e.target.checked);
                            clearMrResults();
                            abortAndClearVersions(true);
                          }}
                        />
                        <span>{rpOnly1194 ? t.only1194Toggle : t.allVersionsToggle}</span>
                      </label>
                    )}
                    <button type="submit" className="btn btn-secondary btn-nowrap" disabled={mrSearching || isOffline}>
                      <SearchIcon size={14} />
                      <span>{mrSearching ? "..." : t.searchBtn}</span>
                    </button>
                  </form>

                  {mrError && (
                    <div className="alert alert-danger" role="alert">
                      {mrError}
                    </div>
                  )}

                  {mrHits.length > 0 ? (
                    <div className="mr-results">
                      {mrHits.map((h) => (
                        <div key={h.projectId} className="mr-hit">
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
                              <strong>{h.title}</strong>
                              {h.latestVersionNumber && (
                                <span className="version-tag">{h.latestVersionNumber}</span>
                              )}
                              {h.mtr4Risk && (
                                <span className="badge badge-danger">
                                  <AlertIcon size={12} />
                                  <span>{t.mtr4RiskBadge}</span>
                                </span>
                              )}
                            </div>
                            <p className="muted-sm line-clamp-2">{h.description}</p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary btn-nowrap"
                            onClick={() => applyHit(h)}
                          >
                            {t.selectFromSearch}
                          </button>
                        </div>
                      ))}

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
                  ) : mrSearched && !mrSearching && !mrError ? (
                    <p className="muted-sm">{t.noSearchResults}</p>
                  ) : null}
                </div>
              )}

              {/* Local File Upload (New Mod .jar & New Resource Pack .zip) */}
              {(reqType === "mod" || reqType === "resourcepack") && (
                <div className="stack-sm">
                  <label className="dropzone">
                    <input
                      type="file"
                      className="sr-only"
                      disabled={uploadingFile || isOffline}
                      onChange={(e) => {
                        void handleSuggestionFilePick(e.target.files?.[0]);
                        e.currentTarget.value = "";
                      }}
                    />
                    <span className="dropzone-inner">
                      <UploadIcon size={16} />
                      <span>
                        {uploadingFile
                          ? lang === "zh"
                            ? "正在上傳檔案..."
                            : "Uploading file..."
                          : reqType === "mod"
                            ? lang === "zh"
                              ? "或選擇本地 .jar 模組檔（自動讀取資訊，上限 95 MB／每日 5 次）"
                              : "Or attach a local .jar mod (auto-inspects metadata, max 95 MB / 5 per day)"
                            : lang === "zh"
                              ? "或選擇本地 .zip 資源包（自動讀取資訊與縮圖，上限 95 MB／每日 5 次）"
                              : "Or attach a local .zip resource pack (auto-inspects metadata & icon, max 95 MB / 5 per day)"}
                      </span>
                    </span>
                  </label>

                  {inspectError && (
                    <div className="alert alert-danger" role="alert">
                      {inspectError}
                    </div>
                  )}

                  {inspectResult && (
                    <div className="upload-inspect-card">
                      {inspectResult.iconDataUrl ? (
                        <img src={inspectResult.iconDataUrl} alt="" className="upload-inspect-thumb" />
                      ) : (
                        <div className="upload-inspect-thumb" style={{ display: "grid", placeItems: "center" }}>
                          <PackageIcon size={20} />
                        </div>
                      )}
                      <div className="upload-inspect-body">
                        <div className="row-gap wrap-row">
                          <strong>{inspectResult.name}</strong>
                          {inspectResult.kind === "mod" && inspectResult.version && (
                            <span className="version-tag">{inspectResult.version}</span>
                          )}
                          <span className="badge badge-neutral">{formatFileSizeMb(inspectResult.fileSize)}</span>
                          {inspectResult.kind === "mod" && inspectResult.mc1194Compat === "compatible" && (
                            <span className="badge badge-client">MC 1.19.4 ✓</span>
                          )}
                          {inspectResult.kind === "resourcepack" && inspectResult.isPackFormat13 && (
                            <span className="badge badge-client">pack_format 13 ✓</span>
                          )}
                        </div>
                        {inspectResult.description && (
                          <p className="muted-sm line-clamp-2" style={{ margin: 0 }}>
                            {inspectResult.description}
                          </p>
                        )}
                        {(inspectResult.warningZh || inspectResult.warningEn) && (
                          <div className="alert alert-warn" style={{ marginTop: "0.25rem", padding: "0.4rem 0.6rem" }}>
                            <AlertIcon size={14} className="alert-icon" />
                            <span>{lang === "zh" ? inspectResult.warningZh : inspectResult.warningEn}</span>
                          </div>
                        )}
                        {uploadedAttachment && (
                          <div className="muted-sm" style={{ color: "#15803d", fontWeight: 600 }}>
                            <CheckIcon size={13} />{" "}
                            {lang === "zh"
                              ? `已上傳暫存附件（今日剩餘 ${uploadedAttachment.remainingToday}/${uploadedAttachment.limitPerDay} 次）`
                              : `Uploaded to staging (${uploadedAttachment.remainingToday}/${uploadedAttachment.limitPerDay} left today)`}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {inspectResult?.exceedsDirectLimit && (
                    <div className="upload-limit-guide" role="alert">
                      <strong>
                        {lang === "zh"
                          ? `檔案大小 ${formatFileSizeMb(inspectResult.fileSize)} 超過免費直傳上限（${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB）`
                          : `File size (${formatFileSizeMb(inspectResult.fileSize)}) exceeds direct upload cap (${Math.round(MAX_DIRECT_UPLOAD_BYTES / (1024 * 1024))} MB)`}
                      </strong>
                      <p style={{ margin: "0.3rem 0 0" }}>
                        {lang === "zh"
                          ? "已自動預填名稱與簡介！此檔案超過 95 MB 直傳上限，請於下方「來源連結」貼上外部雲端分享連結（支援直連、Google Drive 公開連結、Dropbox、Pixeldrain）。"
                          : "Name & description have been auto-filled! Because this file exceeds the 95 MB upload cap, paste an external cloud share link below (direct URL, public Google Drive, Dropbox, Pixeldrain)."}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Submission Form */}
              <form className="stack-sm" onSubmit={handleSubmit}>
                {reqType === "feedback" ? (
                  <>
                    <div className="field">
                      <label htmlFor="feedback-subtype-select">
                        {lang === "zh" ? "回報／建議類型" : "Category"}
                      </label>
                      <select
                        id="feedback-subtype-select"
                        className="input"
                        value={feedbackSubType}
                        onChange={(e) => {
                          const next = e.target.value as FeedbackSubType;
                          setFeedbackSubType(next);
                          if (next === "admin_request") {
                            setPrivateToAdmins(true);
                          }
                        }}
                      >
                        {FEEDBACK_SUBTYPES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {lang === "zh" ? st.zh : st.en}
                          </option>
                        ))}
                      </select>
                    </div>

                    {feedbackSubType === "admin_request" && (
                      <div className="field">
                        <label htmlFor="feedback-admin-target">
                          {lang === "zh" ? "申請管理範圍" : "Target Role"}
                        </label>
                        <select
                          id="feedback-admin-target"
                          className="input"
                          value={adminTarget}
                          onChange={(e) => setAdminTarget(e.target.value as AdminRequestTarget)}
                        >
                          {ADMIN_TARGET_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {lang === "zh" ? opt.zh : opt.en}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="field">
                      <label htmlFor="suggest-target-name">
                        {lang === "zh" ? "標題／簡短摘要" : "Title / Summary"}
                      </label>
                      <input
                        id="suggest-target-name"
                        type="text"
                        className="input"
                        value={targetName}
                        onChange={(e) => setTargetName(e.target.value)}
                        maxLength={140}
                        placeholder={
                          lang === "zh"
                            ? "例如：啟動器安裝失敗、某功能建議或申請理由..."
                            : "e.g. Launcher setup issue, feature idea, or application summary..."
                        }
                        required
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="suggest-notes">
                        {lang === "zh" ? "詳細說明（步驟、重現方式或申請簡介）" : "Details (steps, context, or background)"}
                      </label>
                      <textarea
                        id="suggest-notes"
                        className="input textarea"
                        rows={4}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        maxLength={1500}
                      />
                    </div>

                    {/* Multi-file attachments (up to 3 files) */}
                    <div className="field">
                      <label>{lang === "zh" ? "上傳附件（選填，最多 3 個檔案）" : "Upload Attachments (optional, up to 3 files)"}</label>
                      <label className="dropzone">
                        <input
                          type="file"
                          multiple
                          className="sr-only"
                          disabled={uploadingFbAtt || isOffline || fbAttachments.length >= 3}
                          onChange={(e) => {
                            void handleUploadFeedbackFiles(e.target.files);
                            e.currentTarget.value = "";
                          }}
                        />
                        <span className="dropzone-inner">
                          <UploadIcon size={15} />
                          <span>
                            {uploadingFbAtt
                              ? lang === "zh"
                                ? "正在上傳附件..."
                                : "Uploading attachments..."
                              : lang === "zh"
                                ? "點擊或拖拉上傳截圖（.webp ≤5MB）、日誌或影片（.log/.txt/.pdf/.zip/.mp4/.webm/.mov ≤15MB）"
                                : "Attach screenshots (.webp ≤5MB), logs, or clips (.log/.txt/.pdf/.zip/.mp4/.webm/.mov ≤15MB)"}
                          </span>
                        </span>
                      </label>
                      {fbAttachments.length > 0 && (
                        <ul className="fb-att-list">
                          {fbAttachments.map((att) => (
                            <li key={att.id} className="fb-att-item">
                              <span className="fb-att-name">
                                {att.fileName} ({formatFileSizeMb(att.sizeBytes)})
                              </span>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost btn-danger-text"
                                onClick={() => void handleRemoveFeedbackAttachment(att.id)}
                                aria-label={lang === "zh" ? "移除附件" : "Remove attachment"}
                              >
                                <TrashIcon size={12} />
                                <span>{lang === "zh" ? "移除" : "Remove"}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={privateToAdmins}
                        onChange={(e) => setPrivateToAdmins(e.target.checked)}
                      />
                      <span>
                        {lang === "zh"
                          ? "僅管理員可見（不公開顯示）"
                          : "Visible to admins only (private)"}
                      </span>
                    </label>
                  </>
                ) : (
                  <>
                    {reqType === "mod-update" ? (
                      <div className="field">
                        <label htmlFor="existing-mod-select">{t.selectExistingMod}</label>
                        <select
                          id="existing-mod-select"
                          className="input"
                          value={selectedModPath}
                          onChange={(e) => handleSelectExistingMod(e.target.value)}
                          required
                        >
                          <option value="">
                            {lang === "zh" ? "-- 請選擇伺服器現有模組 --" : "-- Select an existing server mod --"}
                          </option>
                          {(pack?.mods || []).map((m) => (
                            <option key={m.path} value={m.path}>
                              {m.name} ({t.currentLockedVer}: {m.versionLabel})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="field">
                        <label htmlFor="suggest-target-name">{t.targetNameLabel}</label>
                        <input
                          id="suggest-target-name"
                          type="text"
                          className="input"
                          value={targetName}
                          onChange={(e) => handleManualTargetNameChange(e.target.value)}
                          maxLength={140}
                          required
                        />
                      </div>
                    )}

                    {showMtr3LockWarning && (
                      <div className="alert alert-danger alert-inline" role="alert">
                        <AlertIcon size={16} className="alert-icon" />
                        <span>{MTR3_LOCKED_WARNING[lang]}</span>
                      </div>
                    )}

                    {/* Standalone Target Version Field */}
                    <TargetVersionField
                      id="suggest-target-version"
                      lang={lang}
                      hasSelection={hasSelectedProject}
                      nonModrinth={nonModrinthProject}
                      loading={versionsLoading}
                      error={versionsError}
                      versions={versionOptions}
                      selectedVersionId={selectedVersionId}
                      currentVersionId={reqType === "mod-update" ? selectedMod?.modrinthVersionId : undefined}
                      onSelectVersion={(v) => {
                        setSelectedVersionId(v.id);
                        setTargetUrl(v.url || v.pageUrl);
                      }}
                    />

                    <div className="field">
                      <label htmlFor="suggest-target-url">{t.targetUrlLabel}</label>
                      <input
                        id="suggest-target-url"
                        type="url"
                        className="input"
                        value={targetUrl}
                        onChange={(e) => handleManualTargetUrlChange(e.target.value)}
                        placeholder="https://modrinth.com/..."
                      />
                    </div>

                    {reqType === "mod" && (
                      <div className="field">
                        <label htmlFor="suggest-side-select">
                          {lang === "zh" ? "安裝環境" : "Environment"}
                        </label>
                        <select
                          id="suggest-side-select"
                          className="input"
                          value={suggestedSide}
                          onChange={(e) => {
                            const next = e.target.value as "both" | "client" | "server" | "unknown";
                            setSuggestedSide(next);
                            setSuggestedOptional(next === "client");
                          }}
                        >
                          <option value="unknown">
                            {lang === "zh" ? "待管理員確認（不確定）" : "Pending admin verification (Unsure)"}
                          </option>
                          <option value="both">{t.sideBoth}</option>
                          <option value="client">{t.sideClient}</option>
                          <option value="server">{t.sideServer}</option>
                        </select>
                        {suggestedSide === "server" ? (
                          <div className="alert alert-info">
                            <strong>
                              {lang === "zh"
                                ? "伺服器端模組（免玩家下載；同步時自動跳過，不設必裝／可選）"
                                : "Server mod (skipped automatically on sync; not required/optional for players)"}
                            </strong>
                          </div>
                        ) : suggestedSide === "client" || suggestedSide === "both" ? (
                          <div className="stack-sm">
                            <span className={`badge ${suggestedSide === "client" ? "badge-client" : "badge-both"}`}>
                              {suggestedSide === "client" ? t.sideClient : t.sideBoth}
                            </span>
                            <label htmlFor="suggest-install-mode" className="muted-sm">
                              {t.installModeLabel}
                            </label>
                            <select
                              id="suggest-install-mode"
                              className="input"
                              value={suggestedOptional ? "optional" : "required"}
                              onChange={(e) => setSuggestedOptional(e.target.value === "optional")}
                            >
                              <option value="required">{t.installModeRequired}</option>
                              <option value="optional">{t.installModeOptional}</option>
                            </select>
                          </div>
                        ) : (
                          <span className="muted-sm">
                            {lang === "zh"
                              ? "從上方 Modrinth 搜尋選取或上傳 .jar 將自動判定「客戶端及伺服器端／客戶端／伺服器端」，亦可手動選擇。"
                              : "Selecting from Modrinth or uploading a .jar auto-detects Client & Server / Client / Server, or choose manually."}
                          </span>
                        )}
                      </div>
                    )}

                    {reqType === "resourcepack" && (
                      <div className="field">
                        <label htmlFor="suggest-rp-mode">
                          {lang === "zh" ? "建議資源包套用方式" : "Suggested Resource Pack Mode"}
                        </label>
                        <select
                          id="suggest-rp-mode"
                          className="input"
                          value={suggestedRpMode}
                          onChange={(e) => setSuggestedRpMode(e.target.value as "admin" | "auto" | "optional")}
                        >
                          <option value="admin">{lang === "zh" ? "由管理員決定" : "Decided by Admin"}</option>
                          <option value="auto">{t.rpAuto}</option>
                          <option value="optional">{t.rpOptional}</option>
                        </select>
                      </div>
                    )}

                    <div className="field">
                      <label htmlFor="suggest-notes">{t.notesLabel}</label>
                      <textarea
                        id="suggest-notes"
                        className="input textarea"
                        rows={3}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        maxLength={1000}
                      />
                    </div>
                  </>
                )}

                <button type="submit" className="btn btn-primary" disabled={submitting || isOffline || uploadingFbAtt}>
                  {submitting ? t.submitting : t.submitSuggestionBtn}
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Safe Resource Sites Sidebar */}
        <aside className="card safe-sites-card">
          <h3 className="section-title-sm icon-heading">
            <ShieldIcon size={16} />
            <span>{t.safeSitesTitle}</span>
          </h3>
          <div className="safe-sites-list">
            {SAFE_RESOURCE_SITES.map((s) =>
              s.subLinks && s.subLinks.length > 0 ? (
                <div key={s.name} className="safe-site-group">
                  <div className="safe-site-group-head">
                    <strong>{s.name}</strong>
                    <span className="muted-sm">{lang === "zh" ? s.tagZh : s.tagEn}</span>
                  </div>
                  <div className="safe-site-sublinks">
                    {s.subLinks.map((sub) => (
                      <a
                        key={sub.url}
                        href={sub.url}
                        target="_blank"
                        rel="noreferrer"
                        className="safe-site-sublink"
                      >
                        <span>{lang === "zh" ? sub.labelZh : sub.labelEn}</span>
                        <ExternalLinkIcon size={12} />
                      </a>
                    ))}
                  </div>
                </div>
              ) : (
                <a key={s.name} href={s.url} target="_blank" rel="noreferrer" className="safe-site-item">
                  <div>
                    <strong>{s.name}</strong>
                    <span className="muted-sm">{lang === "zh" ? s.tagZh : s.tagEn}</span>
                  </div>
                  <ExternalLinkIcon size={14} />
                </a>
              )
            )}
          </div>
          <p className="compat-tip">
            <AlertIcon size={14} className="compat-icon" />
            <span>{t.safeSitesTip}</span>
          </p>
        </aside>
      </div>

      {/* Official Draft Feedback Polls (isolated in KV, never written to GitHub / Packwiz) */}
      {draftPolls.length > 0 && (
        <section className="card stack-md" aria-labelledby="official-polls-heading">
          <div className="section-toolbar">
            <h2 id="official-polls-heading" className="section-title">
              {lang === "zh" ? "官方待定徵集" : "Official Poll"} ({draftPolls.length})
            </h2>
            {onRefreshPolls && (
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-nowrap"
                disabled={isOffline}
                onClick={onRefreshPolls}
              >
                <RefreshIcon size={13} />
                <span>{t.refresh}</span>
              </button>
            )}
          </div>

          <div className="board-list">
            {draftPolls.map((poll) => {
              const isClosed = poll.effectiveStatus !== "open";
              const writeLocked = !canSubmit || isClosed || isOffline || isPreviewing || pollBusyId === poll.id;
              const desc =
                lang === "zh"
                  ? poll.descriptionZh || poll.descriptionEn
                  : poll.descriptionEn || poll.descriptionZh;
              const commentText = pollCommentInputs[poll.id] || "";

              const handleVote = async (next: "up" | "down") => {
                if (writeLocked) return;
                setPollBusyId(poll.id);
                try {
                  const targetVote = poll.myVote === next ? "clear" : next;
                  await api.voteDraftPoll(poll.id, targetVote);
                  onRefreshPolls?.();
                } catch (err) {
                  onToast(err instanceof Error ? err.message : "Vote failed", "err");
                } finally {
                  setPollBusyId(null);
                }
              };

              const handleComment = async (e: React.FormEvent) => {
                e.preventDefault();
                if (writeLocked || !commentText.trim()) return;
                setPollBusyId(poll.id);
                try {
                  await api.commentDraftPoll(poll.id, commentText.trim());
                  setPollCommentInputs((prev) => ({ ...prev, [poll.id]: "" }));
                  onRefreshPolls?.();
                  onToast(lang === "zh" ? "已發佈留言" : "Comment posted", "ok");
                } catch (err) {
                  onToast(err instanceof Error ? err.message : "Comment failed", "err");
                } finally {
                  setPollBusyId(null);
                }
              };

              return (
                <article key={poll.id} className="board-item poll-card">
                  <div className="board-item-head">
                    <div className="board-item-title-row">
                      <span className="badge badge-both">
                        {lang === "zh" ? "官方待定徵集" : "Official Poll"}
                      </span>
                      <span className="badge badge-neutral">
                        {poll.kind === "mod" ? (lang === "zh" ? "模組" : "Mod") : lang === "zh" ? "資源包" : "Pack"}
                      </span>
                      {poll.effectiveStatus === "locked" && (
                        <span className="badge badge-warn-subtle">
                          {lang === "zh" ? "已截止鎖定" : "Locked"}
                        </span>
                      )}
                      {poll.effectiveStatus === "archived" && (
                        <span className="badge badge-neutral">
                          {lang === "zh" ? "已歸檔唯讀" : "Archived"}
                        </span>
                      )}
                      <strong>{poll.name}</strong>
                    </div>
                    {poll.expiresAt && (
                      <span className="muted-xs">
                        {lang === "zh" ? "截止：" : "Ends: "}
                        {new Date(poll.expiresAt).toLocaleString()}
                      </span>
                    )}
                  </div>

                  {(desc || poll.notes) && (
                    <p className="board-notes" style={{ margin: 0 }}>
                      {desc || poll.notes}
                    </p>
                  )}

                  <div className="row-gap wrap-row">
                    <button
                      type="button"
                      className={`btn btn-xs btn-nowrap ${poll.myVote === "up" ? "btn-vis-allow" : "btn-secondary"}`}
                      aria-pressed={poll.myVote === "up"}
                      disabled={writeLocked}
                      onClick={() => void handleVote("up")}
                    >
                      👍 {lang === "zh" ? "贊成" : "Support"} ({poll.upvotes})
                    </button>
                    <button
                      type="button"
                      className={`btn btn-xs btn-nowrap ${poll.myVote === "down" ? "btn-danger" : "btn-secondary"}`}
                      aria-pressed={poll.myVote === "down"}
                      disabled={writeLocked}
                      onClick={() => void handleVote("down")}
                    >
                      👎 {lang === "zh" ? "反對" : "Oppose"} ({poll.downvotes})
                    </button>
                  </div>

                  {poll.comments.length > 0 && (
                    <div className="poll-comments">
                      {poll.comments.map((c) => (
                        <div key={c.id} className="poll-comment-item">
                          <strong>{c.userName}</strong>
                          <span className="muted-xs">
                            {" "}
                            · {new Date(c.createdAt).toLocaleString()}
                          </span>
                          <p style={{ margin: "0.15rem 0 0" }}>{c.text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {!isClosed && canSubmit && (
                    <form className="poll-comment-form" onSubmit={(e) => void handleComment(e)}>
                      <input
                        type="text"
                        className="input input-sm"
                        maxLength={300}
                        disabled={writeLocked}
                        value={commentText}
                        onChange={(e) =>
                          setPollCommentInputs((prev) => ({ ...prev, [poll.id]: e.target.value }))
                        }
                        placeholder={lang === "zh" ? "輸入簡短意見留言..." : "Add a short comment..."}
                      />
                      <button
                        type="submit"
                        className="btn btn-sm btn-primary btn-nowrap"
                        disabled={writeLocked || !commentText.trim()}
                      >
                        {lang === "zh" ? "留言" : "Post"}
                      </button>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Public Progress Board */}
      <section className="card">
        <div className="section-toolbar">
          <h2 className="section-title">{t.boardTitle}</h2>
          <div className="toolbar-actions board-toolbar-actions">
            {user && (
              <div className="seg-control seg-sm">
                <button
                  type="button"
                  className={`seg-btn ${boardFilter === "all" ? "active" : ""}`}
                  onClick={() => setBoardFilter("all")}
                >
                  {t.filterAll}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${boardFilter === "mine" ? "active" : ""}`}
                  onClick={() => setBoardFilter("mine")}
                >
                  {t.filterMine}
                </button>
              </div>
            )}
            <select
              className="input input-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              aria-label="Filter status"
            >
              <option value="all">{t.filterAll}</option>
              <option value="pending">{t.statusPending}</option>
              <option value="approved">{t.statusApproved}</option>
              <option value="updated">{t.statusUpdated}</option>
              <option value="declined">{t.statusDeclined}</option>
            </select>
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-nowrap"
              onClick={onRefreshSuggestions}
              disabled={loading}
            >
              <RefreshIcon size={13} />
              <span>{t.refresh}</span>
            </button>
          </div>
        </div>

        {loading && suggestions.length === 0 ? (
          <div className="empty-state">{t.loading}</div>
        ) : visibleSuggestions.length === 0 ? (
          <div className="empty-state">{t.noSuggestions}</div>
        ) : (
          <div className="board-list">
            {visibleSuggestions.map((s) => (
              <article key={s.id || s.issueNumber} className="board-item">
                <div className="board-item-head">
                  <div className="board-item-title-row">
                    {statusBadge(s.status)}
                    <span className="badge badge-neutral">
                      {s.type === "feedback" ? feedbackSubTypeLabel(s.subType) : typeLabel(s.type)}
                    </span>
                    {s.privateToAdmins && (
                      <span className="badge badge-warn-subtle">
                        <LockIcon size={11} aria-hidden="true" />
                        <span>{lang === "zh" ? "僅管理員可見" : "Admins Only"}</span>
                      </span>
                    )}
                    {s.source === "kv" || !s.issueUrl ? (
                      <strong className="issue-link">{s.targetName}</strong>
                    ) : (
                      <a href={s.issueUrl} target="_blank" rel="noreferrer" className="issue-link">
                        #{s.issueNumber} {s.targetName}
                      </a>
                    )}
                  </div>
                  <div className="board-item-right">
                    {s.upvotes > 0 && (
                      <span className="upvote-pill">
                        <ArrowUpIcon size={12} />
                        <span>+{s.upvotes} {t.upvotesLabel}</span>
                      </span>
                    )}
                    <div className="submitter-mini">
                      {s.isAnonymous ? (
                        <>
                          <Avatar name={t.anonymousMember} color="#64748B" initials={lang === "zh" ? "會" : "VM"} size={22} />
                          <span className="muted-sm">{t.anonymousMember}</span>
                        </>
                      ) : (
                        <>
                          <Avatar
                            name={s.submitterName}
                            color={s.submitterAvatarColor}
                            src={s.submitterAvatarUrl}
                            size={22}
                          />
                          <span>{s.submitterName}</span>
                        </>
                      )}
                    </div>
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
                {s.kvAttachments && s.kvAttachments.length > 0 && (
                  <div className="board-att-row">
                    {s.kvAttachments.map((att) => (
                      <a
                        key={att.id}
                        href={`/api/suggestions/attachments/${encodeURIComponent(att.id)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="chip-link"
                      >
                        <span>
                          {att.fileName} ({formatFileSizeMb(att.sizeBytes)})
                        </span>
                        <ExternalLinkIcon size={11} />
                      </a>
                    ))}
                  </div>
                )}
                {s.status === "declined" && s.declineReason && (
                  <div className="decline-box">
                    <strong>{t.declineReasonLabel}</strong> {s.declineReason}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
