import React, { useEffect, useMemo, useState } from "react";
import type {
  ChangelogItem,
  Lang,
  PackInventory,
  PortalConfig,
  PublicChangelogEntry,
  PublicUser,
  ServerConnectionResponse,
  VisibilityMap
} from "../../shared/types";
import { api } from "../api";
import { getDict } from "../i18n";
import {
  AppleIcon,
  BookOpenIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  HelpCircleIcon,
  InfoTipIcon,
  LockIcon,
  RefreshIcon,
  ServerIcon,
  WindowsIcon
} from "./Icons";
import { LauncherGuideModal } from "./LauncherGuideModal";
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
  onGoSuggestions: () => void;
  onCopy: (text: string, label?: string) => void;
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
  onCopy
}: PublicHomeProps) {
  const t = getDict(lang);
  const [tab, setTab] = useState<"mods" | "rps">("mods");
  const [filter, setFilter] = useState("");
  const [expandedDesc, setExpandedDesc] = useState<Record<string, boolean>>({});
  const [launcherGuideOpen, setLauncherGuideOpen] = useState(false);

  const serverVis = visibility?.server_connection;
  const installVis = visibility?.install_sync;
  const installMacVis = visibility?.install_sync_macos;
  const installWinVis = visibility?.install_sync_windows;
  const terminalMerge = config.installTerminalMerge;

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
  const modsVis = visibility?.mods || pack?.visibility?.mods;
  const rpsVis = visibility?.resourcepacks || pack?.visibility?.resourcepacks;
  const suggestionsVis = visibility?.suggestions;

  const isServerHidden = Boolean(serverVis && !serverVis.visible && serverVis.displayMode === "hidden");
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
  const isDevMode = user?.role === "owner" && Boolean(user.devMode);
  const [changelogMode, setChangelogMode] = useState<"summary" | "git">("summary");
  const effectiveChangelogMode: "summary" | "git" = isDevMode ? changelogMode : "summary";
  const [summaryItems, setSummaryItems] = useState<PublicChangelogEntry[]>([]);
  const [gitItems, setGitItems] = useState<ChangelogItem[]>([]);
  const [changelogPage, setChangelogPage] = useState(0);
  const [changelogHasMore, setChangelogHasMore] = useState(false);
  const [changelogLoading, setChangelogLoading] = useState(false);
  const [changelogError, setChangelogError] = useState("");

  const loadChangelog = async (nextPage: number, append: boolean, targetMode: "summary" | "git" = effectiveChangelogMode) => {
    if (changelogLoading) return;
    setChangelogLoading(true);
    setChangelogError("");
    try {
      const res = await api.getChangelog(nextPage, 20, targetMode);
      if (res.mode === "git") {
        setGitItems((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((x) => x.sha));
          return [...prev, ...res.items.filter((x) => !seen.has(x.sha))];
        });
      } else {
        setSummaryItems((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
        });
      }
      setChangelogPage(res.page);
      setChangelogHasMore(res.hasMore);
    } catch (err) {
      setChangelogError(err instanceof Error ? err.message : "Failed to load changelog");
    } finally {
      setChangelogLoading(false);
    }
  };

  const handleSwitchChangelogMode = (nextMode: "summary" | "git") => {
    if (nextMode === changelogMode) return;
    setChangelogMode(nextMode);
    setChangelogPage(0);
    setChangelogHasMore(false);
    void loadChangelog(1, false, nextMode);
  };

  const toggleDesc = (path: string) => {
    setExpandedDesc((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const filteredMods = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = pack?.mods || [];
    if (!q) return list;
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.filename.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        (m.descriptionZh || "").toLowerCase().includes(q) ||
        (m.descriptionEn || "").toLowerCase().includes(q)
    );
  }, [pack, filter]);

  const filteredRps = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = pack?.resourcePacks || [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q) ||
        (r.descriptionZh || "").toLowerCase().includes(q) ||
        (r.descriptionEn || "").toLowerCase().includes(q)
    );
  }, [pack, filter]);

  const faqItems = [
    { q: t.faqQ1, a: t.faqA1 },
    { q: t.faqQ2, a: t.faqA2 },
    { q: t.faqQ3, a: t.faqA3 },
    { q: t.faqQ4, a: t.faqA4 }
  ];

  const serverNote =
    lang === "zh"
      ? serverInfo?.noteZh || serverInfo?.noteEn || ""
      : serverInfo?.noteEn || serverInfo?.noteZh || "";

  return (
    <div className="stack-lg">
      {/* Server Connection Address Card (Visibility-driven single source of truth) */}
      {!isServerHidden && (
        <section className="card server-addr-card">
          <div className="server-addr-head">
            <div className="server-addr-title-row">
              <ServerIcon size={18} className="server-addr-icon" />
              <h2 className="server-addr-title">
                {lang === "zh" ? "伺服器連線位址" : "Server Connection Address"}
              </h2>
            </div>
            <span className="server-ver-badge">
              MC {config.mcVersion} · Fabric ≥ {config.fabricLoaderMin} · MTR {config.mtrVersion}
            </span>
          </div>

          {serverVis && !serverVis.visible && serverVis.displayMode === "notice" ? (
            <VisibilityNoticeOverlay
              lang={lang}
              hideMessage={serverVis.hideMessage}
              messageZh={serverVis.messageZh}
              messageEn={serverVis.messageEn}
              variant="card"
              action={
                !user && serverVis.showAuthButtons ? (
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
                ) : undefined
              }
            />
          ) : (
            <div className="stack-sm">
              {!serverInfo || !serverInfo.authorized ? (
                <div className="server-addr-pending">
                  <ClockIcon size={15} />
                  <span>{t.loading}</span>
                </div>
              ) : serverInfo.address ? (
                <div className="server-addr-row">
                  <div className="server-addr-value-wrap">
                    <span className="server-addr-label">{lang === "zh" ? "主連線位址" : "Primary Address"}</span>
                    <code className="server-addr-code">{serverInfo.address}</code>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary btn-nowrap"
                    onClick={() => onCopy(serverInfo.address!, lang === "zh" ? "伺服器位址" : "Server Address")}
                  >
                    <CopyIcon size={13} />
                    <span>{t.copy}</span>
                  </button>
                </div>
              ) : (
                <div className="server-addr-maintenance">
                  <InfoTipIcon size={15} />
                  <span>
                    {lang === "zh"
                      ? "管理員尚未設定主連線位址"
                      : "Server address has not been configured yet."}
                  </span>
                </div>
              )}

              {serverInfo?.authorized && serverInfo.backupAddress && (
                <div className="server-addr-row server-addr-row-backup">
                  <div className="server-addr-value-wrap">
                    <span className="server-addr-label">
                      {lang === "zh" ? "備用／動態位址" : "Backup / Dynamic Address"}
                    </span>
                    <code className="server-addr-code server-addr-code-sm">{serverInfo.backupAddress}</code>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    onClick={() =>
                      onCopy(serverInfo.backupAddress!, lang === "zh" ? "備用位址" : "Backup Address")
                    }
                  >
                    <CopyIcon size={13} />
                    <span>{t.copy}</span>
                  </button>
                </div>
              )}

              {(serverNote || (serverInfo?.authorized && serverInfo.helperUrl)) && (
                <div className="server-addr-meta">
                  {serverNote && (
                    <p className="tip-row muted-note">
                      <InfoTipIcon size={14} className="tip-icon" />
                      <span>{serverNote}</span>
                    </p>
                  )}
                  {serverInfo?.authorized && serverInfo.helperUrl && (
                    <a
                      href={serverInfo.helperUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="chip-link"
                    >
                      <span>{lang === "zh" ? "開啟伺服器狀態／輔助連結" : "Open Server Helper Link"}</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Hero & One-Line Install (Visibility + login-gated) */}
      {!isInstallHidden && (
        <section className="card hero-card">
          <div className="hero-top">
            <div className="hero-copy">
              <h2 className="hero-title">{t.heroTitle}</h2>
              <p className="hero-subtitle">{t.heroSubtitle}</p>
            </div>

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
                <span className="spec-label">MTR Core</span>
                <strong>{config.mtrVersion}</strong>
              </div>
            </div>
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
          ) : installVis && !installVis.visible && installVis.displayMode === "notice" ? (
            <VisibilityNoticeOverlay
              lang={lang}
              hideMessage={installVis.hideMessage}
              messageZh={installVis.messageZh}
              messageEn={installVis.messageEn}
              variant="commands"
              action={renderLockAuthActions(installVis.showAuthButtons)}
            />
          ) : (
            <>
              <div className="hero-pre-bar">
                <p className="tip-row muted-note">
                  <InfoTipIcon size={15} className="tip-icon" />
                  <span>{t.closeLauncherTip}</span>
                </p>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap launcher-guide-trigger"
                  onClick={() => setLauncherGuideOpen(true)}
                >
                  <BookOpenIcon size={14} />
                  <span>{t.launcherGuideBtn}</span>
                </button>
              </div>

              {(() => {
                const macHidden = Boolean(installMacVis && !installMacVis.visible && installMacVis.displayMode === "hidden");
                const winHidden = Boolean(installWinVis && !installWinVis.visible && installWinVis.displayMode === "hidden");
                const macNotice =
                  installMacVis && !installMacVis.visible && installMacVis.displayMode === "notice"
                    ? installMacVis
                    : null;
                const winNotice =
                  installWinVis && !installWinVis.visible && installWinVis.displayMode === "notice"
                    ? installWinVis
                    : null;

                const macUnlocked = !macHidden && !macNotice && Boolean(config.macInstallCmd);
                const winUnlocked = !winHidden && !winNotice && Boolean(config.winInstallCmd);
                const canPendingSuggest = Boolean(config.suggestionBoard?.allowSubmitRoles?.includes("pending"));

                const buildPendingNote = () => {
                  if (lang === "zh") {
                    const installPart =
                      macUnlocked && winUnlocked
                        ? "你現已可安裝並同步整合包"
                        : macUnlocked
                          ? "你現已可使用 macOS 安裝指令（Windows 指令暫未開放）"
                          : winUnlocked
                            ? "你現已可使用 Windows 安裝指令（macOS 指令暫未開放）"
                            : "一鍵安裝指令暫未對待批核帳號開放";
                    const suggestPart = canPendingSuggest
                      ? "並已可於建議板提交建議與催更。"
                      : "待批核後即可提交建議與催更。";
                    return `帳號待管理員批核中：${installPart}；${suggestPart}`;
                  }
                  const installPartEn =
                    macUnlocked && winUnlocked
                      ? "you can already install & sync the modpack"
                      : macUnlocked
                        ? "the macOS install command is available (Windows is currently locked)"
                        : winUnlocked
                          ? "the Windows install command is available (macOS is currently locked)"
                          : "one-line install commands are currently locked for pending accounts";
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

                if (macHidden && winHidden) {
                  return pendingBanner;
                }

                if (macNotice && winNotice && terminalMerge?.enabled) {
                  const bothBlank = Boolean(macNotice.hideMessage && winNotice.hideMessage);
                  return (
                    <>
                      {pendingBanner}
                      <div className="cmd-card-locked-merged">
                        <VisibilityNoticeOverlay
                          lang={lang}
                          theme="dark"
                          hideMessage={bothBlank}
                          messageZh={bothBlank ? "" : terminalMerge.messageZh}
                          messageEn={bothBlank ? "" : terminalMerge.messageEn}
                          variant="commands"
                          action={renderLockAuthActions(Boolean(macNotice.showAuthButtons || winNotice.showAuthButtons))}
                        />
                      </div>
                    </>
                  );
                }

                const singleVisible = macHidden !== winHidden;
                return (
                  <>
                    {pendingBanner}
                    <div className="install-grid" style={singleVisible ? { gridTemplateColumns: "1fr" } : undefined}>
                      {!macHidden &&
                        (macNotice ? (
                          <div className="cmd-card cmd-card-locked">
                            <div className="cmd-header">
                              <span className="cmd-title">
                                <AppleIcon size={16} />
                                <span>{t.macInstallLabel}</span>
                              </span>
                              <span className="cmd-locked-badge">
                                <LockIcon size={12} aria-hidden="true" />
                                <span>{lang === "zh" ? "已鎖定" : "Locked"}</span>
                              </span>
                            </div>
                            <VisibilityNoticeOverlay
                              lang={lang}
                              theme="dark"
                              hideMessage={macNotice.hideMessage}
                              messageZh={macNotice.messageZh}
                              messageEn={macNotice.messageEn}
                              variant="terminal"
                              action={renderLockAuthActions(macNotice.showAuthButtons)}
                            />
                          </div>
                        ) : config.macInstallCmd ? (
                          <div className="cmd-card">
                            <div className="cmd-header">
                              <span className="cmd-title">
                                <AppleIcon size={16} />
                                <span>{t.macInstallLabel}</span>
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary btn-nowrap"
                                onClick={() => onCopy(config.macInstallCmd, t.macInstallLabel)}
                              >
                                <CopyIcon size={13} />
                                <span>{t.copy}</span>
                              </button>
                            </div>
                            <pre className="cmd-code">
                              <code>{config.macInstallCmd}</code>
                            </pre>
                            <details className="install-help">
                              <summary className="install-help-summary">
                                <span>{t.macHelpSummary}</span>
                                <ChevronDownIcon size={14} className="details-chevron" />
                              </summary>
                              <ol className="install-help-steps">
                                <li>{t.macHelpStep1}</li>
                                <li>{t.macHelpStep2}</li>
                              </ol>
                            </details>
                          </div>
                        ) : null)}

                      {!winHidden &&
                        (winNotice ? (
                          <div className="cmd-card cmd-card-locked">
                            <div className="cmd-header">
                              <span className="cmd-title">
                                <WindowsIcon size={15} />
                                <span>{t.winInstallLabel}</span>
                              </span>
                              <span className="cmd-locked-badge">
                                <LockIcon size={12} aria-hidden="true" />
                                <span>{lang === "zh" ? "已鎖定" : "Locked"}</span>
                              </span>
                            </div>
                            <VisibilityNoticeOverlay
                              lang={lang}
                              theme="dark"
                              hideMessage={winNotice.hideMessage}
                              messageZh={winNotice.messageZh}
                              messageEn={winNotice.messageEn}
                              variant="terminal"
                              action={renderLockAuthActions(winNotice.showAuthButtons)}
                            />
                          </div>
                        ) : config.winInstallCmd ? (
                          <div className="cmd-card">
                            <div className="cmd-header">
                              <span className="cmd-title">
                                <WindowsIcon size={15} />
                                <span>{t.winInstallLabel}</span>
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary btn-nowrap"
                                onClick={() => onCopy(config.winInstallCmd, t.winInstallLabel)}
                              >
                                <CopyIcon size={13} />
                                <span>{t.copy}</span>
                              </button>
                            </div>
                            <pre className="cmd-code">
                              <code>{config.winInstallCmd}</code>
                            </pre>
                            <details className="install-help">
                              <summary className="install-help-summary">
                                <span>{t.winHelpSummary}</span>
                                <ChevronDownIcon size={14} className="details-chevron" />
                              </summary>
                              <ol className="install-help-steps">
                                <li>{t.winHelpStep1}</li>
                                <li>{t.winHelpStep2}</li>
                              </ol>
                            </details>
                          </div>
                        ) : null)}
                    </div>
                  </>
                );
              })()}
            </>
          )}
        </section>
      )}

      <LauncherGuideModal
        open={launcherGuideOpen}
        lang={lang}
        config={config}
        hideSuggestionsLink={isSuggestionsHidden}
        onClose={() => setLauncherGuideOpen(false)}
        onCopy={onCopy}
        onGoSuggestions={onGoSuggestions}
      />

      {/* Collapsible FAQ (collapsed by default to keep home clean) */}
      <details className="card faq-card">
        <summary className="faq-summary">
          <div className="faq-summary-left">
            <HelpCircleIcon size={17} className="faq-icon" />
            <span className="faq-summary-title">{t.faqTitle}</span>
            <span className="faq-summary-hint">{t.faqHint}</span>
          </div>
          <ChevronDownIcon size={16} className="details-chevron" />
        </summary>
        <div className="faq-list">
          {faqItems.map((item, idx) => (
            <div key={idx} className="faq-item">
              <h3 className="faq-q">{item.q}</h3>
              <p className="faq-a">{item.a}</p>
            </div>
          ))}
        </div>
      </details>

      {/* Live Mods & Resource Packs Inventory (respects independent mods & resourcepacks visibility) */}
      {!(isModsHidden && isRpsHidden) && (
        <section className="card">
          {(() => {
            const activeBanner =
              tab === "mods"
                ? (!modsVis || modsVis.visible ? pack?.pinnedNotices?.mods : undefined)
                : (!rpsVis || rpsVis.visible ? pack?.pinnedNotices?.resourcepacks : undefined);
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
            ) : filter.trim() && filteredMods.length === 0 ? (
              <div className="empty-state empty-search-state" role="status">
                <p>{t.noSearchResults}</p>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary btn-nowrap"
                  onClick={() => setFilter("")}
                >
                  {t.clearSearchBtn}
                </button>
              </div>
            ) : (
              <div className="inventory-grid">
                {(() => {
                  const entries = pack?.displayEntries?.mods;
                  const q = filter.trim().toLowerCase();
                  if (!entries || q) {
                    return filteredMods.map((mod) => {
                      const desc =
                        lang === "zh" ? mod.descriptionZh || mod.descriptionEn : mod.descriptionEn || mod.descriptionZh;
                      const isExpanded = Boolean(expandedDesc[mod.path]);
                      return (
                        <article key={mod.path} className="item-card">
                          {renderItemHighlight(mod.highlight)}
                          <div className="item-card-top">
                            <h3 className="item-name">{mod.name}</h3>
                            <span
                              className={`badge ${
                                mod.side === "client"
                                  ? "badge-client"
                                  : mod.side === "server"
                                    ? "badge-server"
                                    : "badge-both"
                              }`}
                              title={mod.side === "server" ? t.sideServer : undefined}
                            >
                              {mod.side === "client"
                                ? t.sideClient
                                : mod.side === "server"
                                  ? t.sideServerShort
                                  : t.sideBoth}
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
                          {mod.side === "client" && mod.optional && mod.optionalDescription && (
                            <p className="item-option-note">
                              <strong>unsup:</strong> {mod.optionalDescription}
                            </p>
                          )}
                          <div className="item-card-bottom">
                            <div className="item-bottom-left">
                              <span className="version-tag" title={mod.filename}>
                                {mod.versionLabel}
                              </span>
                              {mod.mtr3Locked && <span className="badge badge-warn-subtle">MTR 3.2.2</span>}
                              {mod.side === "client" && mod.optional && (
                                <>
                                  <span className="badge badge-optional-mod" title={mod.optionalDescription || undefined}>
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
                    });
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
                        <article key={entry.token} className="item-card item-card-locked-merged" aria-label={lang === "zh" ? `${entry.count} 個籌備中項目` : `${entry.count} items in preparation`}>
                          <div className="item-locked-inner">
                            <span className="item-locked-icon" aria-hidden="true">🔒</span>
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
                            <span className="item-locked-icon" aria-hidden="true">🔒</span>
                            {!entry.hideMessage && (entry.messageZh || entry.messageEn) && (
                              <span className="item-locked-msg">
                                {lang === "zh" ? entry.messageZh : entry.messageEn}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    }
                    const mod = entry.item;
                    const desc =
                      lang === "zh" ? mod.descriptionZh || mod.descriptionEn : mod.descriptionEn || mod.descriptionZh;
                    const isExpanded = Boolean(expandedDesc[mod.path]);
                    return (
                      <article key={mod.path} className="item-card">
                        {renderItemHighlight(mod.highlight)}
                        <div className="item-card-top">
                          <h3 className="item-name">{mod.name}</h3>
                          <span
                            className={`badge ${
                              mod.side === "client"
                                ? "badge-client"
                                : mod.side === "server"
                                  ? "badge-server"
                                  : "badge-both"
                            }`}
                            title={mod.side === "server" ? t.sideServer : undefined}
                          >
                            {mod.side === "client"
                              ? t.sideClient
                              : mod.side === "server"
                                ? t.sideServerShort
                                : t.sideBoth}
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
                        {mod.side === "client" && mod.optional && mod.optionalDescription && (
                          <p className="item-option-note">
                            <strong>unsup:</strong> {mod.optionalDescription}
                          </p>
                        )}
                        <div className="item-card-bottom">
                          <div className="item-bottom-left">
                            <span className="version-tag" title={mod.filename}>
                              {mod.versionLabel}
                            </span>
                            {mod.mtr3Locked && <span className="badge badge-warn-subtle">MTR 3.2.2</span>}
                            {mod.side === "client" && mod.optional && (
                              <>
                                <span className="badge badge-optional-mod" title={mod.optionalDescription || undefined}>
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
          ) : filter.trim() && filteredRps.length === 0 ? (
            <div className="empty-state empty-search-state" role="status">
              <p>{t.noSearchResults}</p>
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                onClick={() => setFilter("")}
              >
                {t.clearSearchBtn}
              </button>
            </div>
          ) : filteredRps.length === 0 && !(pack?.displayEntries?.resourcePacks || []).some((e) => e.kind !== "item") ? (
            <div className="empty-state">
              <p>{t.noRpsYet}</p>
            </div>
          ) : (
            <div className="inventory-grid">
              {(() => {
                const entries = pack?.displayEntries?.resourcePacks;
                const q = filter.trim().toLowerCase();
                if (!entries || q) {
                  return filteredRps.map((rp) => {
                    const desc =
                      lang === "zh" ? rp.descriptionZh || rp.descriptionEn : rp.descriptionEn || rp.descriptionZh;
                    const isExpanded = Boolean(expandedDesc[rp.path]);
                    return (
                      <article key={rp.path} className="item-card">
                        {renderItemHighlight(rp.highlight)}
                        <div className="item-card-top">
                          <h3 className="item-name">{rp.name}</h3>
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
                        {rp.optional && rp.optionalDescription && (
                          <p className="item-option-note">
                            <strong>unsup:</strong> {rp.optionalDescription}
                          </p>
                        )}
                        <div className="item-card-bottom">
                          <div className="item-bottom-left">
                            <span className="version-tag" title={rp.filename}>
                              {rp.filename.replace(/\.zip$/i, "")}
                            </span>
                            {rp.optional && (
                              <>
                                <span className="badge badge-optional-mod" title={rp.optionalDescription || undefined}>
                                  {t.optionalModBadge}
                                </span>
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
                  });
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
                      <article key={entry.token} className="item-card item-card-locked-merged" aria-label={lang === "zh" ? `${entry.count} 個籌備中項目` : `${entry.count} items in preparation`}>
                        <div className="item-locked-inner">
                          <span className="item-locked-icon" aria-hidden="true">🔒</span>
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
                          <span className="item-locked-icon" aria-hidden="true">🔒</span>
                          {!entry.hideMessage && (entry.messageZh || entry.messageEn) && (
                            <span className="item-locked-msg">
                              {lang === "zh" ? entry.messageZh : entry.messageEn}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  }
                  const rp = entry.item;
                  const desc =
                    lang === "zh" ? rp.descriptionZh || rp.descriptionEn : rp.descriptionEn || rp.descriptionZh;
                  const isExpanded = Boolean(expandedDesc[rp.path]);
                  return (
                    <article key={rp.path} className="item-card">
                      {renderItemHighlight(rp.highlight)}
                      <div className="item-card-top">
                        <h3 className="item-name">{rp.name}</h3>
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
                      {rp.optional && rp.optionalDescription && (
                        <p className="item-option-note">
                          <strong>unsup:</strong> {rp.optionalDescription}
                        </p>
                      )}
                      <div className="item-card-bottom">
                        <div className="item-bottom-left">
                          <span className="version-tag" title={rp.filename}>
                            {rp.filename.replace(/\.zip$/i, "")}
                          </span>
                          {rp.optional && (
                            <>
                              <span className="badge badge-optional-mod" title={rp.optionalDescription || undefined}>
                                {t.optionalModBadge}
                              </span>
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
                });
              })()}
            </div>
          )}
        </section>
      )}

      {/* Collapsible Plain-Language Changelog (hidden when both mods & resourcepacks are masked) */}
      {!(modsVis && !modsVis.visible && rpsVis && !rpsVis.visible) && (
      <details
        className="card faq-card"
        onToggle={(e) => {
          if ((e.currentTarget as HTMLDetailsElement).open && changelogPage === 0 && !changelogLoading) {
            loadChangelog(1, false, effectiveChangelogMode);
          }
        }}
      >
        <summary className="faq-summary">
          <div className="faq-summary-left">
            <ClockIcon size={17} className="faq-icon" />
            <span className="faq-summary-title">
              {lang === "zh" ? "近期更新紀錄 (Changelog)" : "Recent Updates (Changelog)"}
            </span>
            <span className="faq-summary-hint">
              {lang === "zh" ? "點擊展開瀏覽模組與資源包更新摘要" : "Click to browse mod & resource pack updates"}
            </span>
          </div>
          <ChevronDownIcon size={16} className="details-chevron" />
        </summary>
        <div className="faq-list">
          {isDevMode && (
            <div className="seg-control" role="tablist" aria-label="Changelog Mode" style={{ marginBottom: "0.75rem" }}>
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
              <p className="muted-note">
                {lang === "zh" ? "暫無 Git 提交紀錄。" : "No Git commits yet."}
              </p>
            ) : (
              <div className="stack-sm">
                {gitItems.map((c) => (
                  <div key={c.sha} className="faq-item">
                    <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
                      <a href={c.url} target="_blank" rel="noreferrer" className="text-link">
                        <strong>{c.message}</strong>
                        <ExternalLinkIcon size={12} />
                      </a>
                      <span className="muted-sm">
                        {new Date(c.date).toLocaleString(lang === "zh" ? "zh-HK" : "en-US", {
                          timeZone: "Asia/Hong_Kong"
                        })}{" "}
                        · {c.author}
                      </span>
                    </div>
                  </div>
                ))}
                {changelogHasMore && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={changelogLoading}
                    onClick={() => loadChangelog(changelogPage + 1, true, "git")}
                  >
                    {changelogLoading
                      ? lang === "zh"
                        ? "載入中..."
                        : "Loading..."
                      : lang === "zh"
                        ? "載入更多更新紀錄"
                        : "Load More Updates"}
                  </button>
                )}
              </div>
            )
          ) : changelogLoading && summaryItems.length === 0 ? (
            <p className="muted-note">{t.loading}</p>
          ) : summaryItems.length === 0 ? (
            <p className="muted-note">
              {lang === "zh" ? "目前暫無模組或資源包更新紀錄" : "No mod or resource pack updates yet."}
            </p>
          ) : (
            <div className="stack-sm">
              {summaryItems.map((entry) => (
                <div key={entry.id} className="faq-item">
                  <div className="row-gap wrap-row" style={{ justifyContent: "space-between", width: "100%" }}>
                    <strong>{lang === "zh" ? entry.summaryZh : entry.summaryEn}</strong>
                    <span className="muted-sm">
                      {new Date(entry.createdAt).toLocaleString(lang === "zh" ? "zh-HK" : "en-US", {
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
                  onClick={() => loadChangelog(changelogPage + 1, true, "summary")}
                >
                  {changelogLoading
                    ? lang === "zh"
                      ? "載入中..."
                      : "Loading..."
                    : lang === "zh"
                      ? "載入更多更新紀錄"
                      : "Load More Updates"}
                </button>
              )}
            </div>
          )}
        </div>
      </details>
      )}
    </div>
  );
}
