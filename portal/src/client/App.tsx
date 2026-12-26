import React, { useCallback, useEffect, useRef, useState } from "react";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../shared/portalChangelog";
import type {
  Lang,
  PackInventory,
  PortalConfig,
  PublicDraftPoll,
  PublicUser,
  ServerConnectionResponse,
  SuggestionItem
} from "../shared/types";
import { api, ApiError, setPreviewAsHeader } from "./api";
import { compressAvatarFile } from "./avatarCrop";
import { AdminDashboard } from "./components/AdminDashboard";
import { Avatar, AVATAR_PALETTE } from "./components/Avatar";
import {
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  ImageIcon,
  LogOutIcon,
  RefreshIcon,
  ShareIcon,
  SlidersIcon,
  WifiOffIcon
} from "./components/Icons";
import { ModalDialog } from "./components/ModalDialog";
import { PublicHome } from "./components/PublicHome";
import { SuggestionsView } from "./components/SuggestionsView";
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
  setPendingLogout
} from "./offlineAuth";
import { clearOfflineCaches } from "./sw";

const DEFAULT_CONFIG: PortalConfig = {
  siteNameZh: SITE_NAMES.zh,
  siteNameEn: SITE_NAMES.en,
  mcVersion: "1.19.4",
  fabricLoaderMin: "0.18.4",
  mtrVersion: "3.2.2-hotfix-1",
  macInstallCmd: "",
  winInstallCmd: "",
  inviteRequired: false,
  repoUrl: "https://github.com/JustinTse257/JustinTse257MTR",
  aternosModsUrl: "https://aternos.org/addons/"
};

