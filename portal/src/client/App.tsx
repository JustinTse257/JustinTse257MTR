import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../shared/portalChangelog";
import type {
  BatchOperation,
  FeedbackSubType,
  Lang,
  PackInventory,
  PortalConfig,
  PublicDraftPoll,
  PublicUser,
  ServerConnectionResponse,
  SiteFaqContext,
  SuggestionItem,
  VisibilityMap
} from "../shared/types";
import { DEFAULT_SITE_CONTENT, PRESET_DEVICES_FAQ_ID } from "../shared/visibilityDefaults";
import { api, ApiError, getPreviewAsHeader, setPreviewAsHeader } from "./api";
import { AdminDashboard } from "./components/AdminDashboard";
import { AnnouncementBar } from "./components/AnnouncementBar";
import { Avatar } from "./components/Avatar";
import { HelpCenterDrawer } from "./components/HelpCenterDrawer";
import {
  ChevronDownIcon,
  ClockIcon,
  CloseIcon,
  CopyIcon,
  ExternalLinkIcon,
  HelpCircleIcon,
  LogOutIcon,
  RefreshIcon,
  ShareIcon,
  SlidersIcon,
  WifiOffIcon
} from "./components/Icons";
import { ModalDialog } from "./components/ModalDialog";
import { ProfileSettingsModal } from "./components/ProfileSettingsModal";
import { PublicHome } from "./components/PublicHome";
import { SuggestionsView } from "./components/SuggestionsView";
import { ViewAsSelect } from "./components/ViewAsSelect";
import { VisibilityNoticeOverlay } from "./components/VisibilityNoticeOverlay";
import { getDict, loadSavedLang, saveLang, SITE_NAMES } from "./i18n";
import {
  clearCachedDisplayUser,
  clearPendingDevMode,
  getPendingDevMode,
  hasPendingLogout,
  loadCachedDisplayUser,
  saveCachedDisplayUser,
  setPendingDevMode,
  dismissMcIdBanner,
  isMcIdBannerDismissed,
  readLocalPendingQueue,
  setPendingLogout,
  writeLocalPendingQueue
} from "./offlineAuth";
import { clearAllRamCache } from "./ramCache";
import {
  clearOfflineCaches,
  getLastReloadedVersionKey,
  resolveVersionUpdateAction,
  setLastReloadedVersionKey
} from "./sw";
import { getPreviewPresetLabel, resolvePreviewDisplayLabel } from "../shared/previewLabel";

export interface SuggestionPrefillRequest {
  tab?: "mod" | "resourcepack" | "mod-update" | "feedback";
  subType?: FeedbackSubType;
  targetName?: string;
}

const PRIMARY_PORTAL_ORIGIN = "https://justintse257mtr-server-web.jt257.is-a.dev";
const BACKUP_PORTAL_ORIGIN = "https://justintse257mtr-server-web.pages.dev";
const PRIMARY_PORTAL_URL = `${PRIMARY_PORTAL_ORIGIN}/`;
const BACKUP_PORTAL_URL = `${BACKUP_PORTAL_ORIGIN}/`;

const BUILD_COMMIT_SHA: string =
  typeof __PORTAL_COMMIT_SHA__ === "string" ? __PORTAL_COMMIT_SHA__ : "";

const DEFAULT_CONFIG: PortalConfig = {
  siteNameZh: SITE_NAMES.zh,
  siteNameEn: SITE_NAMES.en,
  mcVersion: "1.19.4",
  fabricLoaderMin: "0.18.4",
  mtrVersion: "3.2.2-hotfix-1",
  macInstallCmd: "",
  linuxInstallCmd: "",
  winInstallCmd: "",
  inviteRequired: false,
  repoUrl: "https://github.com/JustinTse257/JustinTse257MTR",
  aternosModsUrl: "https://aternos.org/content/",
  portalVersion: CURRENT_PORTAL_VERSION
};

function isStaffUser(user: PublicUser | null): boolean {
  return user?.role === "owner" || user?.role === "admin";
}

