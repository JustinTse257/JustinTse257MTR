import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAUNCHER_GUIDES } from "../../shared/launchers";
import { detectMtr3Locked, formatLocalizedOptionNote } from "../../shared/mtr3";
import type {
  ChangelogItem,
  Lang,
  PackInventory,
  PackModItem,
  PackResourcePackItem,
  PortalConfig,
  PublicChangelogEntry,
  PublicUser,
  ServerConnectionResponse,
  ServerStatusResponse,
  SiteFaqContext,
  VisibilityMap
} from "../../shared/types";
import { DEFAULT_SITE_CONTENT } from "../../shared/visibilityDefaults";
import { api } from "../api";
import type { SuggestionPrefillRequest } from "../App";
import { getDict } from "../i18n";
import {
  getCachedChangelogGit,
  getCachedChangelogSummary,
  getCachedServerStatus,
  getRamCacheEpoch,
  setCachedChangelogGit,
  setCachedChangelogSummary,
  setCachedServerStatus
} from "../ramCache";
import {
  AppleIcon,
  BookOpenIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  InfoTipIcon,
  LinuxIcon,
  LockIcon,
  RefreshIcon,
  ServerIcon,
  SlidersIcon,
  TrashIcon,
  WindowsIcon
} from "./Icons";
import { LauncherGuideModal } from "./LauncherGuideModal";
import { ModalDialog } from "./ModalDialog";
import { VisibilityNoticeOverlay } from "./VisibilityNoticeOverlay";

interface PublicHomeProps {
  lang: Lang;
  user: PublicUser | null;
  config: PortalConfig;
  pack: PackInventory | null;
  serverInfo: ServerConnectionResponse | null;
  visibility?: VisibilityMap;
  bootstrapReady?: boolean;
  loading: boolean;
  isOffline?: boolean;
  isPreviewing?: boolean;
  onRefresh: () => void;
  onOpenAuth: (tab: "login" | "register") => void;
  onGoSuggestions: (prefill?: SuggestionPrefillRequest) => void;
  onCopy: (text: string, label?: string) => void;
  onToast?: (msg: string, tone?: "ok" | "err") => void;
  onActiveSectionChange?: (section: SiteFaqContext) => void;
  showDevicesFaqLink?: boolean;
  onOpenDevicesFaq?: () => void;
}

type DesktopOs = "windows" | "macos" | "linux" | null;

/**
 * Pure desktop OS detection. Strictly excludes iPadOS (maxTouchPoints > 1),
 * Android, iPhone, iPod, and ChromeOS (CrOS).
 */
export function detectDesktopOs(): DesktopOs {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent || "";
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    "";
  const maxTouch = typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0;

  // Exclude mobile, tablet, iPadOS desktop-mode Safari, and ChromeOS
  if (/Android|iPhone|iPod|iPad|CrOS|Mobile/i.test(ua)) return null;
  if (/Macintosh|Mac OS X|MacIntel/i.test(`${ua} ${platform}`) && maxTouch > 1) return null;

  if (/Win/i.test(platform) || /Windows/i.test(ua)) return "windows";
  if (/Mac/i.test(platform) || /Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux|X11/i.test(`${platform} ${ua}`)) return "linux";
  return null;
}