function isStaffUser(user: PublicUser | null): boolean {
  return user?.role === "owner" || user?.role === "admin";
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadSavedLang());
  const t = getDict(lang);

  const [page, setPage] = useState<"home" | "suggestions" | "admin">("home");
  const [adminInitialTab, setAdminInitialTab] = useState<"members" | "modrinth" | "external" | "manage" | "review">(
    "members"
  );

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

  // Owner-only View As preview state (strictly in-memory; never stored in localStorage)
  const [previewAs, setPreviewAs] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState("");
  const [previewEffectiveUser, setPreviewEffectiveUser] = useState<PublicUser | null>(null);
  const [previewMembers, setPreviewMembers] = useState<PublicUser[]>([]);

  // Easter egg: 5 consecutive clicks on Header Logo within 3 seconds
  const logoClicksRef = useRef<number[]>([]);
  const [easterEggOpen, setEasterEggOpen] = useState(false);

  // Top-right Account Dropdown & Subtle Footer Version Changelog Modal
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [versionModalOpen, setVersionModalOpen] = useState(false);

  // Unified 2-tab Auth Modal (Sign In / Register — works for Owner, Admin, Approved & Pending members)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [registeredNotice, setRegisteredNotice] = useState<{
    displayName: string;
    zh: string;
    en: string;
  } | null>(null);

  // Profile Settings Modal (both members and staff, includes Sign Out button)
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileColor, setProfileColor] = useState(AVATAR_PALETTE[0]);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  // Offline status (read-only cached mode)
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [onlineSyncVersion, setOnlineSyncVersion] = useState(0);
  const [usingCachedUser, setUsingCachedUser] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const showToast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
        accountTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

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

  const handleShare = useCallback(async () => {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    const shareTitle = SITE_NAMES[lang];
    const shareText =
      lang === "zh"
        ? `MC ${config.mcVersion} · Fabric ≥ ${config.fabricLoaderMin} · MTR ${config.mtrVersion}｜一鍵同步模組與資源包`
        : `MC ${config.mcVersion} · Fabric ≥ ${config.fabricLoaderMin} · MTR ${config.mtrVersion} | One-line modpack sync`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        // Fall through to clipboard fallback when Web Share fails unexpectedly
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(t.shareCopiedToast, "ok");
    } catch {
      showToast(lang === "zh" ? "無法自動複製連結，請手動複製網址" : "Unable to copy URL automatically", "err");
    }
  }, [config.fabricLoaderMin, config.mcVersion, config.mtrVersion, lang, showToast, t.shareCopiedToast]);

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

  const loadBootstrap = useCallback(async () => {
    try {
      const boot = await api.getBootstrap();
      setConfig(boot.config);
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
          api
            .adminListUsers()
            .then((res) => {
              setPendingMemberCount(res.pendingCount);
              if (boot.user?.role === "owner") {
                setPreviewMembers(res.users.filter((u) => u.role !== "owner"));
              }
            })
            .catch(() => {});
        } else {
          setPendingMemberCount(0);
        }
      }
      return boot.user;
    } catch {
      // keep existing state on transient error
      return null;
    }
  }, []);

  const buildOptimisticPreviewUser = useCallback(
    (value: string | null): PublicUser | null => {
      if (!value || value === "guest") return null;
      if (value === "pending") {
        return {
          id: "preview-pending",
          displayName: "Preview Pending",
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
          displayName: "Preview Member",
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
          displayName: "Preview Admin",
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
    [previewMembers]
  );

  const applyPreviewAs = useCallback(
    async (value: string | null, label = "") => {
      if (!user || user.role !== "owner") return;
      const optimisticUser = value ? buildOptimisticPreviewUser(value) : null;
      setPreviewAsHeader(value);
      setPreviewAs(value);
      setPreviewLabel(value ? label || value : "");
      setPreviewEffectiveUser(optimisticUser);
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
        showToast(
          lang === "zh" ? `已切換預覽視角：${label || value}` : `Previewing as: ${label || value}`,
          "ok"
        );
      } else {
        showToast(lang === "zh" ? "已退出預覽視角，恢復 Owner 視角" : "Exited View As preview", "ok");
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
      showToast,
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
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [loadBootstrap, loadDraftPolls, loadPack, loadServerInfo, loadSession, loadSuggestions]);

  useEffect(() => {
    let active = true;
    const initPortal = async () => {
      try {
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

  const maintVis = config.visibility?.site_maintenance;
  const suggestionsVis = config.visibility?.suggestions;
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
    const now = Date.now();
    const recent = logoClicksRef.current.filter((ts) => now - ts <= 3000);
    recent.push(now);
    logoClicksRef.current = recent;
    if (recent.length >= 5) {
      logoClicksRef.current = [];
      setEasterEggOpen(true);
    }
  };

  const openAuthModal = (tab: "login" | "register") => {
    setAuthTab(tab);
    setAuthError("");
    setRegisteredNotice(null);
    setPassword("");
    setAuthModalOpen(true);
  };

  const openProfileModal = () => {
    if (!user) return;
    setProfileName(user.displayName);
    setProfileColor(user.avatarColor || AVATAR_PALETTE[0]);
    setProfileAvatarUrl(user.avatarDataUrl || null);
    setProfileError("");
    setProfileModalOpen(true);
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProfileError("");
    try {
      const dataUrl = await compressAvatarFile(file);
      setProfileAvatarUrl(dataUrl);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Failed to process image");
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setProfileError("");
    setProfileSaving(true);
    try {
      const res = await api.updateProfile({
        displayName: profileName.trim(),
        avatarColor: profileColor,
        avatarDataUrl: profileAvatarUrl
      });
      setUser(res.user);
      setUsingCachedUser(false);
      saveCachedDisplayUser(res.user);
      setProfileModalOpen(false);
      showToast(t.profileSavedToast, "ok");
      loadSuggestions(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Profile update failed");
    } finally {
      setProfileSaving(false);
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
        const res = await api.register({
          displayName: displayName.trim(),
          password,
          inviteCode: inviteCode.trim() || undefined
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
        loadConfig();
        loadPack(false);
        loadServerInfo();
        loadSuggestions(false);
      } else {
        const res = await api.login({ displayName: displayName.trim(), password });
        setPendingLogout(false);
        setUser(res.user);
        setUsingCachedUser(false);
        saveCachedDisplayUser(res.user);
        setAuthModalOpen(false);
        setPassword("");
        loadConfig();
        loadPack(false);
        loadServerInfo();
        loadSuggestions(false);
        if (isStaffUser(res.user)) {
          showToast(
            lang === "zh" ? `歡迎回來，${res.user.displayName}（管理員）！` : `Welcome back, ${res.user.displayName} (Admin)!`,
            "ok"
          );
          api
            .adminListUsers()
            .then((u) => setPendingMemberCount(u.pendingCount))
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
    clearCachedDisplayUser();
    setUser(null);
    setUsingCachedUser(false);
    setPendingMemberCount(0);
    setPreviewAs(null);
    setPreviewLabel("");
    setPreviewEffectiveUser(null);
    setPreviewAsHeader(null);
    setProfileModalOpen(false);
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

  // When Owner previews a non-staff role while on Console, immediately return to Home
  useEffect(() => {
    if (isPreviewing && !effectiveIsStaff && page === "admin") {
      setPage("home");
    }
  }, [isPreviewing, effectiveIsStaff, page]);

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
                          <div className="account-dropdown-preview">
                            <label htmlFor="view-as-select" className="muted-xs">
                              {lang === "zh" ? "預覽視角 (View As)" : "View As Preview"}
                            </label>
                            <select
                              id="view-as-select"
                              className="input input-sm"
                              value={previewAs || ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                const optText = e.target.selectedOptions?.[0]?.textContent || val;
                                setAccountMenuOpen(false);
                                void applyPreviewAs(val || null, val ? optText : "");
                              }}
                            >
                              <option value="">
                                {lang === "zh" ? "Owner（真實視角）" : "Owner (Actual)"}
                              </option>
                              <option value="admin">{lang === "zh" ? "管理員 (Admin)" : "Admin"}</option>
                              <option value="approved">
                                {lang === "zh" ? "已批核會員 (Approved)" : "Approved Member"}
                              </option>
                              <option value="pending">
                                {lang === "zh" ? "待批核會員 (Pending)" : "Pending Member"}
                              </option>
                              <option value="guest">{lang === "zh" ? "訪客 (Guest)" : "Guest"}</option>
                              {previewMembers.length > 0 && (
                                <optgroup label={lang === "zh" ? "指定成員" : "Specific Member"}>
                                  {previewMembers.map((m) => (
                                    <option key={m.id} value={`user:${m.id}`}>
                                      {m.displayName} ({m.role === "admin" ? "Admin" : m.status})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </div>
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

      {isPreviewing && (
        <div className="preview-banner" role="region" aria-label={lang === "zh" ? "預覽視角橫幅" : "Preview Banner"}>
          <div className="preview-banner-inner">
            <span className="preview-banner-text">
              <strong>{lang === "zh" ? "預覽視角中：" : "Previewing as: "}</strong>
              <span>{previewLabel || previewAs}</span>
              <span className="preview-banner-note">
                {lang === "zh" ? "（唯讀模擬，已停用所有寫入按鈕）" : " (read-only simulation, writes paused)"}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-xs btn-secondary btn-nowrap"
              onClick={() => void applyPreviewAs(null)}
            >
              {lang === "zh" ? "退出預覽" : "Exit Preview"}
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
                visibility={config.visibility}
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
                onGoSuggestions={() => setPage("suggestions")}
                onCopy={handleCopy}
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
              />
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <p className="footer-row">
          <span>
            {t.siteName}
            {user?.role === "owner" && user.devMode ? " · Packwiz + unsup" : ""} ·
          </span>
          <a href={config.repoUrl} target="_blank" rel="noreferrer" className="text-link link-nowrap">
            <span>GitHub</span>
            <ExternalLinkIcon size={12} />
          </a>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="footer-share-btn"
            onClick={() => void handleShare()}
            aria-label={t.sharePageBtn}
          >
            <ShareIcon size={12} />
            <span>{t.sharePageBtn}</span>
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="footer-version-btn"
            onClick={() => setVersionModalOpen(true)}
            title={lang === "zh" ? "查看版本紀錄" : "View Changelog"}
          >
            {CURRENT_PORTAL_VERSION}
          </button>
        </p>
      </footer>

      {/* Unified 2-tab Auth Modal: Sign In / Register */}
      <ModalDialog
        open={authModalOpen}
        title={t.authModalTitle}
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
        ) : (
          <div className="stack-md">
            <div className="seg-control" role="tablist" aria-label="Authentication Mode">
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

            <form className="stack-sm" onSubmit={handleAuthSubmit}>
              <div className="field">
                <label htmlFor="auth-display-name">
                  {authTab === "register" ? t.registerDisplayNameLabel : t.displayNameLabel}
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  className="input"
                  autoComplete="username"
                  minLength={2}
                  maxLength={20}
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
                  type="password"
                  className="input"
                  autoComplete={authTab === "register" ? "new-password" : "current-password"}
                  minLength={authTab === "register" ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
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

      {/* Profile Settings Modal (Display Name + Custom Avatar + Color + Sign Out) */}
      <ModalDialog
        open={profileModalOpen}
        title={t.profileTitle}
        onClose={() => setProfileModalOpen(false)}
        closeLabel={t.close}
      >
        <form className="stack-md" onSubmit={handleProfileSave}>
          <div className="profile-header-meta">
            <p className="muted-note">{t.profileSubtitle}</p>
            {user?.role === "owner" && <span className="badge badge-danger">{t.roleOwnerBadge}</span>}
            {user?.role === "admin" && <span className="badge badge-both">{t.roleAdminBadge}</span>}
            {user?.status === "pending" && (
              <span className="badge badge-warn-subtle">{lang === "zh" ? "待批核" : "Pending"}</span>
            )}
          </div>

          <div className="profile-avatar-editor">
            <Avatar
              name={profileName || user?.displayName || "User"}
              color={profileColor}
              src={profileAvatarUrl || undefined}
              size={72}
            />
            <div className="profile-avatar-controls">
              <span className="profile-avatar-caption">{t.profileAvatarLabel}</span>
              <div className="row-gap wrap-row">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  hidden
                  onChange={handleAvatarFileChange}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap"
                  disabled={isOffline}
                  onClick={() => avatarFileInputRef.current?.click()}
                >
                  <ImageIcon size={14} />
                  <span>{t.profileUploadBtn}</span>
                </button>
                {profileAvatarUrl && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost btn-nowrap"
                    disabled={isOffline}
                    onClick={() => setProfileAvatarUrl(null)}
                  >
                    <RefreshIcon size={13} />
                    <span>{t.profileResetAvatarBtn}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="profile-display-name">{t.profileDisplayNameLabel}</label>
            <input
              id="profile-display-name"
              type="text"
              className="input"
              minLength={2}
              maxLength={20}
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              disabled={isOffline}
              required
            />
          </div>

          <div className="field">
            <span>{t.profileColorLabel}</span>
            <div className="color-swatches" role="radiogroup" aria-label={t.profileColorLabel}>
              {AVATAR_PALETTE.map((hex) => {
                const selected = profileColor.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={hex}
                    className={`color-swatch ${selected ? "selected" : ""}`}
                    style={{ backgroundColor: hex }}
                    disabled={isOffline}
                    onClick={() => setProfileColor(hex)}
                  />
                );
              })}
            </div>
          </div>

          {user?.role === "owner" && (
            <div className="devmode-card">
              <label className="devmode-toggle-row">
                <div className="min-w-0">
                  <strong>{t.devModeLabel}</strong>
                  <p className="muted-sm">{t.devModeHint}</p>
                </div>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={Boolean(user.devMode)}
                  onChange={(e) => handleToggleDevMode(e.target.checked)}
                />
              </label>
              {user.devMode && (
                <div className="devmode-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={clearingCache}
                    onClick={handleClearOfflineCache}
                  >
                    <RefreshIcon size={13} />
                    <span>{t.clearOfflineCacheBtn}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {profileError && (
            <div className="alert alert-danger" role="alert">
              {profileError}
            </div>
          )}

          <div className="profile-modal-actions">
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={profileSaving || isOffline}>
                {profileSaving ? t.profileSaving : t.profileSaveBtn}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => setProfileModalOpen(false)}
              >
                {t.cancel}
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-danger btn-nowrap"
              onClick={handleLogout}
            >
              <LogOutIcon size={14} />
              <span>{t.logoutBtn}</span>
            </button>
          </div>
        </form>
      </ModalDialog>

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
            alt="心繫古怪每一程 · 千變萬化聯合假鐵路"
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

      {/* Toast */}
      {toast && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          {toast.msg}
        </div>
      )}
    </div>
  );
}