const EASTER_EGG_IDLE_MS = 1800;

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadSavedLang());
  const t = getDict(lang);

  const [page, setPage] = useState<"home" | "suggestions" | "admin">("home");
  const [adminInitialTab, setAdminInitialTab] = useState<"members" | "modrinth" | "external" | "manage" | "review">(
    "members"
  );
  const [suggestionPrefill, setSuggestionPrefill] = useState<SuggestionPrefillRequest | null>(null);

  const [config, setConfig] = useState<PortalConfig>(DEFAULT_CONFIG);
  const [bootstrapReady, setBootstrapReady] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [pack, setPack] = useState<PackInventory | null>(null);
  const [serverInfo, setServerInfo] = useState<ServerConnectionResponse | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [draftPolls, setDraftPolls] = useState<PublicDraftPoll[]>([]);
  const [loadingPack, setLoadingPack] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [pendingMemberCount, setPendingMemberCount] = useState(0);

  // Cross-device admin pending publish queue (top-level so tab/page switches never drop items)
  const [pendingQueue, setPendingQueue] = useState<BatchOperation[]>(() => readLocalPendingQueue());
  const queueSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Owner-only View As preview state (strictly in-memory; never stored in localStorage)
  const [previewAs, setPreviewAs] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState("");
  const [previewEffectiveUser, setPreviewEffectiveUser] = useState<PublicUser | null>(null);
  const [previewMembers, setPreviewMembers] = useState<PublicUser[]>([]);
  const [previewDraftVisibility, setPreviewDraftVisibility] = useState<VisibilityMap | null>(null);

  // Easter egg: 5 consecutive clicks on Header Logo (idle reset ~1.8s)
  const logoClicksRef = useRef<number[]>([]);
  const logoIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [easterEggOpen, setEasterEggOpen] = useState(false);

  // Top-right Account Dropdown, Footer Share Popover & Subtle Footer Version Changelog Modal
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [shareMenuMounted, setShareMenuMounted] = useState(false);
  const shareMenuRef = useRef<HTMLDivElement>(null);
  const shareBtnRef = useRef<HTMLButtonElement>(null);
  const sharePopoverRef = useRef<HTMLDivElement>(null);
  const shareCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const footerRowRef = useRef<HTMLDivElement>(null);
  const footerMainRef = useRef<HTMLDivElement>(null);
  const footerMetaRef = useRef<HTMLDivElement>(null);
  const footerSepMetaRef = useRef<HTMLSpanElement>(null);
  const footerSepWidthRef = useRef(5);
  const [footerMetaWrapped, setFooterMetaWrapped] = useState(false);
  const [relaySwitching, setRelaySwitching] = useState(false);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const [helpFocusFaqId, setHelpFocusFaqId] = useState<string | null>(null);
  const [activeHomeSection, setActiveHomeSection] = useState<SiteFaqContext>("home:server");

  // Dismissible MC ID prompt banner for approved members without minecraftId
  const [mcIdBannerDismissed, setMcIdBannerDismissed] = useState<boolean>(() => isMcIdBannerDismissed());

  // Unified 2-tab Auth Modal (Sign In / Register — works for Owner, Admin, Approved & Pending members)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [regMinecraftId, setRegMinecraftId] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regAdminNote, setRegAdminNote] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [registeredNotice, setRegisteredNotice] = useState<{
    displayName: string;
    zh: string;
    en: string;
  } | null>(null);

  // Forgot password flow inside Auth Modal
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotName, setForgotName] = useState("");
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotResult, setForgotResult] = useState<{ displayName: string; zh: string; en: string } | null>(null);

  // Profile Settings Modal (both members and staff, includes Sign Out & self password change)
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileFocusPwd, setProfileFocusPwd] = useState(false);
  const [profileFocusMcId, setProfileFocusMcId] = useState(false);

  // Offline status (read-only cached mode)
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [onlineSyncVersion, setOnlineSyncVersion] = useState(0);
  const [usingCachedUser, setUsingCachedUser] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [hasUnsavedAdminChanges, setHasUnsavedAdminChanges] = useState(false);
  const hasUnsavedAdminChangesRef = useRef(false);
  const [pendingUpdateVersion, setPendingUpdateVersion] = useState<string | null>(null);
  const lastVersionCheckAtRef = useRef(0);
  const updateReloadingRef = useRef(false);

  useEffect(() => {
    hasUnsavedAdminChangesRef.current = hasUnsavedAdminChanges;
  }, [hasUnsavedAdminChanges]);

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const showToast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
  }, []);

  const syncPendingQueueToServer = useCallback((nextOps: BatchOperation[], immediate = false) => {
    writeLocalPendingQueue(nextOps);
    if (queueSaveTimerRef.current) {
      clearTimeout(queueSaveTimerRef.current);
      queueSaveTimerRef.current = null;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const persist = () => {
      if (nextOps.length === 0) {
        api.adminClearPendingQueue().catch(() => {});
      } else {
        api.adminSavePendingQueue(nextOps).catch(() => {});
      }
    };
    if (immediate) {
      persist();
    } else {
      queueSaveTimerRef.current = setTimeout(persist, 1100);
    }
  }, []);

  const updatePendingQueue = useCallback(
    (updater: BatchOperation[] | ((prev: BatchOperation[]) => BatchOperation[]), immediate = false) => {
      setPendingQueue((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        syncPendingQueueToServer(next, immediate);
        return next;
      });
    },
    [syncPendingQueueToServer]
  );

  const closeShareMenu = useCallback(() => {
    setShareMenuOpen(false);
    if (shareCloseTimerRef.current) {
      clearTimeout(shareCloseTimerRef.current);
      shareCloseTimerRef.current = null;
    }
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setShareMenuMounted(false);
      return;
    }
    shareCloseTimerRef.current = setTimeout(() => {
      shareCloseTimerRef.current = null;
      setShareMenuMounted(false);
    }, 110);
  }, []);

  const toggleShareMenu = useCallback(() => {
    if (shareMenuOpen) {
      closeShareMenu();
    } else {
      if (shareCloseTimerRef.current) {
        clearTimeout(shareCloseTimerRef.current);
        shareCloseTimerRef.current = null;
      }
      setShareMenuMounted(true);
      setShareMenuOpen(true);
    }
  }, [closeShareMenu, shareMenuOpen]);

  useEffect(() => {
    return () => {
      if (shareCloseTimerRef.current) {
        clearTimeout(shareCloseTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!shareMenuMounted) return;
    const updatePosition = () => {
      const wrapEl = shareMenuRef.current;
      const btnEl = shareBtnRef.current;
      const popEl = sharePopoverRef.current;
      if (!wrapEl || !btnEl || !popEl) return;

      const EDGE_MARGIN = 12;
      const GAP_ABOVE_BTN = 12;
      const TOP_MARGIN = 12;

      const wrapRect = wrapEl.getBoundingClientRect();
      const btnRect = btnEl.getBoundingClientRect();
      const popWidth = popEl.offsetWidth;
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const isCompact = viewportWidth < 640 || viewportHeight <= 500;
      const btnCenterX = btnRect.left + btnRect.width / 2;

      let targetLeft: number;
      if (isCompact) {
        targetLeft = Math.max(EDGE_MARGIN, (viewportWidth - popWidth) / 2);
      } else {
        const idealLeft = btnCenterX - popWidth / 2;
        const maxLeft = Math.max(EDGE_MARGIN, viewportWidth - EDGE_MARGIN - popWidth);
        targetLeft = Math.min(Math.max(idealLeft, EDGE_MARGIN), maxLeft);
      }

      popEl.style.left = `${Math.round((targetLeft - wrapRect.left) * 100) / 100}px`;

      const rawArrowX = btnCenterX - targetLeft;
      const clampedArrowX = Math.min(Math.max(rawArrowX, 18), Math.max(18, popWidth - 18));
      popEl.style.setProperty("--share-arrow-x", `${Math.round(clampedArrowX * 100) / 100}px`);

      const availableAbove = Math.max(120, Math.floor(btnRect.top - GAP_ABOVE_BTN - TOP_MARGIN));
      popEl.style.setProperty("--share-pop-max-h", `${availableAbove}px`);
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition);
      vv?.removeEventListener("resize", updatePosition);
    };
  }, [shareMenuMounted, shareMenuOpen, lang]);

  useEffect(() => {
    if (!accountMenuOpen && !shareMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
      if (shareMenuOpen && shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        closeShareMenu();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (accountMenuOpen) {
          setAccountMenuOpen(false);
          accountTriggerRef.current?.focus();
        }
        if (shareMenuOpen) {
          closeShareMenu();
          shareBtnRef.current?.focus();
        }
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen, shareMenuOpen, closeShareMenu]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    saveLang(lang);
    document.documentElement.lang = lang === "zh" ? "zh-HK" : "en";
    document.title = SITE_NAMES[lang];
  }, [lang]);

  const handleCopy = useCallback(
    async (text: string, label?: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label ? `${t.copied} (${label})` : t.copied, "ok");
      } catch {
        showToast(lang === "zh" ? "無法自動複製，請手動選取複製" : "Clipboard copy failed", "err");
      }
    },
    [lang, showToast, t.copied]
  );

  const handleShareUrl = useCallback(
    async (url: string, label?: string) => {
      // Web Share API strictly passes title + url (no extra body text)
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({ title: t.siteName, url });
          closeShareMenu();
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
        }
      }
      await handleCopy(url, label);
      closeShareMenu();
    },
    [closeShareMenu, handleCopy, t.siteName]
  );

  const handleCopyBothUrls = useCallback(async () => {
    const text =
      lang === "zh"
        ? `${SITE_NAMES.zh}\n主網址：${PRIMARY_PORTAL_URL}\n備用網址：${BACKUP_PORTAL_URL}`
        : `${SITE_NAMES.en}\nPrimary URL: ${PRIMARY_PORTAL_URL}\nBackup URL: ${BACKUP_PORTAL_URL}`;
    await handleCopy(text, lang === "zh" ? "雙網址" : "Both URLs");
    closeShareMenu();
  }, [closeShareMenu, handleCopy, lang]);

  const handleCrossDomainSwitch = useCallback(async () => {
    if (!user || isOffline || relaySwitching) return;
    const isCurrentlyBackup =
      typeof window !== "undefined" && window.location.hostname.endsWith(".pages.dev");
    const targetOrigin = isCurrentlyBackup ? PRIMARY_PORTAL_ORIGIN : BACKUP_PORTAL_ORIGIN;
    setRelaySwitching(true);
    try {
      const res = await api.createAuthRelay(targetOrigin);
      window.location.href = `${res.targetOrigin}/#relay=${encodeURIComponent(res.code)}`;
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : lang === "zh"
            ? "無法建立跨網域登入接力，請稍後再試"
            : "Failed to create cross-domain sign-in handoff",
        "err"
      );
      setRelaySwitching(false);
    }
  }, [isOffline, lang, relaySwitching, showToast, user]);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await api.getConfig();
      setConfig(cfg);
    } catch {
      // keep existing config on transient error
    }
  }, []);

  const loadPack = useCallback(
    async (force = false) => {
      setLoadingPack(true);
      try {
        const inv = await api.getPack(force);
        setPack(inv);
      } catch (err) {
        if (typeof navigator === "undefined" || navigator.onLine) {
          showToast(err instanceof Error ? err.message : "Failed to load pack", "err");
        }
      } finally {
        setLoadingPack(false);
      }
    },
    [showToast]
  );

  const loadServerInfo = useCallback(async () => {
    try {
      const info = await api.getServerInfo();
      setServerInfo(info);
    } catch {
      // keep existing state on transient error
    }
  }, []);

  const loadSuggestions = useCallback(
    async (force = false) => {
      setLoadingSuggestions(true);
      try {
        const res = await api.listSuggestions(force);
        setSuggestions(res.items || []);
      } catch (err) {
        if (typeof navigator === "undefined" || navigator.onLine) {
          showToast(err instanceof Error ? err.message : "Failed to load suggestions", "err");
        }
      } finally {
        setLoadingSuggestions(false);
      }
    },
    [showToast]
  );

  const loadDraftPolls = useCallback(async () => {
    try {
      const res = await api.listDraftPolls();
      setDraftPolls(res.polls || []);
    } catch {
      // keep existing polls on transient error
    }
  }, []);

  const loadSession = useCallback(async () => {
    if (hasPendingLogout()) {
      clearCachedDisplayUser();
      setUser(null);
      setUsingCachedUser(false);
      setPendingMemberCount(0);
      setPreviewAs(null);
      setPreviewLabel("");
      setPreviewAsHeader(null);
      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          await api.logout();
          setPendingLogout(false);
        } catch {
          // Keep pending_logout flag until server logout succeeds
        }
      }
      return null;
    }

    try {
      const pendingDev = getPendingDevMode();
      if (pendingDev !== null && (typeof navigator === "undefined" || navigator.onLine)) {
        try {
          await api.updateProfile({ devMode: pendingDev });
          clearPendingDevMode();
        } catch (syncErr) {
          if (syncErr instanceof ApiError && syncErr.status === 401) {
            clearCachedDisplayUser();
            setUser(null);
            setUsingCachedUser(false);
            setPendingMemberCount(0);
            return null;
          }
          // If network still unavailable, fall through to offline fallback below
        }
      }

      const me = await api.getMe();
      setUser(me.user);
      setUsingCachedUser(false);
      saveCachedDisplayUser(me.user);
      if (isStaffUser(me.user)) {
        api
          .adminListUsers()
          .then((res) => {
            setPendingMemberCount(res.pendingCount);
            if (me.user?.role === "owner") {
              setPreviewMembers(res.users.filter((u) => u.role !== "owner"));
            }
          })
          .catch(() => {});
      } else {
        setPendingMemberCount(0);
        setPreviewMembers([]);
        setPreviewAs(null);
        setPreviewLabel("");
        setPreviewAsHeader(null);
      }
      return me.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearCachedDisplayUser();
        setUser(null);
        setUsingCachedUser(false);
        setPendingMemberCount(0);
        return null;
      }
      const cached = loadCachedDisplayUser();
      if (cached) {
        setUser(cached);
        setUsingCachedUser(true);
        setPendingMemberCount(0);
        return cached;
      }
      setUser(null);
      setUsingCachedUser(false);
      return null;
    }
  }, []);

  const handleApplyUpdate = useCallback(async (targetKey?: string | null) => {
    if (updateReloadingRef.current) return;
    updateReloadingRef.current = true;
    if (targetKey) {
      setLastReloadedVersionKey(targetKey);
    }
    try {
      await clearOfflineCaches();
    } catch {
      // ignore cache clear failure
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      lastVersionCheckAtRef.current = Date.now();
      const boot = await api.getBootstrap();
      setConfig(boot.config);
      // Detect newly deployed portalVersion or commitSha (guarded against infinite reload loops)
      const lastReloadedKey = getLastReloadedVersionKey();
      const decision = resolveVersionUpdateAction({
        currentPortalVersion: CURRENT_PORTAL_VERSION,
        currentCommitSha: BUILD_COMMIT_SHA,
        remotePortalVersion: boot.config.portalVersion,
        remoteCommitSha: boot.config.commitSha,
        lastReloadedKey,
        hasUnsavedAdminChanges: hasUnsavedAdminChangesRef.current
      });
      if (decision.action === "auto-reload" && decision.targetKey) {
        void handleApplyUpdate(decision.targetKey);
        return boot.user;
      }
      if (decision.action === "prompt" && decision.targetKey) {
        setPendingUpdateVersion(decision.targetKey);
      }
      if (boot.previewActive) {
        setPreviewLabel(boot.previewActive.label);
        setPreviewEffectiveUser(boot.effectiveUser ?? null);
      } else {
        setPreviewEffectiveUser(null);
      }
      if (!hasPendingLogout() && getPendingDevMode() === null) {
        setUser(boot.user);
        setUsingCachedUser(false);
        saveCachedDisplayUser(boot.user);
        if (isStaffUser(boot.user)) {
          // Do not overwrite previewMembers while View As preview is active
          if (!getPreviewAsHeader()) {
            api
              .adminListUsers()
              .then((res) => {
                setPendingMemberCount(res.pendingCount);
                if (boot.user?.role === "owner") {
                  setPreviewMembers(res.users.filter((u) => u.role !== "owner"));
                }
              })
              .catch(() => {});
            api
              .adminGetPendingQueue()
              .then((qRes) => {
                if (Array.isArray(qRes.operations)) {
                  setPendingQueue(qRes.operations);
                  writeLocalPendingQueue(qRes.operations);
                }
              })
              .catch(() => {});
          }
        } else {
          setPendingMemberCount(0);
        }
      }
      return boot.user;
    } catch {
      // keep existing state on transient error
      return null;
    }
  }, [handleApplyUpdate]);

  const buildOptimisticPreviewUser = useCallback(
    (value: string | null): PublicUser | null => {
      if (!value || value === "guest") return null;
      if (value === "pending") {
        return {
          id: "preview-pending",
          displayName: getPreviewPresetLabel("pending", lang),
          role: "member",
          status: "pending",
          avatarColor: "#b45309",
          initials: "PP",
          createdAt: ""
        };
      }
      if (value === "approved") {
        return {
          id: "preview-approved",
          displayName: getPreviewPresetLabel("approved", lang),
          role: "member",
          status: "approved",
          avatarColor: "#0f8a52",
          initials: "PM",
          createdAt: ""
        };
      }
      if (value === "admin") {
        return {
          id: "preview-admin",
          displayName: getPreviewPresetLabel("admin", lang),
          role: "admin",
          status: "approved",
          avatarColor: "#1d4ed8",
          initials: "PA",
          createdAt: ""
        };
      }
      if (value.startsWith("user:")) {
        const id = value.slice(5).trim();
        return previewMembers.find((m) => m.id === id) || null;
      }
      return null;
    },
    [lang, previewMembers]
  );

  const applyPreviewAs = useCallback(
    async (value: string | null, label = "", draftVisOverride?: VisibilityMap | null) => {
      if (!user || user.role !== "owner") return;
      const optimisticUser = value ? buildOptimisticPreviewUser(value) : null;
      const resolvedLabel = value
        ? resolvePreviewDisplayLabel(value, lang, {
            effectiveUser: optimisticUser,
            members: previewMembers,
            fallbackLabel: label || value
          })
        : "";
      setPreviewAsHeader(value);
      setPreviewAs(value);
      setPreviewLabel(resolvedLabel);
      setPreviewEffectiveUser(optimisticUser);
      clearAllRamCache();
      setSuggestions([]);
      setDraftPolls([]);
      setServerInfo(null);
      if (draftVisOverride !== undefined) {
        setPreviewDraftVisibility(draftVisOverride);
      } else if (!value) {
        setPreviewDraftVisibility(null);
      }
      if (value && !isStaffUser(optimisticUser) && page === "admin") {
        setPage("home");
      }
      await Promise.all([
        loadBootstrap(),
        loadPack(false),
        loadServerInfo(),
        loadSuggestions(false),
        loadDraftPolls()
      ]);
      if (value) {
        showToast(`${t.viewAsSwitchToastPrefix}${resolvedLabel}`, "ok");
      } else {
        showToast(t.viewAsExitToast, "ok");
      }
    },
    [
      buildOptimisticPreviewUser,
      lang,
      loadBootstrap,
      loadDraftPolls,
      loadPack,
      loadServerInfo,
      loadSuggestions,
      page,
      previewMembers,
      showToast,
      t.viewAsExitToast,
      t.viewAsSwitchToastPrefix,
      user
    ]
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setOnlineSyncVersion((v) => v + 1);
      void loadSession().then(() => {
        void loadBootstrap();
      });
      void loadPack(false);
      void loadServerInfo();
      void loadSuggestions(false);
      void loadDraftPolls();
    };
    const handleOffline = () => setIsOffline(true);
    const handleVisibilityChange = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (Date.now() - lastVersionCheckAtRef.current < 15000) return;
      void loadBootstrap();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadBootstrap, loadDraftPolls, loadPack, loadServerInfo, loadSession, loadSuggestions]);

  useEffect(() => {
    let active = true;
    const initPortal = async () => {
      try {
        // Cross-domain one-time auth relay handoff via #relay=<code>
        if (typeof window !== "undefined") {
          const hashMatch = window.location.hash.match(/^#relay=([a-f0-9]{64})$/i);
          if (hashMatch) {
            const relayCode = hashMatch[1];
            try {
              window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
            } catch {
              // ignore history error
            }
            try {
              const redeemed = await api.redeemAuthRelay(relayCode);
              if (active && redeemed.user) {
                setPendingLogout(false);
                setUser(redeemed.user);
                saveCachedDisplayUser(redeemed.user);
                showToast(
                  lang === "zh" ? "已無縫切換網域並保留登入狀態" : "Switched domain with your session preserved",
                  "ok"
                );
              }
            } catch {
              // Expired or already-consumed relay code; continue normal bootstrap
            }
          }
        }

        if (hasPendingLogout() || getPendingDevMode() !== null) {
          await loadConfig();
          const u = await loadSession();
          if (active && window.location.hash === "#admin-members") {
            setAdminInitialTab("members");
            if (isStaffUser(u)) {
              setPage("admin");
            } else {
              setAuthTab("login");
              setAuthModalOpen(true);
            }
          }
          return;
        }
        const u = await loadBootstrap();
        if (active && window.location.hash === "#admin-members") {
          setAdminInitialTab("members");
          if (isStaffUser(u)) {
            setPage("admin");
          } else {
            setAuthTab("login");
            setAuthModalOpen(true);
          }
        }
      } catch {
        await Promise.allSettled([loadConfig(), loadSession()]);
      } finally {
        if (active) setBootstrapReady(true);
      }
    };
    void initPortal();
    loadPack(false);
    loadServerInfo();
    loadSuggestions(false);
    loadDraftPolls();
    return () => {
      active = false;
    };
  }, [loadBootstrap, loadConfig, loadDraftPolls, loadPack, loadServerInfo, loadSession, loadSuggestions]);

  const effectiveVisibility: VisibilityMap | undefined =
    previewDraftVisibility && user?.role === "owner" ? previewDraftVisibility : config.visibility;
  const maintVis = effectiveVisibility?.site_maintenance;
  const suggestionsVis = effectiveVisibility?.suggestions;
  const isMaintenanceMasked = Boolean(maintVis && !maintVis.visible);
  const isSuggestionsHidden = Boolean(
    isMaintenanceMasked || (suggestionsVis && !suggestionsVis.visible && suggestionsVis.displayMode === "hidden")
  );

  // Redirect away from hidden suggestions page immediately so its existence is not exposed
  useEffect(() => {
    if (page === "suggestions" && isSuggestionsHidden) {
      setPage("home");
    }
  }, [page, isSuggestionsHidden]);

  const handleBrandClick = () => {
    setPage("home");
    // 必須連續點擊：閒置超過 EASTER_EGG_IDLE_MS 即歸零，避免累計點滿五次誤觸
    if (logoIdleTimerRef.current) clearTimeout(logoIdleTimerRef.current);
    logoClicksRef.current = [...logoClicksRef.current, Date.now()];
    if (logoClicksRef.current.length >= 5) {
      logoClicksRef.current = [];
      logoIdleTimerRef.current = null;
      setEasterEggOpen(true);
      return;
    }
    logoIdleTimerRef.current = setTimeout(() => {
      logoClicksRef.current = [];
      logoIdleTimerRef.current = null;
    }, EASTER_EGG_IDLE_MS);
  };

  const openAuthModal = (tab: "login" | "register") => {
    setAuthTab(tab);
    setAuthError("");
    setRegisteredNotice(null);
    setForgotMode(false);
    setForgotResult(null);
    setForgotName("");
    setPassword("");
    setAuthModalOpen(true);
  };

  const openProfileModal = (focusPwd = false, focusMcId = false) => {
    if (!user) return;
    setProfileFocusPwd(focusPwd);
    setProfileFocusMcId(focusMcId);
    setProfileModalOpen(true);
  };

  const handleGoSuggestions = useCallback((prefill?: SuggestionPrefillRequest) => {
    if (prefill) {
      setSuggestionPrefill(prefill);
    }
    setPage("suggestions");
  }, []);

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = forgotName.trim();
    if (!cleanName) return;
    setAuthError("");
    setForgotSubmitting(true);
    try {
      const res = await api.forgotPassword({ displayName: cleanName });
      setForgotResult({
        displayName: cleanName,
        zh: res.messageZh,
        en: res.messageEn
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setForgotSubmitting(false);
    }
  };

  const handleToggleDevMode = async (next: boolean) => {
    if (!user || user.role !== "owner") return;
    const offlineNow = isOffline || (typeof navigator !== "undefined" && !navigator.onLine);
    if (offlineNow) {
      const updated: PublicUser = { ...user, devMode: next };
      setUser(updated);
      saveCachedDisplayUser(updated);
      setPendingDevMode(next);
      showToast(next ? t.devModeOnToast : t.devModeOffToast, "ok");
      return;
    }
    try {
      const res = await api.updateProfile({ devMode: next });
      clearPendingDevMode();
      setUser(res.user);
      saveCachedDisplayUser(res.user);
      showToast(next ? t.devModeOnToast : t.devModeOffToast, "ok");
    } catch (err) {
      if (!(err instanceof ApiError)) {
        const updated: PublicUser = { ...user, devMode: next };
        setUser(updated);
        saveCachedDisplayUser(updated);
        setPendingDevMode(next);
        showToast(next ? t.devModeOnToast : t.devModeOffToast, "ok");
        return;
      }
      showToast(err instanceof Error ? err.message : "Failed to toggle Developer Mode", "err");
    }
  };

  const handleClearOfflineCache = async () => {
    if (!user || user.role !== "owner" || !user.devMode || clearingCache) return;
    setClearingCache(true);
    try {
      await clearOfflineCaches();
      showToast(t.clearOfflineCacheDoneToast, "ok");
    } catch {
      showToast(t.clearOfflineCacheFailToast, "err");
    } finally {
      setClearingCache(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthSubmitting(true);
    try {
      if (authTab === "register") {
        const cleanMcId = regMinecraftId.trim();
        if (cleanMcId && !/^[A-Za-z0-9_]{3,16}$/.test(cleanMcId)) {
          setAuthError(
            lang === "zh"
              ? "Minecraft 遊戲 ID 須為 3–16 位英文字母、數字或底線 (_)"
              : "Minecraft username must be 3–16 letters, numbers, or underscores (_)."
          );
          setAuthSubmitting(false);
          return;
        }
        const res = await api.register({
          displayName: displayName.trim(),
          password,
          inviteCode: inviteCode.trim() || undefined,
          minecraftId: cleanMcId || undefined,
          email: regEmail.trim() || undefined,
          adminNote: regAdminNote.trim() || undefined,
          rememberMe
        });
        setPendingLogout(false);
        setUser(res.user);
        setUsingCachedUser(false);
        saveCachedDisplayUser(res.user);
        setRegisteredNotice({
          displayName: res.user.displayName,
          zh: res.notifyAdminTextZh,
          en: res.notifyAdminTextEn
        });
        setPassword("");
        setInviteCode("");
        setRegMinecraftId("");
        setRegEmail("");
        setRegAdminNote("");
        loadConfig();
        loadPack(false);
        loadServerInfo();
        loadSuggestions(false);
      } else {
        const ident = displayName.trim();
        const res = await api.login({ identifier: ident, displayName: ident, password, rememberMe });
        setPendingLogout(false);
        setUser(res.user);
        setUsingCachedUser(false);
        saveCachedDisplayUser(res.user);
        setAuthModalOpen(false);
        loadConfig();
        loadPack(false);
        loadServerInfo();
        loadSuggestions(false);
        if (res.user.mustChangePassword) {
          setProfileFocusPwd(true);
          setProfileFocusMcId(false);
          setProfileModalOpen(true);
          showToast(
            lang === "zh"
              ? "登入成功！請先更改你的登入密碼。"
              : "Signed in! Please change your password now.",
            "ok"
          );
        } else if (isStaffUser(res.user)) {
          showToast(
            lang === "zh" ? `歡迎回來，${res.user.displayName}（管理員）！` : `Welcome back, ${res.user.displayName} (Admin)!`,
            "ok"
          );
          api
            .adminListUsers()
            .then((u) => {
              setPendingMemberCount(u.pendingCount);
              if (res.user.role === "owner") {
                setPreviewMembers(u.users.filter((m) => m.role !== "owner"));
              }
            })
            .catch(() => {});
          api
            .adminGetPendingQueue()
            .then((qRes) => {
              if (Array.isArray(qRes.operations)) {
                setPendingQueue(qRes.operations);
                writeLocalPendingQueue(qRes.operations);
              }
            })
            .catch(() => {});
          if (window.location.hash === "#admin-members") {
            setPage("admin");
          }
        } else {
          showToast(
            lang === "zh" ? `歡迎回來，${res.user.displayName}！` : `Welcome back, ${res.user.displayName}!`,
            "ok"
          );
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    clearAllRamCache();
    clearCachedDisplayUser();
    writeLocalPendingQueue([]);
    setPendingQueue([]);
    setSuggestions([]);
    setDraftPolls([]);
    setServerInfo(null);
    setHasUnsavedAdminChanges(false);
    setUser(null);
    setUsingCachedUser(false);
    setPendingMemberCount(0);
    setPreviewAs(null);
    setPreviewLabel("");
    setPreviewEffectiveUser(null);
    setPreviewDraftVisibility(null);
    setPreviewAsHeader(null);
    setProfileModalOpen(false);
    // Clear auth form fields completely on logout
    setDisplayName("");
    setPassword("");
    setInviteCode("");
    setRegMinecraftId("");
    setRegEmail("");
    setRegAdminNote("");
    setAuthError("");
    if (page === "admin") setPage("home");
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setPendingLogout(true);
      setServerInfo((prev) => (prev ? { authorized: false, hasAddress: prev.hasAddress } : null));
      showToast(lang === "zh" ? "已離線登出（恢復連線後將自動同步）" : "Signed out offline (will sync when online)", "ok");
      return;
    }

    try {
      await api.logout();
      setPendingLogout(false);
    } catch {
      setPendingLogout(true);
    }
    loadConfig();
    loadPack(false);
    loadServerInfo();
    loadSuggestions(false);
    loadDraftPolls();
    showToast(lang === "zh" ? "已登出" : "Signed out", "ok");
  };

  const isPreviewing = Boolean(previewAs && user?.role === "owner");
  const effectiveUser: PublicUser | null = isPreviewing ? previewEffectiveUser : user;
  const effectiveIsStaff = isStaffUser(effectiveUser);
  const previewDisplayLabel = isPreviewing
    ? resolvePreviewDisplayLabel(previewAs, lang, {
        effectiveUser: previewEffectiveUser,
        members: previewMembers,
        fallbackLabel: previewLabel || previewAs || ""
      })
    : "";

  // When Owner previews a non-staff role while on Console, immediately return to Home
  useEffect(() => {
    if (isPreviewing && !effectiveIsStaff && page === "admin") {
      setPage("home");
    }
  }, [isPreviewing, effectiveIsStaff, page]);

  useLayoutEffect(() => {
    const rowEl = footerRowRef.current;
    const footerEl = rowEl?.parentElement;
    const mainEl = footerMainRef.current;
    const metaEl = footerMetaRef.current;
    if (!rowEl || !footerEl || !mainEl || !metaEl) return;

    const updateFooterWrap = () => {
      const footerStyle = window.getComputedStyle(footerEl);
      const padLeft = parseFloat(footerStyle.paddingLeft) || 0;
      const padRight = parseFloat(footerStyle.paddingRight) || 0;
      const availableWidth = footerEl.clientWidth - padLeft - padRight;
      if (availableWidth <= 0) return;

      const rowStyle = window.getComputedStyle(rowEl);
      const colGap = parseFloat(rowStyle.columnGap) || 0;
      const sepEl = footerSepMetaRef.current;
      if (sepEl && sepEl.offsetWidth > 0) {
        footerSepWidthRef.current = sepEl.getBoundingClientRect().width;
      }

      const mainWidth = mainEl.getBoundingClientRect().width;
      const metaWidth = metaEl.getBoundingClientRect().width;
      const neededWidth = mainWidth + metaWidth + footerSepWidthRef.current + colGap * 2 + 1;
      const nextWrapped = neededWidth > availableWidth;
      setFooterMetaWrapped((prev) => (prev === nextWrapped ? prev : nextWrapped));
    };

    updateFooterWrap();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateFooterWrap);
      ro.observe(footerEl);
      ro.observe(mainEl);
      ro.observe(metaEl);
    }
    window.addEventListener("resize", updateFooterWrap);
    let active = true;
    document.fonts?.ready?.then(() => {
      if (active) updateFooterWrap();
    });
    return () => {
      active = false;
      ro?.disconnect();
      window.removeEventListener("resize", updateFooterWrap);
    };
  }, [lang, effectiveUser?.role, user?.role, user?.devMode]);

  const siteContent = config.siteContent || DEFAULT_SITE_CONTENT;
  const visibleHelpFaqs = siteContent.faqEnabled
    ? (siteContent.faqItems || []).filter((f) => Boolean((f.questionZh || "").trim() || (f.questionEn || "").trim()))
    : [];
  const visibleHelpRules = siteContent.rulesEnabled
    ? (siteContent.ruleItems || []).filter((r) =>
        Boolean(
          (r.titleZh || "").trim() ||
            (r.titleEn || "").trim() ||
            (r.bodyZh || "").trim() ||
            (r.bodyEn || "").trim()
        )
      )
    : [];
  const hasHelpContent = visibleHelpFaqs.length > 0 || visibleHelpRules.length > 0;
  const hasDevicesFaq = visibleHelpFaqs.some((f) => f.id === PRESET_DEVICES_FAQ_ID);
  const handleOpenDevicesFaq = useCallback(() => {
    setHelpFocusFaqId(PRESET_DEVICES_FAQ_ID);
    setHelpDrawerOpen(true);
  }, []);
  const handleConsumeHelpFocusFaq = useCallback(() => {
    setHelpFocusFaqId(null);
  }, []);
  const activeHelpContext: SiteFaqContext =
    page === "suggestions" ? "suggestions" : page === "home" ? activeHomeSection : "general";

  return (
    <div className="app-shell">
      {/* Clean 2-row Mobile / 1-row Desktop Top Navigation */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-row-primary">
            <button
              type="button"
              className="brand"
              onClick={handleBrandClick}
              aria-label={t.siteName}
            >
              <img src="/ftr-badge.png" alt="FTR" className="brand-logo" width={40} height={33} />
              <span className="brand-text">
                <span className="brand-title">{t.siteName}</span>
                <span className="brand-sub">
                  MC {config.mcVersion} · Fabric · MTR {config.mtrVersion}
                </span>
              </span>
            </button>

            <div className="topbar-right">
              {hasHelpContent && (
                <button
                  type="button"
                  className="help-trigger-btn"
                  onClick={() => setHelpDrawerOpen(true)}
                  aria-label={lang === "zh" ? "開啟幫助中心（常見問題與規則）" : "Open Help Center (FAQ & Rules)"}
                  aria-expanded={helpDrawerOpen}
                  title={lang === "zh" ? "幫助中心" : "Help Center"}
                >
                  <HelpCircleIcon size={17} aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                className="lang-toggle"
                onClick={() => setLang((prev) => (prev === "zh" ? "en" : "zh"))}
                aria-label="Toggle language"
              >
                {lang === "zh" ? "EN" : "繁"}
              </button>

              {user ? (
                <div className="account-menu-wrap" ref={accountMenuRef}>
                  <button
                    ref={accountTriggerRef}
                    type="button"
                    className={`user-pill user-pill-btn ${isOffline || usingCachedUser ? "user-pill-offline" : ""}`}
                    onClick={() => setAccountMenuOpen((prev) => !prev)}
                    title={t.profileOpenTitle}
                    aria-label={t.profileOpenTitle}
                    aria-haspopup="menu"
                    aria-expanded={accountMenuOpen}
                  >
                    <Avatar
                      name={user.displayName}
                      color={user.avatarColor}
                      initials={user.initials}
                      src={user.avatarDataUrl}
                      size={28}
                    />
                    <span className="user-pill-text">
                      <strong className="user-pill-name">{user.displayName}</strong>
                      {user.status === "pending" && (
                        <span className="pending-tag">{lang === "zh" ? "待批核" : "Pending"}</span>
                      )}
                    </span>
                    <ChevronDownIcon size={13} aria-hidden="true" />
                  </button>

                  {accountMenuOpen && (
                    <div
                      className="account-dropdown"
                      role="menu"
                      aria-label={lang === "zh" ? "帳號選單" : "Account menu"}
                    >
                      <div className="account-dropdown-header">
                        <Avatar
                          name={user.displayName}
                          color={user.avatarColor}
                          initials={user.initials}
                          src={user.avatarDataUrl}
                          size={38}
                        />
                        <div className="account-dropdown-meta">
                          <span className="account-dropdown-name">{user.displayName}</span>
                          <div className="row-gap wrap-row">
                            {user.role === "owner" && <span className="badge badge-danger">{t.roleOwnerBadge}</span>}
                            {user.role === "admin" && <span className="badge badge-both">{t.roleAdminBadge}</span>}
                            {user.role === "member" && user.status === "approved" && (
                              <span className="badge badge-client">{lang === "zh" ? "已驗證會員" : "Verified Member"}</span>
                            )}
                            {user.status === "pending" && (
                              <span className="badge badge-warn-subtle">{lang === "zh" ? "待批核" : "Pending"}</span>
                            )}
                            {isPreviewing && (
                              <span className="badge badge-preview-target">
                                {lang === "zh"
                                  ? `預覽：${previewDisplayLabel}`
                                  : `Preview: ${previewDisplayLabel}`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <hr aria-hidden="true" className="account-dropdown-sep" />

                      {user.role === "owner" && (
                        <>
                          <label className="account-dropdown-toggle">
                            <span className="account-dropdown-item-main">
                              <span>{t.devModeLabel}</span>
                            </span>
                            <input
                              type="checkbox"
                              className="switch-input"
                              checked={Boolean(user.devMode)}
                              onChange={(e) => handleToggleDevMode(e.target.checked)}
                            />
                          </label>
                          <ViewAsSelect
                            lang={lang}
                            value={previewAs || ""}
                            members={previewMembers}
                            effectiveUser={previewEffectiveUser}
                            fallbackLabel={previewLabel}
                            labelText={t.viewAsTitle}
                            specificMembersHeading={t.viewAsSpecificMembers}
                            onSelect={(val, displayLabel) => {
                              setAccountMenuOpen(false);
                              void applyPreviewAs(val || null, val ? displayLabel : "");
                            }}
                          />
                        </>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        className="account-dropdown-item"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          openProfileModal();
                        }}
                      >
                        <span className="account-dropdown-item-main">
                          <SlidersIcon size={14} aria-hidden="true" />
                          <span>{t.profileTitle}</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        className="account-dropdown-item"
                        disabled={isOffline || relaySwitching}
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void handleCrossDomainSwitch();
                        }}
                      >
                        <span className="account-dropdown-item-main">
                          <ExternalLinkIcon size={14} aria-hidden="true" />
                          <span>
                            {typeof window !== "undefined" && window.location.hostname.endsWith(".pages.dev")
                              ? lang === "zh"
                                ? "切換至主網址（保留登入）"
                                : "Switch to Primary Site (Stay Signed In)"
                              : lang === "zh"
                                ? "切換至備用網址（保留登入）"
                                : "Switch to Backup Site (Stay Signed In)"}
                          </span>
                        </span>
                      </button>

                      <hr aria-hidden="true" className="account-dropdown-sep" />

                      <button
                        type="button"
                        role="menuitem"
                        className="account-dropdown-item account-dropdown-item-danger"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          handleLogout();
                        }}
                      >
                        <span className="account-dropdown-item-main">
                          <LogOutIcon size={14} aria-hidden="true" />
                          <span>{t.logoutBtn}</span>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-header-login btn-nowrap"
                  disabled={isOffline}
                  onClick={() => openAuthModal("login")}
                >
                  <span className="hide-mobile">{t.loginBtn}</span>
                  <span className="show-mobile">{t.loginBtnShort}</span>
                </button>
              )}
            </div>
          </div>

          <nav className={`main-nav ${effectiveIsStaff ? "has-admin-tab" : ""}`} aria-label="Main navigation">
            <button
              type="button"
              className={`nav-btn ${page === "home" ? "active" : ""}`}
              onClick={() => setPage("home")}
            >
              <span>{t.navHome}</span>
            </button>
            {!isSuggestionsHidden && (
              <button
                type="button"
                className={`nav-btn ${page === "suggestions" ? "active" : ""}`}
                onClick={() => setPage("suggestions")}
              >
                <span>{t.navSuggestions}</span>
              </button>
            )}
            {effectiveIsStaff && (
              <button
                type="button"
                className={`nav-btn ${page === "admin" ? "active" : ""}`}
                onClick={() => setPage("admin")}
              >
                <span>{t.navAdmin}</span>
                {pendingMemberCount > 0 && <span className="red-dot-badge">{pendingMemberCount}</span>}
              </button>
            )}
          </nav>
        </div>
      </header>

      {/* Scheme A single-line Hold-Scroll-Hold Announcement Bar (zero render when disabled or empty) */}
      <AnnouncementBar
        lang={lang}
        enabled={Boolean(config.siteContent?.announcementsEnabled)}
        items={config.siteContent?.announcements || []}
      />

      {isPreviewing && (
        <div className="preview-banner" role="region" aria-label={t.viewAsBannerAria}>
          <div className="preview-banner-inner">
            <span className="preview-banner-text">
              <strong>
                {previewDraftVisibility ? t.viewAsDraftBannerPrefix : t.viewAsBannerPrefix}
              </strong>
              <span>{previewDisplayLabel}</span>
              <span className="preview-banner-note">{t.viewAsBannerNote}</span>
            </span>
            <button
              type="button"
              className="btn btn-xs btn-secondary btn-nowrap"
              onClick={() => void applyPreviewAs(null)}
            >
              {t.viewAsExitBtn}
            </button>
          </div>
        </div>
      )}

      {pendingUpdateVersion && (
        <div className="update-available-banner" role="status" aria-live="polite">
          <div className="update-available-inner">
            <span>
              {lang === "zh"
                ? "偵測到網站已發佈新版本。請先儲存目前後台編輯內容，再點擊立即更新。"
                : "A newer version of the portal is available. Save your edits before updating."}
            </span>
            <button
              type="button"
              className="btn btn-xs btn-primary btn-nowrap"
              onClick={() => void handleApplyUpdate(pendingUpdateVersion)}
            >
              <RefreshIcon size={12} />
              <span>{lang === "zh" ? "立即更新" : "Update Now"}</span>
            </button>
          </div>
        </div>
      )}

      {isOffline && (
        <div className="offline-banner" role="status" aria-live="polite">
          <WifiOffIcon size={15} className="offline-banner-icon" />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      {/* Lightweight dismissible MC ID prompt banner for approved non-owner members */}
      {!isPreviewing &&
        user &&
        user.role !== "owner" &&
        user.status === "approved" &&
        !user.minecraftId &&
        !mcIdBannerDismissed && (
          <div className="mcid-prompt-banner" role="status">
            <div className="mcid-prompt-inner">
              <span className="mcid-prompt-text">
                {lang === "zh"
                  ? "尚未填寫 Minecraft 遊戲 ID？補填後可方便管理員核對白名單。"
                  : "Missing your Minecraft Username? Add it in Profile Settings for whitelist matching."}
              </span>
              <div className="row-gap">
                <button
                  type="button"
                  className="btn btn-xs btn-primary btn-nowrap"
                  disabled={isOffline}
                  onClick={() => openProfileModal(false, true)}
                >
                  {lang === "zh" ? "前往補填" : "Add Now"}
                </button>
                <button
                  type="button"
                  className="mcid-dismiss-btn"
                  aria-label={lang === "zh" ? "關閉提示" : "Dismiss prompt"}
                  onClick={() => {
                    setMcIdBannerDismissed(true);
                    dismissMcIdBanner();
                  }}
                >
                  <CloseIcon size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Main Content */}
      <main className="container">
        {isMaintenanceMasked && !(page === "admin" && effectiveIsStaff && user) ? (
          maintVis && !maintVis.visible && maintVis.displayMode === "notice" ? (
            <section className="card">
              <VisibilityNoticeOverlay
                lang={lang}
                title={t.siteName}
                messageZh={maintVis.messageZh}
                messageEn={maintVis.messageEn}
                hideMessage={maintVis.hideMessage}
                variant="maintenance"
                action={
                  !effectiveUser && maintVis.showAuthButtons ? (
                    <div className="row-gap wrap-row" style={{ justifyContent: "center" }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary btn-nowrap"
                        disabled={isOffline || isPreviewing}
                        title={isPreviewing ? (lang === "zh" ? "預覽模式唯讀" : "Read-only in preview mode") : undefined}
                        onClick={() => openAuthModal("login")}
                      >
                        {t.authTabLogin}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary btn-nowrap"
                        disabled={isOffline || isPreviewing}
                        onClick={() => openAuthModal("register")}
                      >
                        {t.authTabRegister}
                      </button>
                    </div>
                  ) : undefined
                }
              />
            </section>
          ) : (
            <section className="card empty-state stack-sm">
              <p className="muted-note" style={{ margin: 0 }}>
                {lang === "zh" ? "目前暫無可顯示內容。" : "No content is currently available."}
              </p>
              {!effectiveUser && (
                <div className="row-gap wrap-row" style={{ justifyContent: "center" }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary btn-nowrap"
                    disabled={isOffline || isPreviewing}
                    onClick={() => openAuthModal("login")}
                  >
                    {t.authTabLogin}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={isOffline || isPreviewing}
                    onClick={() => openAuthModal("register")}
                  >
                    {t.authTabRegister}
                  </button>
                </div>
              )}
            </section>
          )
        ) : (
          <>
            {page === "home" && (
              <PublicHome
                lang={lang}
                user={effectiveUser}
                config={config}
                pack={pack}
                serverInfo={serverInfo}
                visibility={effectiveVisibility}
                bootstrapReady={bootstrapReady}
                loading={loadingPack}
                isOffline={isOffline}
                isPreviewing={isPreviewing}
                onRefresh={() => {
                  loadConfig();
                  loadPack(effectiveIsStaff && !isPreviewing);
                  loadServerInfo();
                }}
                onOpenAuth={openAuthModal}
                onGoSuggestions={handleGoSuggestions}
                onCopy={handleCopy}
                onToast={showToast}
                onActiveSectionChange={setActiveHomeSection}
                showDevicesFaqLink={hasDevicesFaq}
                onOpenDevicesFaq={handleOpenDevicesFaq}
              />
            )}

            {page === "suggestions" && !isSuggestionsHidden && (
              <SuggestionsView
                lang={lang}
                user={effectiveUser}
                pack={pack}
                suggestions={suggestions}
                draftPolls={draftPolls}
                visibility={suggestionsVis}
                suggestionBoard={config.suggestionBoard}
                loading={loadingSuggestions}
                isOffline={isOffline}
                isPreviewing={isPreviewing}
                prefill={suggestionPrefill}
                onConsumePrefill={() => setSuggestionPrefill(null)}
                onRefreshSuggestions={() => loadSuggestions(effectiveIsStaff && !isPreviewing)}
                onRefreshPolls={() => void loadDraftPolls()}
                onOpenAuth={openAuthModal}
                onToast={showToast}
                onCopy={handleCopy}
              />
            )}

            {page === "admin" && effectiveIsStaff && user && (
              <AdminDashboard
                lang={lang}
                currentUser={user}
                config={config}
                pack={pack}
                serverInfo={serverInfo}
                suggestions={suggestions}
                initialTab={adminInitialTab}
                isOffline={isOffline}
                isPreviewing={isPreviewing}
                onlineSyncVersion={onlineSyncVersion}
                queue={pendingQueue}
                onQueueChange={updatePendingQueue}
                onPreviewDraftVisibility={(role, label, draftMap) => {
                  void applyPreviewAs(role, label, draftMap);
                  setPage("home");
                }}
                onRefreshAll={() => {
                  loadConfig();
                  loadPack(true);
                  loadSuggestions(true);
                  loadDraftPolls();
                  loadServerInfo();
                }}
                onServerInfoChange={setServerInfo}
                onToggleDevMode={handleToggleDevMode}
                onToast={showToast}
                onCopy={handleCopy}
                onPendingCountChange={setPendingMemberCount}
                onUnsavedChangesChange={setHasUnsavedAdminChanges}
              />
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <div
          ref={footerRowRef}
          className="footer-row"
          data-meta-wrapped={footerMetaWrapped ? "true" : undefined}
        >
          <div ref={footerMainRef} className="footer-group footer-group-main">
            <span className="footer-site-name">
              {t.siteName}
              {user?.role === "owner" && user.devMode ? " · Packwiz + unsup" : ""}
            </span>
            {effectiveUser?.role === "owner" && (
              <>
                <span className="footer-sep" aria-hidden="true">·</span>
                <a href={config.repoUrl} target="_blank" rel="noreferrer" className="text-link link-nowrap">
                  <span>GitHub</span>
                  <ExternalLinkIcon size={12} />
                </a>
              </>
            )}
            <span className="footer-sep" aria-hidden="true">·</span>
            <div className="footer-share-wrap" ref={shareMenuRef}>
              <button
                ref={shareBtnRef}
                type="button"
                className="footer-share-btn"
                onClick={toggleShareMenu}
                aria-expanded={shareMenuOpen}
                aria-label={t.sharePageBtn}
              >
                <ShareIcon size={12} />
                <span>{t.sharePageBtn}</span>
              </button>
              {shareMenuMounted && (
                <div
                  ref={sharePopoverRef}
                  className="footer-share-popover"
                  data-state={shareMenuOpen ? "open" : "closing"}
                  role="dialog"
                  aria-label={lang === "zh" ? "分享網站網址" : "Share Site URLs"}
                >
                  <div className="footer-share-body">
                    <div className="footer-share-row">
                      <div className="footer-share-meta">
                        <strong>{lang === "zh" ? "主網址" : "Primary URL"}</strong>
                        <span className="footer-share-domain mono">justintse257mtr-server-web.jt257.is-a.dev</span>
                        <span className="footer-share-desc">
                          {lang === "zh" ? "日常首選 · 支援內地直連" : "Primary · Mainland-friendly"}
                        </span>
                      </div>
                      <div className="footer-share-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary btn-nowrap"
                          onClick={() => void handleShareUrl(PRIMARY_PORTAL_URL, lang === "zh" ? "主網址" : "Primary URL")}
                        >
                          {lang === "zh" ? "分享" : "Share"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          onClick={() => {
                            void handleCopy(PRIMARY_PORTAL_URL, lang === "zh" ? "主網址" : "Primary URL");
                            closeShareMenu();
                          }}
                        >
                          {lang === "zh" ? "複製" : "Copy"}
                        </button>
                      </div>
                    </div>

                    <div className="footer-share-row">
                      <div className="footer-share-meta">
                        <strong>{lang === "zh" ? "備用網址" : "Backup URL"}</strong>
                        <span className="footer-share-domain mono">justintse257mtr-server-web.pages.dev</span>
                        <span className="footer-share-desc">
                          {lang === "zh" ? "主網址無法連線時使用" : "Fallback if primary is unreachable"}
                        </span>
                      </div>
                      <div className="footer-share-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary btn-nowrap"
                          onClick={() => void handleShareUrl(BACKUP_PORTAL_URL, lang === "zh" ? "備用網址" : "Backup URL")}
                        >
                          {lang === "zh" ? "分享" : "Share"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          onClick={() => {
                            void handleCopy(BACKUP_PORTAL_URL, lang === "zh" ? "備用網址" : "Backup URL");
                            closeShareMenu();
                          }}
                        >
                          {lang === "zh" ? "複製" : "Copy"}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-xs btn-primary btn-full"
                      onClick={() => void handleCopyBothUrls()}
                    >
                      <CopyIcon size={12} />
                      <span>{lang === "zh" ? "一鍵複製雙網址" : "Copy Both URLs"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <span ref={footerSepMetaRef} className="footer-sep footer-sep-meta" aria-hidden="true">·</span>
          <div ref={footerMetaRef} className="footer-group footer-group-meta">
            <button
              type="button"
              className="footer-version-btn"
              onClick={() => setVersionModalOpen(true)}
              title={lang === "zh" ? "查看版本紀錄" : "View Changelog"}
            >
              {effectiveUser?.role === "owner" && BUILD_COMMIT_SHA && BUILD_COMMIT_SHA !== "dev"
                ? `${CURRENT_PORTAL_VERSION} · ${BUILD_COMMIT_SHA.slice(0, 7)}`
                : CURRENT_PORTAL_VERSION}
            </button>
          </div>
        </div>
      </footer>

      {/* Unified 2-tab Auth Modal: Sign In / Register + Forgot Password */}
      <ModalDialog
        open={authModalOpen}
        title={
          forgotMode
            ? lang === "zh"
              ? "忘記密碼 / 申請重設"
              : "Forgot Password / Request Reset"
            : t.authModalTitle
        }
        onClose={() => setAuthModalOpen(false)}
        closeLabel={t.close}
      >
        {registeredNotice ? (
          <div className="stack-md">
            <div className="alert alert-warn">
              <div className="alert-title-row">
                <ClockIcon size={16} />
                <strong>{t.registerSuccessTitle}</strong>
              </div>
              <p>{t.registerSuccessNote}</p>
            </div>
            <div className="copy-box">
              <p className="mono">{lang === "zh" ? registeredNotice.zh : registeredNotice.en}</p>
            </div>
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-primary btn-nowrap"
                onClick={() => handleCopy(lang === "zh" ? registeredNotice.zh : registeredNotice.en)}
              >
                <CopyIcon size={14} />
                <span>{t.copyNotifyAdmin}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setAuthModalOpen(false)}>
                {t.close}
              </button>
            </div>
          </div>
        ) : forgotMode ? (
          forgotResult ? (
            <div className="stack-md">
              <div className="alert alert-info">
                <p style={{ margin: 0 }}>{lang === "zh" ? forgotResult.zh : forgotResult.en}</p>
              </div>
              <div className="copy-box">
                <p className="mono">
                  {lang === "zh"
                    ? `你好管理員，我忘記了 JustinTse257MTR 網站帳號「${forgotResult.displayName}」的密碼，麻煩幫我重設密碼，謝謝！`
                    : `Hi Admin, I forgot the password for my JustinTse257MTR Portal account "${forgotResult.displayName}". Could you please help reset it? Thank you!`}
                </p>
              </div>
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-primary btn-nowrap"
                  onClick={() =>
                    handleCopy(
                      lang === "zh"
                        ? `你好管理員，我忘記了 JustinTse257MTR 網站帳號「${forgotResult.displayName}」的密碼，麻煩幫我重設密碼，謝謝！`
                        : `Hi Admin, I forgot the password for my JustinTse257MTR Portal account "${forgotResult.displayName}". Could you please help reset it? Thank you!`
                    )
                  }
                >
                  <CopyIcon size={14} />
                  <span>
                    {lang === "zh" ? "一鍵複製求助訊息（WhatsApp 聯絡管理員）" : "Copy Help Message for WhatsApp"}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-nowrap"
                  onClick={() => {
                    setForgotMode(false);
                    setForgotResult(null);
                    setAuthError("");
                  }}
                >
                  {lang === "zh" ? "返回登入" : "Back to Sign In"}
                </button>
              </div>
            </div>
          ) : (
            <form className="stack-sm" onSubmit={handleForgotPasswordSubmit}>
              <p className="muted-sm" style={{ margin: 0 }}>
                {lang === "zh"
                  ? "輸入你的顯示名稱後，系統會透過管理員內部頻道通知管理員，並提供 WhatsApp 求助範本。系統不會自動更改你的密碼。"
                  : "Enter your display name to alert admins privately and get a WhatsApp message template. Passwords are never changed automatically."}
              </p>
              <div className="field">
                <label htmlFor="forgot-display-name">{t.displayNameLabel}</label>
                <input
                  id="forgot-display-name"
                  type="text"
                  className="input"
                  autoComplete="username"
                  minLength={2}
                  maxLength={20}
                  value={forgotName}
                  onChange={(e) => setForgotName(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              {authError && (
                <div className="alert alert-danger" role="alert">
                  {authError}
                </div>
              )}
              <div className="row-gap wrap-row">
                <button type="submit" className="btn btn-primary" disabled={forgotSubmitting || isOffline}>
                  {forgotSubmitting ? "..." : lang === "zh" ? "提交重設申請" : "Submit Reset Request"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setForgotMode(false);
                    setAuthError("");
                  }}
                >
                  {lang === "zh" ? "返回登入" : "Back to Sign In"}
                </button>
              </div>
            </form>
          )
        ) : (
          <div className="stack-md">
            <div className="seg-control auth-seg-control" role="tablist" aria-label="Authentication Mode">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "login"}
                className={`seg-btn ${authTab === "login" ? "active" : ""}`}
                onClick={() => {
                  setAuthTab("login");
                  setAuthError("");
                }}
              >
                {t.authTabLogin}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "register"}
                className={`seg-btn ${authTab === "register" ? "active" : ""}`}
                onClick={() => {
                  setAuthTab("register");
                  setAuthError("");
                }}
              >
                {t.authTabRegister}
              </button>
            </div>

            <form className="stack-sm" method="post" action="/api/auth/login" onSubmit={handleAuthSubmit}>
              <div className="field">
                <label htmlFor="auth-display-name">
                  {authTab === "register"
                    ? t.registerDisplayNameLabel
                    : lang === "zh"
                      ? "顯示名稱或電郵地址"
                      : "Display Name or Email"}
                </label>
                <input
                  id="auth-display-name"
                  name="username"
                  type="text"
                  className="input"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={2}
                  maxLength={authTab === "register" ? 20 : 120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div className="field">
                <label htmlFor="auth-password">
                  {authTab === "register" ? t.registerPasswordLabel : t.passwordLabel}
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  className="input"
                  autoComplete={authTab === "register" ? "new-password" : "current-password"}
                  minLength={authTab === "register" ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                {authTab === "login" && (
                  <div className="forgot-pwd-row">
                    <button
                      type="button"
                      className="btn-link-inline"
                      onClick={() => {
                        setForgotMode(true);
                        setForgotName(displayName);
                        setForgotResult(null);
                        setAuthError("");
                      }}
                    >
                      {lang === "zh" ? "忘記密碼？" : "Forgot password?"}
                    </button>
                  </div>
                )}
              </div>

              {authTab === "register" && config.inviteRequired && (
                <div className="field">
                  <label htmlFor="auth-invite">{t.inviteCodeLabel}</label>
                  <input
                    id="auth-invite"
                    type="text"
                    className="input"
                    autoComplete="off"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    required
                  />
                </div>
              )}

              {authTab === "register" && (
                <>
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor="auth-mc-id">
                        {lang === "zh" ? "Minecraft 遊戲 ID（選填）" : "Minecraft Username (Optional)"}
                      </label>
                      <input
                        id="auth-mc-id"
                        type="text"
                        className="input mono"
                        maxLength={16}
                        spellCheck={false}
                        value={regMinecraftId}
                        onChange={(e) => setRegMinecraftId(e.target.value)}
                        placeholder={lang === "zh" ? "供管理員核對白名單" : "For server whitelist"}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="auth-email">
                        {lang === "zh" ? "電郵地址（選填）" : "Email Address (Optional)"}
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        className="input"
                        maxLength={120}
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="name@example.com"
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="auth-admin-note">
                      {lang === "zh"
                        ? "備註／稱呼（選填，僅管理員可見）"
                        : "Note / Nickname (Optional, admins only)"}
                    </label>
                    <input
                      id="auth-admin-note"
                      type="text"
                      className="input"
                      maxLength={200}
                      value={regAdminNote}
                      onChange={(e) => setRegAdminNote(e.target.value)}
                      placeholder={
                        lang === "zh"
                          ? "例如：你在群組內的稱呼，方便管理員批核"
                          : "e.g. your group nickname to help admins approve"
                      }
                    />
                  </div>
                </>
              )}

              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>
                  {lang === "zh" ? "記住我（保持登入）" : "Remember me (stay signed in)"}
                </span>
              </label>

              {authError && (
                <div className="alert alert-danger" role="alert">
                  {authError}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-full" disabled={authSubmitting || isOffline}>
                {authSubmitting
                  ? "..."
                  : authTab === "register"
                    ? t.submitRegister
                    : t.submitLogin}
              </button>
            </form>
          </div>
        )}
      </ModalDialog>

      {/* Profile Settings Modal (mode="self": Display Name + MC ID + Email + Canvas Cropper + Custom Color + Self Password Change + Sign Out) */}
      <ProfileSettingsModal
        open={profileModalOpen}
        mode="self"
        lang={lang}
        user={user}
        isOffline={isOffline}
        clearingCache={clearingCache}
        focusPasswordSection={profileFocusPwd}
        focusMcIdSection={profileFocusMcId}
        onClose={() => {
          setProfileModalOpen(false);
          setProfileFocusPwd(false);
          setProfileFocusMcId(false);
        }}
        onUpdated={(updatedUser) => {
          setUser(updatedUser);
          setUsingCachedUser(false);
          saveCachedDisplayUser(updatedUser);
          loadSuggestions(false);
        }}
        onLogout={handleLogout}
        onToggleDevMode={handleToggleDevMode}
        onClearOfflineCache={handleClearOfflineCache}
        onToast={showToast}
      />

      {/* Hidden Easter Egg Modal: Full FakeTR Logo */}
      <ModalDialog
        open={easterEggOpen}
        title={t.easterEggTitle}
        onClose={() => setEasterEggOpen(false)}
        closeLabel={t.close}
      >
        <div className="easter-egg-body">
          <img
            src="/ftr-logo.png"
            alt={lang === "zh" ? "心繫古怪每一程 · 千變萬化聯合假鐵路" : "FTR · Caring for Every Quirky Journey"}
            className="easter-egg-img"
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setEasterEggOpen(false)}
          >
            {t.close}
          </button>
        </div>
      </ModalDialog>

      {/* Subtle Footer Clickable Version Changelog Modal (pure static bilingual data) */}
      <ModalDialog
        open={versionModalOpen}
        title={lang === "zh" ? `版本紀錄 · ${CURRENT_PORTAL_VERSION}` : `Changelog · ${CURRENT_PORTAL_VERSION}`}
        onClose={() => setVersionModalOpen(false)}
        closeLabel={t.close}
      >
        <div className="portal-changelog-list">
          {PORTAL_CHANGELOG.map((rel) => (
            <section key={rel.version} className="portal-changelog-entry">
              <div className="portal-changelog-head">
                <span className="portal-changelog-ver">{rel.version}</span>
                <strong>{lang === "zh" ? rel.titleZh : rel.titleEn}</strong>
                <span className="muted-xs">{rel.date}</span>
              </div>
              <ul className="portal-changelog-items">
                {(lang === "zh" ? rel.itemsZh : rel.itemsEn).map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </ModalDialog>

      {/* Topbar Help Center Drawer (FAQ & Server Rules) */}
      {hasHelpContent && (
        <HelpCenterDrawer
          open={helpDrawerOpen}
          lang={lang}
          faqItems={visibleHelpFaqs}
          ruleItems={visibleHelpRules}
          activeContext={activeHelpContext}
          hideSuggestionsLink={isSuggestionsHidden}
          initialFaqId={helpFocusFaqId}
          onConsumeInitialFaqId={handleConsumeHelpFocusFaq}
          onClose={() => {
            setHelpDrawerOpen(false);
            setHelpFocusFaqId(null);
          }}
          onGoFeedback={() => handleGoSuggestions({ tab: "feedback" })}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          {toast.msg}
        </div>
      )}
    </div>
  );
}
