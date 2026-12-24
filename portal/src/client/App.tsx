import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Lang, PackInventory, PortalConfig, PublicUser, SuggestionItem } from "../shared/types";
import { api } from "./api";
import { AdminDashboard } from "./components/AdminDashboard";
import { Avatar } from "./components/Avatar";
import { ClockIcon, CopyIcon, ExternalLinkIcon, LockIcon } from "./components/Icons";
import { ModalDialog } from "./components/ModalDialog";
import { PublicHome } from "./components/PublicHome";
import { SuggestionsView } from "./components/SuggestionsView";
import { getDict, loadSavedLang, saveLang, SITE_NAMES } from "./i18n";

const DEFAULT_CONFIG: PortalConfig = {
  siteNameZh: SITE_NAMES.zh,
  siteNameEn: SITE_NAMES.en,
  mcVersion: "1.19.4",
  fabricLoaderMin: "0.18.4",
  mtrVersion: "3.2.2",
  macInstallCmd: "curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-mac.sh | bash",
  winInstallCmd: "irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex",
  inviteRequired: false,
  repoUrl: "https://github.com/JustinTse257/JustinTse257MTR",
  aternosModsUrl: "https://aternos.org/addons/"
};

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadSavedLang());
  const t = getDict(lang);

  const [page, setPage] = useState<"home" | "suggestions" | "admin">("home");
  const [adminInitialTab, setAdminInitialTab] = useState<"members" | "modrinth" | "external" | "manage" | "review">(
    "members"
  );

  const [config, setConfig] = useState<PortalConfig>(DEFAULT_CONFIG);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [pack, setPack] = useState<PackInventory | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [loadingPack, setLoadingPack] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [pendingMemberCount, setPendingMemberCount] = useState(0);

  // Easter egg: 5 consecutive clicks on Header Logo within 3 seconds
  const logoClicksRef = useRef<number[]>([]);
  const [easterEggOpen, setEasterEggOpen] = useState(false);

  // Auth modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register" | "admin">("login");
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

  // Toast
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "err" } | null>(null);

  const showToast = useCallback((msg: string, tone: "ok" | "err" = "ok") => {
    setToast({ msg, tone });
  }, []);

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

  const loadPack = useCallback(
    async (force = false) => {
      setLoadingPack(true);
      try {
        const inv = await api.getPack(force);
        setPack(inv);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load pack", "err");
      } finally {
        setLoadingPack(false);
      }
    },
    [showToast]
  );

  const loadSuggestions = useCallback(
    async (force = false) => {
      setLoadingSuggestions(true);
      try {
        const res = await api.listSuggestions(force);
        setSuggestions(res.items);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load suggestions", "err");
      } finally {
        setLoadingSuggestions(false);
      }
    },
    [showToast]
  );

  const loadSession = useCallback(async () => {
    try {
      const me = await api.getMe();
      setUser(me.user);
      if (me.user?.role === "admin") {
        api
          .adminListUsers()
          .then((res) => setPendingMemberCount(res.pendingCount))
          .catch(() => {});
      } else {
        setPendingMemberCount(0);
      }
      return me.user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    api
      .getConfig()
      .then(setConfig)
      .catch(() => {});
    loadPack(false);
    loadSuggestions(false);
    loadSession().then((u) => {
      if (window.location.hash === "#admin-members") {
        setAdminInitialTab("members");
        if (u?.role === "admin") {
          setPage("admin");
        } else {
          setAuthTab("admin");
          setAuthModalOpen(true);
        }
      }
    });
  }, [loadPack, loadSession, loadSuggestions]);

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

  const openAuthModal = (tab: "login" | "register" | "admin") => {
    setAuthTab(tab);
    setAuthError("");
    setRegisteredNotice(null);
    setPassword("");
    setAuthModalOpen(true);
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
        setUser(res.user);
        setRegisteredNotice({
          displayName: res.user.displayName,
          zh: res.notifyAdminTextZh,
          en: res.notifyAdminTextEn
        });
        setPassword("");
        setInviteCode("");
      } else if (authTab === "admin") {
        const res = await api.login({ mode: "admin", password });
        setUser(res.user);
        setAuthModalOpen(false);
        setPassword("");
        setPage("admin");
        showToast(lang === "zh" ? "管理員已登入" : "Signed in as Admin", "ok");
        api
          .adminListUsers()
          .then((u) => setPendingMemberCount(u.pendingCount))
          .catch(() => {});
      } else {
        const res = await api.login({ mode: "member", displayName: displayName.trim(), password });
        setUser(res.user);
        setAuthModalOpen(false);
        setPassword("");
        showToast(
          lang === "zh" ? `歡迎回來，${res.user.displayName}！` : `Welcome back, ${res.user.displayName}!`,
          "ok"
        );
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setPendingMemberCount(0);
    if (page === "admin") setPage("home");
    showToast(lang === "zh" ? "已登出" : "Signed out", "ok");
  };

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
                <span className="brand-sub">MC 1.19.4 · Fabric · MTR 3.2.2</span>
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
                <div className="user-pill">
                  <Avatar name={user.displayName} color={user.avatarColor} initials={user.initials} size={26} />
                  <div className="user-pill-text">
                    <strong className="user-pill-name">{user.displayName}</strong>
                    {user.status === "pending" && (
                      <span className="pending-tag">{lang === "zh" ? "待批核" : "Pending"}</span>
                    )}
                  </div>
                  <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={handleLogout}>
                    {t.logoutBtn}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-header-login btn-nowrap"
                  onClick={() => openAuthModal("login")}
                >
                  <span className="hide-mobile">{t.loginBtn}</span>
                  <span className="show-mobile">{t.loginBtnShort}</span>
                </button>
              )}
            </div>
          </div>

          <nav className="main-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-btn ${page === "home" ? "active" : ""}`}
              onClick={() => setPage("home")}
            >
              <span>{t.navHome}</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${page === "suggestions" ? "active" : ""}`}
              onClick={() => setPage("suggestions")}
            >
              <span>{t.navSuggestions}</span>
            </button>
            {user?.role === "admin" ? (
              <button
                type="button"
                className={`nav-btn ${page === "admin" ? "active" : ""}`}
                onClick={() => setPage("admin")}
              >
                <LockIcon size={14} />
                <span>{t.navAdmin}</span>
                {pendingMemberCount > 0 && <span className="red-dot-badge">{pendingMemberCount}</span>}
              </button>
            ) : (
              <button
                type="button"
                className="nav-btn nav-btn-subtle"
                onClick={() => openAuthModal("admin")}
              >
                <LockIcon size={14} />
                <span>{t.adminLoginBtn}</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="container">
        {page === "home" && (
          <PublicHome
            lang={lang}
            config={config}
            pack={pack}
            loading={loadingPack}
            onRefresh={() => loadPack(user?.role === "admin")}
            onCopy={handleCopy}
          />
        )}

        {page === "suggestions" && (
          <SuggestionsView
            lang={lang}
            user={user}
            pack={pack}
            suggestions={suggestions}
            loading={loadingSuggestions}
            onRefreshSuggestions={() => loadSuggestions(user?.role === "admin")}
            onOpenAuth={(tab) => openAuthModal(tab)}
            onToast={showToast}
            onCopy={handleCopy}
          />
        )}

        {page === "admin" && user?.role === "admin" && (
          <AdminDashboard
            lang={lang}
            config={config}
            pack={pack}
            suggestions={suggestions}
            initialTab={adminInitialTab}
            onRefreshAll={() => {
              loadPack(true);
              loadSuggestions(true);
            }}
            onToast={showToast}
            onCopy={handleCopy}
            onPendingCountChange={setPendingMemberCount}
          />
        )}
      </main>

      <footer className="site-footer">
        <p className="footer-row">
          <span>{t.siteName} · Packwiz + unsup ·</span>
          <a href={config.repoUrl} target="_blank" rel="noreferrer" className="text-link link-nowrap">
            <span>GitHub Repository</span>
            <ExternalLinkIcon size={12} />
          </a>
        </p>
      </footer>

      {/* Auth Modal (Member Login / Register / Admin Login) */}
      <ModalDialog
        open={authModalOpen}
        title={
          authTab === "register"
            ? t.memberRegisterTitle
            : authTab === "admin"
              ? t.adminLoginTitle
              : t.memberLoginTitle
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
        ) : (
          <div className="stack-md">
            {authTab !== "admin" && (
              <div className="seg-control">
                <button
                  type="button"
                  className={`seg-btn ${authTab === "login" ? "active" : ""}`}
                  onClick={() => {
                    setAuthTab("login");
                    setAuthError("");
                  }}
                >
                  {t.memberLoginTitle}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${authTab === "register" ? "active" : ""}`}
                  onClick={() => {
                    setAuthTab("register");
                    setAuthError("");
                  }}
                >
                  {t.memberRegisterTitle}
                </button>
              </div>
            )}

            <form className="stack-sm" onSubmit={handleAuthSubmit}>
              {authTab !== "admin" && (
                <div className="field">
                  <label htmlFor="auth-display-name">{t.displayNameLabel}</label>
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
              )}

              <div className="field">
                <label htmlFor="auth-password">{t.passwordLabel}</label>
                <input
                  id="auth-password"
                  type="password"
                  className="input"
                  autoComplete={authTab === "register" ? "new-password" : "current-password"}
                  minLength={authTab === "admin" ? 1 : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus={authTab === "admin"}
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

              <button type="submit" className="btn btn-primary btn-full" disabled={authSubmitting}>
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

      {/* Toast */}
      {toast && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          {toast.msg}
        </div>
      )}
    </div>
  );
}
