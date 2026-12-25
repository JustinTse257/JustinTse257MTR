import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  Lang,
  ModrinthSearchHit,
  ModrinthVersionOption,
  PackInventory,
  PublicUser,
  SuggestionItem,
  SuggestionType
} from "../../shared/types";
import { api } from "../api";
import { getDict, MTR3_LOCKED_WARNING, SAFE_RESOURCE_SITES } from "../i18n";
import { Avatar } from "./Avatar";
import {
  AlertIcon,
  ArrowUpIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  PackageIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon
} from "./Icons";
import { TargetVersionField } from "./TargetVersionField";

interface SuggestionsViewProps {
  lang: Lang;
  user: PublicUser | null;
  pack: PackInventory | null;
  suggestions: SuggestionItem[];
  loading: boolean;
  isOffline?: boolean;
  onRefreshSuggestions: () => void;
  onOpenAuth: (tab: "login" | "register") => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onCopy: (text: string) => void;
}

const MTR3_WARN_SLUGS = new Set([
  "minecraft-transit-railway",
  "jcm",
  "the-tube",
  "station-decoration",
  "mtr-ante",
  "mtr-nte"
]);

export function SuggestionsView({
  lang,
  user,
  pack,
  suggestions,
  loading,
  isOffline = false,
  onRefreshSuggestions,
  onOpenAuth,
  onToast,
  onCopy
}: SuggestionsViewProps) {
  const t = getDict(lang);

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
  const [suggestedSide, setSuggestedSide] = useState<"both" | "client" | "unknown">("unknown");
  const [suggestedOptional, setSuggestedOptional] = useState(false);
  const [suggestedRpMode, setSuggestedRpMode] = useState<"admin" | "auto" | "optional">("admin");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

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

  const canSubmit = Boolean(
    user && (user.role === "owner" || user.role === "admin" || user.status === "approved")
  );
  const isPendingMember = Boolean(user && user.role === "member" && user.status === "pending");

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

  const resetAllFormState = () => {
    abortAndClearVersions(true);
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
    setTargetName(hit.title);
    setTargetUrl(hit.latestVersionUrl || hit.pageUrl);
    if (reqType === "mod") {
      if (hit.serverSide === "required") {
        setSuggestedSide("both");
        setSuggestedOptional(false);
      } else if (hit.serverSide === "unsupported") {
        setSuggestedSide("client");
        setSuggestedOptional(true);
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

  const handleSelectExistingMod = (modPath: string) => {
    abortAndClearVersions(true);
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
    if (hasSelectedProject || versionOptions.length > 0 || suggestedSide !== "unknown") {
      abortAndClearVersions(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    let finalName = targetName.trim();
    let finalModFile: string | undefined;
    let finalCurVer: string | undefined;

    if (reqType === "mod-update") {
      if (!selectedMod) {
        onToast(lang === "zh" ? "請先選擇要催更嘅現有模組" : "Please select an existing mod", "err");
        return;
      }
      finalName = selectedMod.name;
      finalModFile = selectedMod.path;
      finalCurVer = selectedMod.versionLabel;
    } else if (!finalName) {
      onToast(lang === "zh" ? "請輸入項目名稱或從 Modrinth 搜尋揀選" : "Please enter item name or pick from Modrinth", "err");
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
        suggestedOptional: reqType === "mod" && suggestedSide === "client" ? suggestedOptional : undefined,
        suggestedRpMode: reqType === "resourcepack" ? suggestedRpMode : undefined,
        notes: notes.trim() || undefined
      });
      if (res.deduplicated) {
        onToast(
          lang === "zh"
            ? `此模組已有催更單，已為你於 #${res.issueNumber} 加上 +1！`
            : `Existing update request found — added your +1 to #${res.issueNumber}!`,
          "ok"
        );
      } else {
        onToast(
          lang === "zh" ? `已成功提交建議 #${res.issueNumber}！` : `Suggestion #${res.issueNumber} submitted!`,
          "ok"
        );
      }
      resetAllFormState();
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
    return t.typeModUpdate;
  };

  return (
    <div className="stack-lg">
      {/* Submission Form + Safe Resource Sites */}
      <div className="suggest-layout">
        <section className="card">
          <h2 className="section-title">{t.suggestSectionTitle}</h2>

          {!user ? (
            <div className="auth-gate">
              <p>{t.suggestNeedLogin}</p>
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-primary btn-nowrap"
                  disabled={isOffline}
                  onClick={() => onOpenAuth("login")}
                >
                  {t.submitLogin}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-nowrap"
                  disabled={isOffline}
                  onClick={() => onOpenAuth("register")}
                >
                  {t.memberRegisterTitle}
                </button>
              </div>
            </div>
          ) : isPendingMember ? (
            <div className="alert alert-warn">
              <div className="alert-title-row">
                <ClockIcon size={16} />
                <strong>{t.pendingBannerTitle}</strong>
              </div>
              <p>{t.pendingBannerDesc}</p>
              <div className="copy-box-inline">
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

              {/* 3 Request Types */}
              <div className="seg-control seg-3" role="tablist" aria-label="Suggestion Type">
                {(["mod", "resourcepack", "mod-update"] as SuggestionType[]).map((tp) => (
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

              {/* Built-in Modrinth Search */}
              {reqType !== "mod-update" && (
                <div className="search-box">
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
                          ✕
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

              {/* Submission Form */}
              <form className="stack-sm" onSubmit={handleSubmit}>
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
                    <span>{lang === "zh" ? "模組安裝環境判定" : "Mod Environment"}</span>
                    {suggestedSide === "both" ? (
                      <div className="alert alert-warn">
                        <strong>
                          {lang === "zh"
                            ? "雙端必裝（需同步伺服器，已鎖定不可設為可選模組）"
                            : "Dual-side required (must sync with server; cannot be optional)"}
                        </strong>
                      </div>
                    ) : suggestedSide === "client" ? (
                      <div className="stack-sm">
                        <span className="badge badge-client">
                          {lang === "zh" ? "純客戶端模組（自動判定）" : "Client-only Mod (auto-detected)"}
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
                          <option value="optional">{t.installModeOptional}</option>
                          <option value="required">{t.installModeRequired}</option>
                        </select>
                      </div>
                    ) : (
                      <span className="muted-sm">
                        {lang === "zh"
                          ? "待管理員確認（從上方 Modrinth 搜尋選取將自動判定雙端／純客戶端）"
                          : "Pending admin verification (picking from Modrinth search auto-detects side)"}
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
                      <option value="admin">
                        {lang === "zh" ? "由管理員決定" : "Decided by Admin"}
                      </option>
                      <option value="auto">
                        {lang === "zh" ? "進遊戲自動套用 (Paxi)" : "Auto-apply on launch (Paxi)"}
                      </option>
                      <option value="optional">
                        {lang === "zh" ? "預先下載（可自行開啟）" : "Pre-download (Optional toggle)"}
                      </option>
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

                <button type="submit" className="btn btn-primary" disabled={submitting || isOffline}>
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
            {SAFE_RESOURCE_SITES.map((s) => (
              <a key={s.name} href={s.url} target="_blank" rel="noreferrer" className="safe-site-item">
                <div>
                  <strong>{s.name}</strong>
                  <span className="muted-sm">{lang === "zh" ? s.tagZh : s.tagEn}</span>
                </div>
                <ExternalLinkIcon size={14} />
              </a>
            ))}
          </div>
          <p className="compat-tip">
            <AlertIcon size={14} className="compat-icon" />
            <span>{t.safeSitesTip}</span>
          </p>
        </aside>
      </div>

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
              <article key={s.issueNumber} className="board-item">
                <div className="board-item-head">
                  <div className="board-item-title-row">
                    {statusBadge(s.status)}
                    <span className="badge badge-neutral">{typeLabel(s.type)}</span>
                    <a href={s.issueUrl} target="_blank" rel="noreferrer" className="issue-link">
                      #{s.issueNumber} {s.targetName}
                    </a>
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