function renderItemName(name: string): React.ReactNode {
  if (!name.includes("(")) return name;
  const parts = name.split(/(\()/);
  return parts.map((part, idx) =>
    part === "(" ? (
      <React.Fragment key={idx}>
        <wbr />(
      </React.Fragment>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function modDefaultSortRank(m: PackModItem): number {
  if (m.side === "server") return 2;
  if (m.optional) return 1;
  return 0;
}

/**
 * Keeps full-changelog entry headings concise when a release contains > 2 changes,
 * avoiding a comma-joined wall of text that duplicates the expanded bullet list.
 */
export function buildChangelogDisplayTitle(
  summaryText: string,
  detailsList: string[],
  lang: Lang
): string {
  const cleanSummary = summaryText.trim();
  if (detailsList.length <= 2) return cleanSummary;

  const sepCount = (cleanSummary.match(/[、，,]/g) || []).length;
  const looksLikeExpandedList = cleanSummary.length > 42 || sepCount >= 2;
  if (!looksLikeExpandedList) return cleanSummary;

  const firstTwo = detailsList
    .slice(0, 2)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(lang === "zh" ? "、" : ", ");

  if (lang === "zh") {
    if (firstTwo && firstTwo.length <= 44) {
      return `${firstTwo} 等共 ${detailsList.length} 項變動`;
    }
    return `更新 ${detailsList.length} 項整合包內容`;
  }

  if (firstTwo && firstTwo.length <= 56) {
    return `${firstTwo} (${detailsList.length} changes total)`;
  }
  return `Updated ${detailsList.length} pack items`;
}

export function PublicHome({
  lang,
  user,
  config,
  pack,
  serverInfo,
  visibility,
  bootstrapReady = false,
  loading,
  isOffline = false,
  isPreviewing = false,
  onRefresh,
  onOpenAuth,
  onGoSuggestions,
  onCopy,
  onToast,
  onActiveSectionChange,
  showDevicesFaqLink = false,
  onOpenDevicesFaq
}: PublicHomeProps) {
  const t = getDict(lang);
  const homeRootRef = useRef<HTMLDivElement>(null);
  const [observedSection, setObservedSection] = useState<"home:server" | "home:install" | "home:pack" | "home:changelog">("home:server");
  const [tab, setTab] = useState<"mods" | "rps">("mods");
  const [filter, setFilter] = useState("");
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [selectedSides, setSelectedSides] = useState<Array<"both" | "client" | "server">>([]);
  const [selectedModes, setSelectedModes] = useState<Array<"required" | "optional">>([]);
  const [selectedRpModes, setSelectedRpModes] = useState<Array<"auto" | "optional">>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [onlyMtr3Locked, setOnlyMtr3Locked] = useState(false);

  const [expandedDesc, setExpandedDesc] = useState<Record<string, boolean>>({});
  const [launcherGuideOpen, setLauncherGuideOpen] = useState(false);

  // Live server status via GET /api/server-status (RAM-only cache for instant tab switches)
  const [serverStatus, setServerStatus] = useState<ServerStatusResponse | null>(() => getCachedServerStatus());
  const [loadingStatus, setLoadingStatus] = useState(false);

  const detectedOs = useMemo<DesktopOs>(() => detectDesktopOs(), []);

  const loadServerStatus = useCallback(async () => {
    const reqEpoch = getRamCacheEpoch();
    setLoadingStatus(true);
    try {
      const res = await api.getServerStatus();
      if (getRamCacheEpoch() === reqEpoch) {
        setCachedServerStatus(res, reqEpoch);
        setServerStatus(res);
      }
    } catch {
      // keep existing status on transient error
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadServerStatus();
  }, [loadServerStatus]);

  const serverVis = visibility?.server_connection;
  const installVis = visibility?.install_sync;
  const installMacVis = visibility?.install_sync_macos;
  const installWinVis = visibility?.install_sync_windows;
  const installLinuxVis = visibility?.install_sync_linux;
  const terminalMerge = config.installTerminalMerge;

  const modsVis = visibility?.mods || pack?.visibility?.mods;
  const rpsVis = visibility?.resourcepacks || pack?.visibility?.resourcepacks;
  const suggestionsVis = visibility?.suggestions;

  const isServerHidden = Boolean(serverVis && !serverVis.visible && serverVis.displayMode === "hidden");
  const installNotice = installVis && !installVis.visible && installVis.displayMode === "notice" ? installVis : null;
  const installLockedAll = Boolean(installNotice);
  const isInstallHidden = Boolean(installVis && !installVis.visible && installVis.displayMode === "hidden");
  const isModsHidden = Boolean(modsVis && !modsVis.visible && modsVis.displayMode === "hidden");
  const isRpsHidden = Boolean(rpsVis && !rpsVis.visible && rpsVis.displayMode === "hidden");
  const isSuggestionsHidden = Boolean(suggestionsVis && !suggestionsVis.visible && suggestionsVis.displayMode === "hidden");

  useEffect(() => {
    if (tab === "mods" && isModsHidden && !isRpsHidden) {
      setTab("rps");
    } else if (tab === "rps" && isRpsHidden && !isModsHidden) {
      setTab("mods");
    }
  }, [tab, isModsHidden, isRpsHidden]);

  const isOwner = user?.role === "owner";
  const isDevMode = isOwner && Boolean(user?.devMode);
  const [changelogModalOpen, setChangelogModalOpen] = useState(false);
  const [changelogMode, setChangelogMode] = useState<"summary" | "git">("summary");
  const effectiveChangelogMode: "summary" | "git" = isDevMode ? changelogMode : "summary";
  const initialSummaryCache = useMemo(() => getCachedChangelogSummary(), []);
  const initialGitCache = useMemo(() => getCachedChangelogGit(), []);
  const [summaryItems, setSummaryItems] = useState<PublicChangelogEntry[]>(() => initialSummaryCache?.items || []);
  const [gitItems, setGitItems] = useState<ChangelogItem[]>(() => initialGitCache?.items || []);
  const [changelogPage, setChangelogPage] = useState<number>(() => initialSummaryCache?.page || 0);
  const [changelogHasMore, setChangelogHasMore] = useState<boolean>(() => Boolean(initialSummaryCache?.hasMore));
  const [changelogLoading, setChangelogLoading] = useState(false);
  const [changelogError, setChangelogError] = useState("");
  const [deletingChangelogId, setDeletingChangelogId] = useState<string | null>(null);

  const loadChangelog = useCallback(
    async (nextPage: number, append: boolean, targetMode: "summary" | "git" = "summary") => {
      const reqEpoch = getRamCacheEpoch();
      setChangelogLoading(true);
      setChangelogError("");
      try {
        const res = await api.getChangelog(nextPage, 15, targetMode);
        if (getRamCacheEpoch() !== reqEpoch) return;
        if (res.mode === "git") {
          setGitItems((prev) => {
            const nextList = !append
              ? res.items
              : (() => {
                  const seen = new Set(prev.map((x) => x.sha));
                  return [...prev, ...res.items.filter((x) => !seen.has(x.sha))];
                })();
            setCachedChangelogGit({ items: nextList, page: res.page, hasMore: res.hasMore }, reqEpoch);
            return nextList;
          });
        } else {
          setSummaryItems((prev) => {
            const nextList = !append
              ? res.items
              : (() => {
                  const seen = new Set(prev.map((x) => x.id));
                  return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
                })();
            setCachedChangelogSummary({ items: nextList, page: res.page, hasMore: res.hasMore }, reqEpoch);
            return nextList;
          });
        }
        setChangelogPage(res.page);
        setChangelogHasMore(res.hasMore);
      } catch (err) {
        if (getRamCacheEpoch() === reqEpoch) {
          setChangelogError(err instanceof Error ? err.message : "Failed to load changelog");
        }
      } finally {
        setChangelogLoading(false);
      }
    },
    []
  );

  // Load latest summary entries for compact 3-row footer card
  const changelogHidden = Boolean(modsVis && !modsVis.visible && rpsVis && !rpsVis.visible);
  useEffect(() => {
    if (changelogHidden) return;
    void loadChangelog(1, false, "summary");
  }, [changelogHidden, loadChangelog]);

  const handleSwitchChangelogMode = (nextMode: "summary" | "git") => {
    if (nextMode === changelogMode) return;
    setChangelogMode(nextMode);
    const cachedSlice = nextMode === "git" ? getCachedChangelogGit() : getCachedChangelogSummary();
    if (cachedSlice && cachedSlice.items.length > 0) {
      setChangelogPage(cachedSlice.page);
      setChangelogHasMore(cachedSlice.hasMore);
      return;
    }
    setChangelogPage(0);
    setChangelogHasMore(false);
    void loadChangelog(1, false, nextMode);
  };

  const handleDeleteChangelog = async (entryId: string) => {
    if (!isOwner || isOffline || isPreviewing || deletingChangelogId) return;
    const confirmed = window.confirm(
      lang === "zh"
        ? "確定永久刪除此條更新紀錄？此操作無法還原。"
        : "Permanently delete this changelog entry? This cannot be undone."
    );
    if (!confirmed) return;
    const reqEpoch = getRamCacheEpoch();
    setDeletingChangelogId(entryId);
    try {
      await api.adminDeleteChangelog(entryId);
      setSummaryItems((prev) => {
        const nextList = prev.filter((item) => item.id !== entryId);
        setCachedChangelogSummary({ items: nextList, page: changelogPage, hasMore: changelogHasMore }, reqEpoch);
        return nextList;
      });
      onToast?.(lang === "zh" ? "已刪除更新紀錄" : "Changelog entry deleted", "ok");
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Delete failed", "err");
    } finally {
      setDeletingChangelogId(null);
    }
  };

  const renderLockAuthActions = (show?: boolean) =>
    !user && show ? (
      <div className="row-gap wrap-row center-row">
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
    ) : undefined;

  const renderItemHighlight = (highlight?: import("../../shared/types").ItemHighlightBadge) => {
    if (!highlight || !highlight.enabled) return null;
    const text = lang === "zh" ? highlight.labelZh || highlight.labelEn : highlight.labelEn || highlight.labelZh;
    if (!text) return null;
    return (
      <div className={`item-highlight-strip tone-${highlight.tone}`}>
        <span>{text}</span>
      </div>
    );
  };

  const toggleDesc = (path: string) => {
    setExpandedDesc((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const categories = pack?.categories || [];
  const categoryNameMap = useMemo(() => {
    const map = new Map<string, { zh: string; en: string }>();
    for (const c of categories) {
      map.set(c.id, { zh: c.nameZh, en: c.nameEn });
    }
    return map;
  }, [categories]);

  const activeFilterCount =
    tab === "mods"
      ? selectedSides.length + selectedModes.length + selectedCategories.length + (onlyMtr3Locked ? 1 : 0)
      : selectedRpModes.length + selectedCategories.length;

  const clearAllFilters = () => {
    setFilter("");
    setSelectedSides([]);
    setSelectedModes([]);
    setSelectedRpModes([]);
    setSelectedCategories([]);
    setOnlyMtr3Locked(false);
  };

  const toggleArr = <T extends string>(list: T[], val: T, setter: React.Dispatch<React.SetStateAction<T[]>>) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const filteredMods = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (pack?.mods || []).filter((m) => {
      if (q) {
        const hit =
          m.name.toLowerCase().includes(q) ||
          m.filename.toLowerCase().includes(q) ||
          m.slug.toLowerCase().includes(q) ||
          (m.descriptionZh || "").toLowerCase().includes(q) ||
          (m.descriptionEn || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (selectedSides.length > 0 && !selectedSides.includes(m.side)) return false;
      if (selectedModes.length > 0) {
        const isOpt = m.side !== "server" && Boolean(m.optional);
        const matchReq = selectedModes.includes("required") && !isOpt && m.side !== "server";
        const matchOpt = selectedModes.includes("optional") && isOpt;
        if (!matchReq && !matchOpt) return false;
      }
      if (selectedCategories.length > 0 && (!m.categoryId || !selectedCategories.includes(m.categoryId))) {
        return false;
      }
      if (onlyMtr3Locked && !detectMtr3Locked(m)) return false;
      return true;
    });
    // 4-layer sort: Required -> Optional -> Server -> Locked
    return [...list].sort((a, b) => {
      const ra = modDefaultSortRank(a);
      const rb = modDefaultSortRank(b);
      if (ra !== rb) return ra - rb;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  }, [pack, filter, selectedSides, selectedModes, selectedCategories, onlyMtr3Locked]);

  const filteredRps = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (pack?.resourcePacks || []).filter((r) => {
      if (q) {
        const hit =
          r.name.toLowerCase().includes(q) ||
          r.filename.toLowerCase().includes(q) ||
          r.path.toLowerCase().includes(q) ||
          (r.descriptionZh || "").toLowerCase().includes(q) ||
          (r.descriptionEn || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (selectedRpModes.length > 0 && !selectedRpModes.includes(r.mode)) return false;
      if (selectedCategories.length > 0 && (!r.categoryId || !selectedCategories.includes(r.categoryId))) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const ra = a.optional ? 1 : 0;
      const rb = b.optional ? 1 : 0;
      if (ra !== rb) return ra - rb;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  }, [pack, filter, selectedRpModes, selectedCategories]);

  // Launcher guide live stats
  const launcherTotal = LAUNCHER_GUIDES.length;
  const launcherAutoCount = useMemo(() => LAUNCHER_GUIDES.filter((l) => l.category === "auto").length, []);
  const launcherVerifiedCount = useMemo(() => {
    const map = config.launcherVerifiedStatus || {};
    return LAUNCHER_GUIDES.filter((l) => map[l.id] === "verified").length;
  }, [config.launcherVerifiedStatus]);

  // Site content (Map Link — strict zero-render when off or empty; FAQ/Rules now live in topbar Help Center)
  const siteContent = config.siteContent || DEFAULT_SITE_CONTENT;
  const showMapLink = Boolean(siteContent.mapLink?.enabled && siteContent.mapLink?.url?.trim());

  // Silent IntersectionObserver to detect the most visible homepage section for context-aware Help Center pinning
  useEffect(() => {
    const root = homeRootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-help-section]"));
    if (sections.length === 0) return;

    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.helpSection;
          if (!key) continue;
          ratios.set(key, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let bestKey: "home:server" | "home:install" | "home:pack" | "home:changelog" | null = null;
        let bestRatio = 0;
        for (const [k, r] of ratios.entries()) {
          if (
            r > bestRatio &&
            (k === "home:server" || k === "home:install" || k === "home:pack" || k === "home:changelog")
          ) {
            bestRatio = r;
            bestKey = k;
          }
        }
        if (bestKey) {
          setObservedSection(bestKey);
        }
      },
      { threshold: [0, 0.15, 0.35, 0.6], rootMargin: "-64px 0px -25% 0px" }
    );

    for (const el of sections) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [isServerHidden, isInstallHidden, isModsHidden, isRpsHidden, changelogHidden]);

  useEffect(() => {
    if (!onActiveSectionChange) return;
    const resolved: SiteFaqContext =
      observedSection === "home:pack" ? (tab === "rps" ? "home:rps" : "home:mods") : observedSection;
    onActiveSectionChange(resolved);
  }, [observedSection, tab, onActiveSectionChange]);

  const serverNote =
    lang === "zh"
      ? serverInfo?.noteZh || serverInfo?.noteEn || ""
      : serverInfo?.noteEn || serverInfo?.noteZh || "";

  const renderModCard = (mod: PackModItem) => {
    const desc = lang === "zh" ? mod.descriptionZh || mod.descriptionEn : mod.descriptionEn || mod.descriptionZh;
    const isExpanded = Boolean(expandedDesc[mod.path]);
    const isMtr3 = detectMtr3Locked(mod);
    const catMeta = mod.categoryId ? categoryNameMap.get(mod.categoryId) : undefined;
    return (
      <article key={mod.path} className="item-card">
        {renderItemHighlight(mod.highlight)}
        <div className="item-card-top">
          <h3 className="item-name">{renderItemName(mod.name)}</h3>
          <span
            className={`badge ${
              mod.side === "client"
                ? "badge-client"
                : mod.side === "server"
                  ? "badge-server"
                  : "badge-both"
            }`}
          >
            {mod.side === "client" ? t.sideClient : mod.side === "server" ? t.sideServerShort : t.sideBoth}
          </span>
        </div>
        {desc && (
          <button
            type="button"
            className={`item-desc-btn ${isExpanded ? "expanded" : ""}`}
            aria-expanded={isExpanded}
            onClick={() => toggleDesc(mod.path)}
            title={lang === "zh" ? "點擊展開或收起完整說明" : "Click to expand or collapse"}
          >
            {desc}
          </button>
        )}
        {mod.side !== "server" && mod.optional && (() => {
          const noteText = formatLocalizedOptionNote(mod.optionalDescription, lang);
          if (!noteText) return null;
          return (
            <p className="item-option-note">
              <strong>{lang === "zh" ? "ⓘ 提示：" : "ⓘ Note:"}</strong> {noteText}
            </p>
          );
        })()}
        <div className="item-card-bottom">
          <div className="item-bottom-left">
            <span className="version-tag" title={mod.filename}>
              {mod.versionLabel}
            </span>
            {isMtr3 && <span className="badge badge-mtr3">MTR 3.2.2</span>}
            {catMeta && (
              <span className="badge badge-category">{lang === "zh" ? catMeta.zh : catMeta.en}</span>
            )}
            {mod.side !== "server" && mod.optional && (
              <>
                <span
                  className="badge badge-optional-mod"
                  title={formatLocalizedOptionNote(mod.optionalDescription, lang) || undefined}
                >
                  {t.optionalModBadge}
                </span>
                <span className="badge badge-neutral">
                  {mod.optionalDefault !== false
                    ? lang === "zh"
                      ? "預設勾選"
                      : "Default: ON"
                    : lang === "zh"
                      ? "預設不勾"
                      : "Default: OFF"}
                </span>
              </>
            )}
          </div>
          <a
            href={mod.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-link link-nowrap item-source-link"
          >
            <span>{t.sourceLink}</span>
            <ExternalLinkIcon size={12} />
          </a>
        </div>
      </article>
    );
  };

  const renderRpCard = (rp: PackResourcePackItem) => {
    const desc = lang === "zh" ? rp.descriptionZh || rp.descriptionEn : rp.descriptionEn || rp.descriptionZh;
    const isExpanded = Boolean(expandedDesc[rp.path]);
    const catMeta = rp.categoryId ? categoryNameMap.get(rp.categoryId) : undefined;
    return (
      <article key={rp.path} className="item-card">
        {renderItemHighlight(rp.highlight)}
        <div className="item-card-top">
          <h3 className="item-name">{renderItemName(rp.name)}</h3>
          <span className={`badge ${rp.mode === "auto" ? "badge-paxi" : "badge-optional"}`}>
            {rp.mode === "auto" ? t.rpAuto : t.rpOptional}
          </span>
        </div>
        {desc && (
          <button
            type="button"
            className={`item-desc-btn ${isExpanded ? "expanded" : ""}`}
            aria-expanded={isExpanded}
            onClick={() => toggleDesc(rp.path)}
            title={lang === "zh" ? "點擊展開或收起完整說明" : "Click to expand or collapse"}
          >
            {desc}
          </button>
        )}
        {rp.optional && (() => {
          const noteText = formatLocalizedOptionNote(rp.optionalDescription, lang);
          if (!noteText) return null;
          return (
            <p className="item-option-note">
              <strong>{lang === "zh" ? "ⓘ 提示：" : "ⓘ Note:"}</strong> {noteText}
            </p>
          );
        })()}
        <div className="item-card-bottom">
          <div className="item-bottom-left">
            {catMeta && (
              <span className="badge badge-category">{lang === "zh" ? catMeta.zh : catMeta.en}</span>
            )}
            {rp.optional && (
              <>
                <span className="badge badge-optional-mod">{t.optionalModBadge}</span>
                <span className="badge badge-neutral">
                  {rp.optionalDefault !== false
                    ? lang === "zh"
                      ? "預設勾選"
                      : "Default: ON"
                    : lang === "zh"
                      ? "預設不勾"
                      : "Default: OFF"}
                </span>
              </>
            )}
          </div>
          <a
            href={rp.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-link link-nowrap item-source-link"
          >
            <span>{t.sourceLink}</span>
            <ExternalLinkIcon size={12} />
          </a>
        </div>
      </article>
    );
  };

  const renderStatusPill = (labelZh: string, labelEn: string, node?: import("../../shared/types").ServerStatusNode) => {
    if (!node || !node.configured) return null;
    return (
      <span className={`server-status-pill ${node.online ? "status-online" : "status-offline"}`}>
        <span className="server-status-dot" aria-hidden="true" />
        <span>
          {lang === "zh" ? `${labelZh}：` : `${labelEn}: `}
          {node.online
            ? lang === "zh"
              ? `在線（${node.playersOnline}/${node.playersMax} 人）`
              : `Online (${node.playersOnline}/${node.playersMax})`
            : lang === "zh"
              ? "離線"
              : "Offline"}
        </span>
      </span>
    );
  };

  const hasBackupStatus = Boolean(serverStatus?.backup?.configured);
  const hasBackupAddress = Boolean(serverInfo?.backupAddress && serverInfo.backupAddress.trim());

  const hasLiveStatus = Boolean(
    serverStatus?.visible && (serverStatus.primary?.configured || serverStatus.backup?.configured)
  );

  return (
    <div className="stack-lg" ref={homeRootRef}>
      {/* Server Connection Address & Live Status Card */}
      {!isServerHidden && (
        <section className="card server-addr-card" data-help-section="home:server">
          <div className="server-addr-head">
            <div className="server-addr-title-row">
              <ServerIcon size={18} className="server-addr-icon" />
              <h2 className="server-addr-title">
                {lang === "zh" ? "伺服器連線位址" : "Server Connection Address"}
              </h2>
            </div>
            <span className="server-ver-badge">
              {serverStatus?.primary?.online && serverStatus.primary.version?.trim()
                ? serverStatus.primary.version.trim()
                : `MC ${config.mcVersion} · Fabric ≥ ${config.fabricLoaderMin}`}
            </span>
          </div>

          {/* Live Neutral Server Status Row (never exposes IP) */}
          {hasLiveStatus && (
            <div className="server-status-bar" role="status" aria-live="polite">
              <div className="server-status-pills">
                {renderStatusPill(
                  hasBackupStatus ? "主伺服器" : "伺服器狀態",
                  hasBackupStatus ? "Primary" : "Server Status",
                  serverStatus?.primary
                )}
                {renderStatusPill("備用伺服器", "Backup", serverStatus?.backup)}
              </div>
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                disabled={loadingStatus || isOffline}
                onClick={() => void loadServerStatus()}
              >
                <RefreshIcon size={12} />
                <span>
                  {loadingStatus
                    ? lang === "zh"
                      ? "更新中..."
                      : "Checking..."
                    : lang === "zh"
                      ? "刷新狀態"
                      : "Refresh"}
                </span>
              </button>
            </div>
          )}

          {serverVis && !serverVis.visible && serverVis.displayMode === "notice" ? (
            <VisibilityNoticeOverlay
              lang={lang}
              hideMessage={serverVis.hideMessage}
              messageZh={serverVis.messageZh}
              messageEn={serverVis.messageEn}
              variant="card"
              action={renderLockAuthActions(serverVis.showAuthButtons)}
            />
          ) : (
            <div className="server-addr-body">
              {!serverInfo || !serverInfo.hasAddress ? (
                <p className="muted-note" style={{ margin: 0 }}>
                  {lang === "zh"
                    ? "管理員尚未設定主連線位址。"
                    : "Server address has not been configured yet."}
                </p>
              ) : !serverInfo.authorized ? (
                <div className="server-addr-gate">
                  <p className="muted-note" style={{ margin: 0 }}>
                    {user?.status === "pending"
                      ? lang === "zh"
                        ? "帳號待批核後即可查看伺服器連線位址。"
                        : "Server address unlocks once your account is approved."
                      : lang === "zh"
                        ? "請登入已批核會員帳號以查看伺服器連線位址。"
                        : "Sign in with an approved member account to view the server address."}
                  </p>
                  {!user && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      disabled={isOffline || isPreviewing}
                      onClick={() => onOpenAuth("login")}
                    >
                      {t.loginBtn}
                    </button>
                  )}
                </div>
              ) : (
                <div className="stack-sm">
                  <div className="server-addr-row">
                    <div className="server-addr-value-wrap">
                      <span className="server-addr-label">
                        {hasBackupAddress
                          ? lang === "zh"
                            ? "主連線位址"
                            : "Primary Address"
                          : lang === "zh"
                            ? "連線位址"
                            : "Server Address"}
                      </span>
                      <code className="server-addr-code">{serverInfo.address}</code>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      onClick={() => onCopy(serverInfo.address || "", lang === "zh" ? "伺服器位址" : "Server Address")}
                    >
                      <CopyIcon size={13} />
                      <span>{t.copy}</span>
                    </button>
                  </div>

                  {serverInfo.backupAddress && (
                    <div className="server-addr-row server-addr-row-backup">
                      <div className="server-addr-value-wrap">
                        <span className="server-addr-label">
                          {lang === "zh" ? "備用位址" : "Backup Address"}
                        </span>
                        <code className="server-addr-code">{serverInfo.backupAddress}</code>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary btn-nowrap"
                        onClick={() =>
                          onCopy(serverInfo.backupAddress || "", lang === "zh" ? "備用位址" : "Backup Address")
                        }
                      >
                        <CopyIcon size={13} />
                        <span>{t.copy}</span>
                      </button>
                    </div>
                  )}

                  {serverNote && (
                    <p className="tip-row muted-note">
                      <InfoTipIcon size={14} className="tip-icon" />
                      <span>{serverNote}</span>
                    </p>
                  )}
                  <div className="row-gap wrap-row">
                    {serverInfo.helperUrl && (
                      <a href={serverInfo.helperUrl} target="_blank" rel="noreferrer" className="chip-link">
                        <span>{lang === "zh" ? "開啟伺服器輔助連結" : "Open Server Helper Link"}</span>
                        <ExternalLinkIcon size={12} />
                      </a>
                    )}
                    {showMapLink && (
                      <a
                        href={siteContent.mapLink.url}
                        target="_blank"
                        rel="noreferrer"
                        className="chip-link chip-link-featured"
                      >
                        <span>
                          {lang === "zh"
                            ? siteContent.mapLink.labelZh || "開啟伺服器即時網頁地圖 →"
                            : siteContent.mapLink.labelEn || "Open Live Server Map →"}
                        </span>
                        <ExternalLinkIcon size={12} />
                      </a>
                    )}
                  </div>
                </div>
              )}
              {(!serverInfo?.authorized || !serverInfo?.hasAddress) && showMapLink && (
                <div style={{ marginTop: "0.6rem" }}>
                  <a
                    href={siteContent.mapLink.url}
                    target="_blank"
                    rel="noreferrer"
                    className="chip-link chip-link-featured"
                  >
                    <span>
                      {lang === "zh"
                        ? siteContent.mapLink.labelZh || "開啟伺服器即時網頁地圖 →"
                        : siteContent.mapLink.labelEn || "Open Live Server Map →"}
                    </span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Hero & One-Line Install */}
      {!isInstallHidden && (
        <section className="card hero-card" data-help-section="home:install">
          <div className="hero-top">
            <div className="hero-copy">
              <h2 className="hero-title">{t.heroTitle}</h2>
              {!installLockedAll && <p className="hero-subtitle">{t.heroSubtitle}</p>}
            </div>

            {!installLockedAll && (
              <div className="version-specs">
                <div className="spec-box">
                  <span className="spec-label">Minecraft</span>
                  <strong>{config.mcVersion}</strong>
                </div>
                <div className="spec-box">
                  <span className="spec-label">Fabric Loader</span>
                  <strong>≥ {config.fabricLoaderMin}</strong>
                </div>
                <div className="spec-box">
                  <span className="spec-label">MTR</span>
                  <strong>{config.mtrVersion}</strong>
                </div>
              </div>
            )}
          </div>

          {!bootstrapReady ? (
            <div className="install-loading-skel" aria-busy="true" aria-label={t.loading}>
              <div className="vis-skel-grid-2">
                {[0, 1].map((i) => (
                  <div key={i} className="vis-skel-block">
                    <div className="vis-skel-row">
                      <span className="vis-skel-bar vis-skel-w-45" />
                      <span className="vis-skel-pill" />
                    </div>
                    <span className="vis-skel-code" />
                    <span className="vis-skel-bar vis-skel-w-65" />
                  </div>
                ))}
              </div>
            </div>
          ) : installNotice ? (
            <VisibilityNoticeOverlay
              lang={lang}
              hideMessage={installNotice.hideMessage}
              messageZh={installNotice.messageZh}
              messageEn={installNotice.messageEn}
              variant="commands"
              action={renderLockAuthActions(installNotice.showAuthButtons)}
            />
          ) : (
            <>
              {/* Permanent Compact 3-Step Banner above One-Line Install Cards */}
              <div className="hero-pre-bar install-three-step-banner" role="note">
                <strong className="install-three-step-title">
                  {lang === "zh" ? "🚀 安裝前 3 步必看" : "🚀 3 Steps Before Installing"}
                </strong>
                <ol className="install-three-step-list">
                  <li>
                    <span className="install-step-num" aria-hidden="true">1</span>
                    <div className="install-step-content">
                      <strong className="install-step-heading">
                        {lang === "zh"
                          ? `準備 MC ${config.mcVersion}（Fabric ≥ ${config.fabricLoaderMin}）`
                          : `Prepare MC ${config.mcVersion} (Fabric ≥ ${config.fabricLoaderMin})`}
                      </strong>
                      <span className="install-step-desc">
                        {lang === "zh"
                          ? "先於啟動器安裝對應版本並至少開啟一次；未裝啟動器可按下方「各啟動器安裝指南」逐步跟做。"
                          : "Install the matching version and launch it once; if you need a launcher, follow the Launcher Guides below."}
                      </span>
                    </div>
                  </li>
                  <li>
                    <span className="install-step-num" aria-hidden="true">2</span>
                    <div className="install-step-content">
                      <strong className="install-step-heading">
                        {lang === "zh" ? "完全關閉啟動器" : "Fully close your launcher"}
                      </strong>
                      <span className="install-step-desc">
                        {lang === "zh"
                          ? "避免設定檔被佔用而寫入失敗；安裝程式會自動繼承原有按鍵與伺服器清單，絕不觸碰世界存檔。"
                          : "Prevents locked config files; the installer preserves your keybinds & server list and never touches worlds."}
                      </span>
                    </div>
                  </li>
                  <li>
                    <span className="install-step-num" aria-hidden="true">3</span>
                    <div className="install-step-content">
                      <strong className="install-step-heading">
                        {lang === "zh" ? "複製下方指令並執行" : "Copy and run the command below"}
                      </strong>
                      <span className="install-step-desc">
                        {lang === "zh"
                          ? "Windows 使用 PowerShell、macOS／Linux 使用終端機；依畫面提示選擇啟動器與記憶體即可完成，並會建立桌面管理器（日後啟動自動同步，無需重跑指令）。"
                          : "Use PowerShell on Windows, or Terminal on macOS/Linux. Follow the prompts to pick your launcher and RAM; a desktop manager is created and future launches auto-sync."}
                      </span>
                    </div>
                  </li>
                </ol>
              </div>

              {(() => {
                // Unified OS order everywhere: Windows -> macOS -> Linux
                const baseOsList = [
                  {
                    key: "windows" as const,
                    vis: installWinVis,
                    cmd: config.winInstallCmd,
                    label: t.winInstallLabel,
                    Icon: WindowsIcon,
                    iconSize: 15,
                    helpSummary: t.winHelpSummary,
                    step1: t.winHelpStep1,
                    step2: t.winHelpStep2,
                    zhName: "Windows",
                    enName: "Windows"
                  },
                  {
                    key: "macos" as const,
                    vis: installMacVis,
                    cmd: config.macInstallCmd,
                    label: t.macInstallLabel,
                    Icon: AppleIcon,
                    iconSize: 16,
                    helpSummary: t.macHelpSummary,
                    step1: t.macHelpStep1,
                    step2: t.macHelpStep2,
                    zhName: "macOS",
                    enName: "macOS"
                  },
                  {
                    key: "linux" as const,
                    vis: installLinuxVis,
                    cmd: config.linuxInstallCmd || "",
                    label: t.linuxInstallLabel,
                    Icon: LinuxIcon,
                    iconSize: 16,
                    helpSummary: t.linuxHelpSummary,
                    step1: t.linuxHelpStep1,
                    step2: t.linuxHelpStep2,
                    zhName: "Linux",
                    enName: "Linux"
                  }
                ].map((o) => {
                  const hidden = Boolean(o.vis && !o.vis.visible && o.vis.displayMode === "hidden");
                  const notice = o.vis && !o.vis.visible && o.vis.displayMode === "notice" ? o.vis : null;
                  return {
                    ...o,
                    hidden,
                    notice,
                    unlocked: !hidden && !notice && Boolean(o.cmd),
                    detected: detectedOs === o.key
                  };
                });

                const canPendingSuggest = Boolean(config.suggestionBoard?.allowSubmitRoles?.includes("pending"));

                const buildPendingNote = () => {
                  const unlockedOs = baseOsList.filter((o) => o.unlocked);
                  const lockedOs = baseOsList.filter((o) => !o.hidden && !o.unlocked);
                  if (lang === "zh") {
                    const installPart =
                      unlockedOs.length === 0
                        ? "一鍵安裝指令暫未對待批核帳號開放"
                        : lockedOs.length === 0
                          ? "你現已可先安裝並同步模組"
                          : `你現已可使用 ${unlockedOs.map((o) => o.zhName).join("、")} 安裝指令（${lockedOs.map((o) => o.zhName).join("、")} 指令暫未開放）`;
                    const suggestPart = canPendingSuggest
                      ? "並已可於建議板提交建議與問題回報。"
                      : "待批核後即可提交建議與問題回報。";
                    return `帳號待管理員批核中：${installPart}；${suggestPart}`;
                  }
                  const installPartEn =
                    unlockedOs.length === 0
                      ? "one-line install commands are currently locked for pending accounts"
                      : lockedOs.length === 0
                        ? "you can already install & sync the modpack"
                        : `the ${unlockedOs.map((o) => o.enName).join(" / ")} install command is available (${lockedOs.map((o) => o.enName).join(" / ")} is currently locked)`;
                  const suggestPartEn = canPendingSuggest
                    ? "and you can already submit suggestions on the Board."
                    : "suggestion submissions unlock once approved.";
                  return `Account pending approval: ${installPartEn}; ${suggestPartEn}`;
                };

                const pendingBanner =
                  user?.status === "pending" ? (
                    <div className="install-pending-bar">
                      <ClockIcon size={14} />
                      <span>{buildPendingNote()}</span>
                    </div>
                  ) : null;

                const shown = baseOsList.filter((o) => !o.hidden);
                if (shown.length === 0) {
                  return pendingBanner;
                }

                const allNotice = shown.length === baseOsList.length && shown.every((o) => o.notice);
                if (allNotice && terminalMerge?.enabled) {
                  return (
                    <>
                      {pendingBanner}
                      <div className="cmd-card-locked-merged">
                        <VisibilityNoticeOverlay
                          lang={lang}
                          theme="dark"
                          hideMessage={Boolean(terminalMerge.hideMessage)}
                          messageZh={terminalMerge.messageZh}
                          messageEn={terminalMerge.messageEn}
                          variant="commands"
                          action={renderLockAuthActions(Boolean(terminalMerge.showAuthButtons))}
                        />
                      </div>
                    </>
                  );
                }

                const renderOsCard = (o: (typeof baseOsList)[number], isHero = false) => {
                  const Icon = o.Icon;
                  if (o.notice) {
                    return (
                      <div key={o.key} className="cmd-card cmd-card-locked">
                        <div className="cmd-header">
                          <span className="cmd-title">
                            <Icon size={o.iconSize} />
                            <span>{o.label}</span>
                          </span>
                          <span className="cmd-locked-badge">
                            <LockIcon size={12} aria-hidden="true" />
                            <span>{lang === "zh" ? "已鎖定" : "Locked"}</span>
                          </span>
                        </div>
                        <VisibilityNoticeOverlay
                          lang={lang}
                          theme="dark"
                          hideMessage={o.notice.hideMessage}
                          messageZh={o.notice.messageZh}
                          messageEn={o.notice.messageEn}
                          variant="terminal"
                          action={renderLockAuthActions(o.notice.showAuthButtons)}
                        />
                      </div>
                    );
                  }
                  if (!o.cmd) return null;
                  if (isHero) {
                    return (
                      <div key={o.key} className="cmd-card cmd-card-detected cmd-card-hero">
                        <div className="cmd-detected-strip">
                          <span>
                            {lang === "zh"
                              ? `✨ 已偵測到你的裝置：${o.zhName}`
                              : `✨ Detected for your device: ${o.enName}`}
                          </span>
                        </div>
                        <div className="cmd-card-hero-body">
                          <div className="cmd-header">
                            <span className="cmd-title cmd-title-hero">
                              <Icon size={o.iconSize + 2} />
                              <span>{o.label}</span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm btn-cmd-hero-copy btn-nowrap"
                              onClick={() => onCopy(o.cmd, o.label)}
                            >
                              <CopyIcon size={14} />
                              <span>{t.copy}</span>
                            </button>
                          </div>
                          <pre className="cmd-code cmd-code-hero">
                            <code>{o.cmd}</code>
                          </pre>
                          <details className="install-help">
                            <summary className="install-help-summary">
                              <span>{o.helpSummary}</span>
                              <ChevronDownIcon size={14} className="details-chevron" />
                            </summary>
                            <ol className="install-help-steps">
                              <li>{o.step1}</li>
                              <li>{o.step2}</li>
                            </ol>
                          </details>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={o.key} className="cmd-card">
                      <div className="cmd-header">
                        <span className="cmd-title">
                          <Icon size={o.iconSize} />
                          <span>{o.label}</span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary btn-nowrap"
                          onClick={() => onCopy(o.cmd, o.label)}
                        >
                          <CopyIcon size={13} />
                          <span>{t.copy}</span>
                        </button>
                      </div>
                      <pre className="cmd-code">
                        <code>{o.cmd}</code>
                      </pre>
                      <details className="install-help">
                        <summary className="install-help-summary">
                          <span>{o.helpSummary}</span>
                          <ChevronDownIcon size={14} className="details-chevron" />
                        </summary>
                        <ol className="install-help-steps">
                          <li>{o.step1}</li>
                          <li>{o.step2}</li>
                        </ol>
                      </details>
                    </div>
                  );
                };

                // Scheme C: Desktop detected OS & unlocked -> full-width hero card + 2-column grid for others
                const heroDetectedOs = shown.find((o) => o.detected && o.unlocked);
                if (heroDetectedOs) {
                  const otherOsList = shown.filter((o) => o.key !== heroDetectedOs.key);
                  return (
                    <>
                      {pendingBanner}
                      <div className="install-scheme-c">
                        {renderOsCard(heroDetectedOs, true)}
                        {otherOsList.length > 0 && (
                          <div className="install-others-section">
                            <div className="install-others-heading">
                              {lang === "zh" ? "其他作業系統" : "Other Operating Systems"}
                            </div>
                            <div
                              className="install-grid install-grid-others"
                              style={otherOsList.length === 1 ? { gridTemplateColumns: "1fr" } : undefined}
                            >
                              {otherOsList.map((o) => renderOsCard(o, false))}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  );
                }

                // Mobile/tablet or detected OS locked: keep uniform equal grid with NO detected banner/badge
                return (
                  <>
                    {pendingBanner}
                    <div
                      className="install-grid"
                      style={
                        shown.length === 1
                          ? { gridTemplateColumns: "1fr" }
                          : shown.length === 3
                            ? { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }
                            : undefined
                      }
                    >
                      {shown.map((o) => renderOsCard(o, false))}
                    </div>
                  </>
                );
              })()}

              {/* Standalone Launcher Guide Entry outside individual OS cards with live status summary */}
              <div className="launcher-entry-card">
                <div className="launcher-entry-meta">
                  <div className="launcher-entry-title-row">
                    <BookOpenIcon size={16} />
                    <strong>
                      {lang === "zh" ? "各啟動器安裝指南及支援狀態" : "Launcher Guides & Support Status"}
                    </strong>
                  </div>
                  <span className="launcher-entry-summary">
                    {lang === "zh"
                      ? `支援 ${launcherTotal} 款（${launcherAutoCount} 款全自動 · 已實測 ${launcherVerifiedCount} 款）`
                      : `${launcherTotal} Launchers (${launcherAutoCount} Auto · ${launcherVerifiedCount} Verified)`}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap launcher-guide-trigger"
                  onClick={() => setLauncherGuideOpen(true)}
                >
                  <span>{lang === "zh" ? "查看指南 →" : "Open Guides →"}</span>
                </button>
              </div>
            </>
          )}
        </section>
      )}

      <LauncherGuideModal
        open={launcherGuideOpen}
        lang={lang}
        config={config}
        hideSuggestionsLink={isSuggestionsHidden}
        showDevicesFaqLink={showDevicesFaqLink}
        onOpenDevicesFaq={onOpenDevicesFaq}
        onClose={() => setLauncherGuideOpen(false)}
        onCopy={onCopy}
        onGoSuggestions={onGoSuggestions}
      />

      {/* Live Mods & Resource Packs Inventory */}
      {!(isModsHidden && isRpsHidden) && (
        <section className="card" data-help-section="home:pack">
          {(() => {
            const activeBanner =
              tab === "mods"
                ? !modsVis || modsVis.visible
                  ? pack?.pinnedNotices?.mods
                  : undefined
                : !rpsVis || rpsVis.visible
                  ? pack?.pinnedNotices?.resourcepacks
                  : undefined;
            if (!activeBanner || !activeBanner.enabled) return null;
            const text =
              lang === "zh"
                ? activeBanner.messageZh || activeBanner.messageEn
                : activeBanner.messageEn || activeBanner.messageZh;
            if (!text) return null;
            return (
              <div className={`pinned-notice-banner tone-${activeBanner.tone}`} role="note">
                <span>{text}</span>
              </div>
            );
          })()}

          <div className="section-toolbar pack-toolbar">
            <div className="tablist pack-tablist" role="tablist" aria-label="Pack Inventory">
              {!isModsHidden && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "mods"}
                  className={`tab-btn ${tab === "mods" ? "active" : ""}`}
                  onClick={() => setTab("mods")}
                >
                  <span>{t.tabMods}</span>
                  {(!modsVis || modsVis.visible) && (
                    <span className="count-pill">{pack?.mods.length ?? 0}</span>
                  )}
                </button>
              )}
              {!isRpsHidden && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "rps"}
                  className={`tab-btn ${tab === "rps" ? "active" : ""}`}
                  onClick={() => setTab("rps")}
                >
                  <span>{t.tabRps}</span>
                  {(!rpsVis || rpsVis.visible) && (
                    <span className="count-pill">{pack?.resourcePacks.length ?? 0}</span>
                  )}
                </button>
              )}
            </div>

            {((tab === "mods" && (!modsVis || modsVis.visible)) ||
              (tab === "rps" && (!rpsVis || rpsVis.visible))) && (
              <div className="toolbar-actions pack-toolbar-actions">
                <input
                  type="search"
                  className="input input-sm pack-search-input"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={t.searchFilterPlaceholder}
                  aria-label={t.searchFilterPlaceholder}
                />
                <button
                  type="button"
                  className={`btn btn-sm btn-nowrap ${filterPanelOpen || activeFilterCount > 0 ? "btn-secondary" : "btn-ghost"}`}
                  aria-expanded={filterPanelOpen}
                  onClick={() => setFilterPanelOpen((prev) => !prev)}
                >
                  <SlidersIcon size={13} />
                  <span>
                    {lang === "zh" ? "篩選" : "Filter"}
                    {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  onClick={onRefresh}
                  disabled={loading}
                >
                  <RefreshIcon size={13} />
                  <span>{loading ? t.loading : t.refresh}</span>
                </button>
              </div>
            )}
          </div>

          {/* Collapsible Instant Multi-Select Filter Panel */}
          {filterPanelOpen &&
            ((tab === "mods" && (!modsVis || modsVis.visible)) ||
              (tab === "rps" && (!rpsVis || rpsVis.visible))) && (
              <div className="pack-filter-panel" role="region" aria-label={lang === "zh" ? "進階篩選" : "Filter Options"}>
                {tab === "mods" ? (
                  <>
                    <div className="pack-filter-row">
                      <span className="pack-filter-label">{lang === "zh" ? "安裝環境" : "Environment"}</span>
                      <div className="pack-filter-chips">
                        {(["both", "client", "server"] as const).map((sideKey) => (
                          <button
                            key={sideKey}
                            type="button"
                            className={`filter-pill ${selectedSides.includes(sideKey) ? "active" : ""}`}
                            onClick={() => toggleArr(selectedSides, sideKey, setSelectedSides)}
                          >
                            {sideKey === "both" ? t.sideBoth : sideKey === "client" ? t.sideClient : t.sideServerShort}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pack-filter-row">
                      <span className="pack-filter-label">{lang === "zh" ? "安裝模式" : "Install Mode"}</span>
                      <div className="pack-filter-chips">
                        <button
                          type="button"
                          className={`filter-pill ${selectedModes.includes("required") ? "active" : ""}`}
                          onClick={() => toggleArr(selectedModes, "required", setSelectedModes)}
                        >
                          {lang === "zh" ? "必裝" : "Required"}
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${selectedModes.includes("optional") ? "active" : ""}`}
                          onClick={() => toggleArr(selectedModes, "optional", setSelectedModes)}
                        >
                          {t.optionalModBadge}
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${onlyMtr3Locked ? "active" : ""}`}
                          onClick={() => setOnlyMtr3Locked((prev) => !prev)}
                        >
                          MTR 3.2.2
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="pack-filter-row">
                    <span className="pack-filter-label">{lang === "zh" ? "套用方式" : "Apply Mode"}</span>
                    <div className="pack-filter-chips">
                      <button
                        type="button"
                        className={`filter-pill ${selectedRpModes.includes("auto") ? "active" : ""}`}
                        onClick={() => toggleArr(selectedRpModes, "auto", setSelectedRpModes)}
                      >
                        {t.rpAuto}
                      </button>
                      <button
                        type="button"
                        className={`filter-pill ${selectedRpModes.includes("optional") ? "active" : ""}`}
                        onClick={() => toggleArr(selectedRpModes, "optional", setSelectedRpModes)}
                      >
                        {t.rpOptional}
                      </button>
                    </div>
                  </div>
                )}

                {categories.length > 0 && (
                  <div className="pack-filter-row">
                    <span className="pack-filter-label">{lang === "zh" ? "分類" : "Category"}</span>
                    <div className="pack-filter-chips">
                      {categories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          className={`filter-pill ${selectedCategories.includes(cat.id) ? "active" : ""}`}
                          onClick={() => toggleArr(selectedCategories, cat.id, setSelectedCategories)}
                        >
                          {lang === "zh" ? cat.nameZh : cat.nameEn}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(activeFilterCount > 0 || filter.trim()) && (
                  <div className="pack-filter-actions">
                    <button type="button" className="btn btn-xs btn-ghost" onClick={clearAllFilters}>
                      {lang === "zh" ? "清除篩選" : "Clear Filters"}
                    </button>
                  </div>
                )}
              </div>
            )}

          {tab === "mods" ? (
            modsVis && !modsVis.visible && modsVis.displayMode === "notice" ? (
              <VisibilityNoticeOverlay
                lang={lang}
                hideMessage={modsVis.hideMessage}
                messageZh={modsVis.messageZh}
                messageEn={modsVis.messageEn}
                variant="grid"
                action={renderLockAuthActions(modsVis.showAuthButtons)}
              />
            ) : loading && !pack ? (
              <div className="empty-state">{t.loading}</div>
            ) : (filter.trim() || activeFilterCount > 0) && filteredMods.length === 0 ? (
              <div className="empty-state empty-search-state" role="status">
                <p>{t.noSearchResults}</p>
                <button type="button" className="btn btn-sm btn-secondary btn-nowrap" onClick={clearAllFilters}>
                  {t.clearSearchBtn}
                </button>
              </div>
            ) : (
              <div className="inventory-grid">
                {(() => {
                  const entries = pack?.displayEntries?.mods;
                  const hasActiveFilter = Boolean(filter.trim() || activeFilterCount > 0);
                  if (!entries || hasActiveFilter) {
                    return filteredMods.map(renderModCard);
                  }
                  return entries.map((entry) => {
                    if (entry.kind === "category_header") {
                      return (
                        <div key={entry.token} className="item-category-header" role="heading" aria-level={3}>
                          <span className="item-category-title">
                            {lang === "zh" ? entry.nameZh : entry.nameEn}
                          </span>
                          <span className="badge badge-neutral">{entry.count}</span>
                        </div>
                      );
                    }
                    if (entry.kind === "locked_group") {
                      return (
                        <article
                          key={entry.token}
                          className="item-card item-card-locked-merged"
                          aria-label={
                            lang === "zh" ? `${entry.count} 個籌備中項目` : `${entry.count} items in preparation`
                          }
                        >
                          <div className="item-locked-inner">
                            <span className="item-locked-icon" aria-hidden="true">
                              🔒
                            </span>
                            <strong className="item-locked-title">
                              {lang === "zh" ? entry.messageZh : entry.messageEn}
                            </strong>
                          </div>
                        </article>
                      );
                    }
                    if (entry.kind === "locked") {
                      return (
                        <article
                          key={entry.token}
                          className="item-card item-card-locked"
                          aria-label={entry.hideMessage ? (lang === "zh" ? "內容已鎖定" : "Content locked") : undefined}
                        >
                          <div className="item-locked-inner">
                            <span className="item-locked-icon" aria-hidden="true">
                              🔒
                            </span>
                            {!entry.hideMessage && (entry.messageZh || entry.messageEn) && (
                              <span className="item-locked-msg">
                                {lang === "zh" ? entry.messageZh : entry.messageEn}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    }
                    return renderModCard(entry.item);
                  });
                })()}
              </div>
            )
          ) : rpsVis && !rpsVis.visible && rpsVis.displayMode === "notice" ? (
            <VisibilityNoticeOverlay
              lang={lang}
              hideMessage={rpsVis.hideMessage}
              messageZh={rpsVis.messageZh}
              messageEn={rpsVis.messageEn}
              variant="grid"
              action={renderLockAuthActions(rpsVis.showAuthButtons)}
            />
          ) : loading && !pack ? (
            <div className="empty-state">{t.loading}</div>
          ) : (pack?.resourcePacks.length || 0) === 0 && !(pack?.displayEntries?.resourcePacks?.length) ? (
            <div className="empty-state">{t.noRpsYet}</div>
          ) : (filter.trim() || activeFilterCount > 0) && filteredRps.length === 0 ? (
            <div className="empty-state empty-search-state" role="status">
              <p>{t.noSearchResults}</p>
              <button type="button" className="btn btn-sm btn-secondary btn-nowrap" onClick={clearAllFilters}>
                {t.clearSearchBtn}
              </button>
            </div>
          ) : (
            <div className="inventory-grid">
              {(() => {
                const entries = pack?.displayEntries?.resourcePacks;
                const hasActiveFilter = Boolean(filter.trim() || activeFilterCount > 0);
                if (!entries || hasActiveFilter) {
                  return filteredRps.map(renderRpCard);
                }
                return entries.map((entry) => {
                  if (entry.kind === "category_header") {
                    return (
                      <div key={entry.token} className="item-category-header" role="heading" aria-level={3}>
                        <span className="item-category-title">
                          {lang === "zh" ? entry.nameZh : entry.nameEn}
                        </span>
                        <span className="badge badge-neutral">{entry.count}</span>
                      </div>
                    );
                  }
                  if (entry.kind === "locked_group") {
                    return (
                      <article
                        key={entry.token}
                        className="item-card item-card-locked-merged"
                        aria-label={
                          lang === "zh" ? `${entry.count} 個籌備中項目` : `${entry.count} items in preparation`
                        }
                      >
                        <div className="item-locked-inner">
                          <span className="item-locked-icon" aria-hidden="true">
                            🔒
                          </span>
                          <strong className="item-locked-title">
                            {lang === "zh" ? entry.messageZh : entry.messageEn}
                          </strong>
                        </div>
                      </article>
                    );
                  }
                  if (entry.kind === "locked") {
                    return (
                      <article
                        key={entry.token}
                        className="item-card item-card-locked"
                        aria-label={entry.hideMessage ? (lang === "zh" ? "內容已鎖定" : "Content locked") : undefined}
                      >
                        <div className="item-locked-inner">
                          <span className="item-locked-icon" aria-hidden="true">
                            🔒
                          </span>
                          {!entry.hideMessage && (entry.messageZh || entry.messageEn) && (
                            <span className="item-locked-msg">
                              {lang === "zh" ? entry.messageZh : entry.messageEn}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  }
                  return renderRpCard(entry.item);
                });
              })()}
            </div>
          )}
        </section>
      )}

      {/* Compact Bottom Changelog (latest 3 summary rows + View Full Changelog Modal) */}
      {!changelogHidden && (
        <section className="card compact-changelog-card" data-help-section="home:changelog">
          <div className="compact-changelog-head">
            <div className="row-gap">
              <ClockIcon size={16} className="faq-icon" />
              <h2 className="compact-changelog-title">
                {lang === "zh" ? "近期更新紀錄" : "Recent Updates"}
              </h2>
            </div>
            <button
              type="button"
              className="btn-link-inline btn-nowrap"
              onClick={() => {
                setChangelogModalOpen(true);
                if (changelogPage === 0 && !changelogLoading) {
                  void loadChangelog(1, false, effectiveChangelogMode);
                }
              }}
            >
              {lang === "zh" ? "查看全部更新紀錄 →" : "View Full Changelog →"}
            </button>
          </div>

          {changelogLoading && summaryItems.length === 0 ? (
            <p className="muted-sm" style={{ margin: 0 }}>
              {t.loading}
            </p>
          ) : summaryItems.length === 0 ? (
            <p className="muted-sm" style={{ margin: 0 }}>
              {lang === "zh" ? "目前暫無模組或資源包更新紀錄。" : "No mod or resource pack updates yet."}
            </p>
          ) : (
            <ul className="compact-changelog-list">
              {summaryItems.slice(0, 3).map((entry) => {
                const summaryText = lang === "zh" ? entry.summaryZh : entry.summaryEn;
                const detailsList = lang === "zh" ? entry.changesZh : entry.changesEn;
                const dateLabel = new Date(entry.createdAt).toLocaleDateString(
                  lang === "zh" ? "zh-HK" : "en-US",
                  {
                    timeZone: "Asia/Hong_Kong",
                    month: "short",
                    day: "numeric"
                  }
                );
                return (
                  <li key={entry.id} className="compact-changelog-row">
                    <details className="compact-changelog-row-details">
                      <summary className="compact-changelog-row-summary">
                        <span className="compact-changelog-row-main">
                          <span className="compact-changelog-date">{dateLabel}</span>
                          <span className="compact-changelog-summary">{summaryText}</span>
                        </span>
                        <ChevronDownIcon size={15} className="compact-changelog-chevron" aria-hidden="true" />
                      </summary>
                      <div className="compact-changelog-body">
                        {detailsList && detailsList.length > 0 ? (
                          <ul className="changelog-modal-bullets">
                            {detailsList.map((line, idx) => (
                              <li key={idx}>{line}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="compact-changelog-body-text">{summaryText}</p>
                        )}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Full Changelog History Modal */}
      <ModalDialog
        open={changelogModalOpen}
        onClose={() => setChangelogModalOpen(false)}
        title={lang === "zh" ? "全部更新紀錄" : "Full Changelog"}
        closeLabel={t.close}
        size="wide"
      >
        <div className="stack-md">
          {isDevMode && (
            <div className="seg-control" role="tablist" aria-label="Changelog Mode">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveChangelogMode === "summary"}
                className={`seg-btn ${effectiveChangelogMode === "summary" ? "active" : ""}`}
                onClick={() => handleSwitchChangelogMode("summary")}
              >
                {lang === "zh" ? "白話更新" : "Summary"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveChangelogMode === "git"}
                className={`seg-btn ${effectiveChangelogMode === "git" ? "active" : ""}`}
                onClick={() => handleSwitchChangelogMode("git")}
              >
                {lang === "zh" ? "Git 提交" : "Git Commits"}
              </button>
            </div>
          )}

          {changelogError && (
            <div className="alert alert-danger" role="alert">
              {changelogError}
            </div>
          )}

          {effectiveChangelogMode === "git" ? (
            changelogLoading && gitItems.length === 0 ? (
              <p className="muted-note">{t.loading}</p>
            ) : gitItems.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "暫無 Git 提交紀錄。" : "No Git commits yet."}</p>
            ) : (
              <div className="stack-sm">
                {gitItems.map((c) => (
                  <div key={c.sha} className="changelog-modal-item">
                    <div className="row-between wrap-row">
                      <a href={c.url} target="_blank" rel="noreferrer" className="text-link">
                        <strong>{c.message}</strong>
                        <ExternalLinkIcon size={12} />
                      </a>
                      <span className="muted-xs mono">
                        {c.shortSha} ·{" "}
                        {new Date(c.date).toLocaleString(lang === "zh" ? "zh-HK" : "en-US", {
                          timeZone: "Asia/Hong_Kong"
                        })}
                      </span>
                    </div>
                  </div>
                ))}
                {changelogHasMore && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={changelogLoading}
                    onClick={() => void loadChangelog(changelogPage + 1, true, "git")}
                  >
                    {changelogLoading ? t.loadingMore : lang === "zh" ? "載入更多更新紀錄" : "Load More Updates"}
                  </button>
                )}
              </div>
            )
          ) : changelogLoading && summaryItems.length === 0 ? (
            <p className="muted-note">{t.loading}</p>
          ) : summaryItems.length === 0 ? (
            <p className="muted-note">
              {lang === "zh" ? "目前暫無模組或資源包更新紀錄。" : "No mod or resource pack updates yet."}
            </p>
          ) : (
            <div className="stack-sm">
              {summaryItems.map((entry) => {
                const summaryText = lang === "zh" ? entry.summaryZh : entry.summaryEn;
                const detailsList = (lang === "zh" ? entry.changesZh : entry.changesEn) || [];
                const displayTitle = buildChangelogDisplayTitle(summaryText, detailsList, lang);
                const normForCompare = (s: string) =>
                  s.replace(/[\s，,、。．.!！；;：:]+/g, "").toLowerCase();
                const normTitle = normForCompare(displayTitle);
                const rawPreview =
                  detailsList.length > 2
                    ? lang === "zh"
                      ? `${detailsList.slice(0, 2).join("、")} 等共 ${detailsList.length} 項變動`
                      : `${detailsList.slice(0, 2).join(", ")} (${detailsList.length} changes total)`
                    : detailsList.length > 0
                      ? detailsList.join(lang === "zh" ? "、" : ", ")
                      : "";
                const isShortDuplicate =
                  Boolean(rawPreview) &&
                  (normForCompare(rawPreview) === normTitle ||
                    (detailsList.length <= 2 &&
                      detailsList.every((line) => {
                        const nLine = normForCompare(line);
                        return nLine && normTitle.includes(nLine);
                      })));
                const previewText = isShortDuplicate ? "" : rawPreview;
                return (
                  <details key={entry.id} className="changelog-modal-details">
                    <summary className="changelog-modal-summary">
                      <span className="changelog-modal-summary-main">
                        <span className="changelog-modal-summary-top">
                          <strong className="changelog-modal-title">{displayTitle}</strong>
                          <span className="changelog-modal-date">
                            {new Date(entry.createdAt).toLocaleString(lang === "zh" ? "zh-HK" : "en-US", {
                              timeZone: "Asia/Hong_Kong"
                            })}
                          </span>
                        </span>
                        {previewText && <span className="changelog-modal-preview">{previewText}</span>}
                      </span>
                      <span className="changelog-modal-summary-actions">
                        {isOwner && !isPreviewing && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost btn-danger-text btn-nowrap"
                            disabled={isOffline || deletingChangelogId === entry.id}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleDeleteChangelog(entry.id);
                            }}
                            title={lang === "zh" ? "刪除此條更新紀錄" : "Delete changelog entry"}
                          >
                            <TrashIcon size={12} />
                            <span>{lang === "zh" ? "刪除" : "Delete"}</span>
                          </button>
                        )}
                        <ChevronDownIcon size={16} className="changelog-modal-chevron" aria-hidden="true" />
                      </span>
                    </summary>
                    {detailsList.length > 0 && (
                      <ul className="changelog-modal-bullets">
                        {detailsList.map((line, idx) => (
                          <li key={idx}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </details>
                );
              })}
              {changelogHasMore && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={changelogLoading}
                  onClick={() => void loadChangelog(changelogPage + 1, true, "summary")}
                >
                  {changelogLoading ? t.loadingMore : lang === "zh" ? "載入更多更新紀錄" : "Load More Updates"}
                </button>
              )}
            </div>
          )}
        </div>
      </ModalDialog>
    </div>
  );
}
