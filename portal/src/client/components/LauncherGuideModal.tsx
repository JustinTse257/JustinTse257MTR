import React, { useId, useMemo, useState } from "react";
import {
  filterLaunchers,
  LAUNCHER_GUIDES,
  type LauncherAccountFilter,
  type LauncherGuideEntry
} from "../../shared/launchers";
import type { Lang, LauncherVerifiedStatus, PortalConfig } from "../../shared/types";
import type { SuggestionPrefillRequest } from "../App";
import { ChevronDownIcon, CloseIcon, CopyIcon, ExternalLinkIcon, SearchIcon } from "./Icons";
import { ModalDialog } from "./ModalDialog";

const JAVAAGENT_ARG = "-javaagent:unsup.jar";

interface LauncherGuideModalProps {
  open: boolean;
  lang: Lang;
  config: PortalConfig;
  hideSuggestionsLink?: boolean;
  showDevicesFaqLink?: boolean;
  onOpenDevicesFaq?: () => void;
  onClose: () => void;
  onCopy: (text: string, label?: string) => void;
  onGoSuggestions: (prefill?: SuggestionPrefillRequest) => void;
}

const VERIFIED_LABELS: Record<LauncherVerifiedStatus, { zh: string; en: string; cls: string }> = {
  verified: { zh: "已實測", en: "Verified", cls: "badge-launcher-verified" },
  untested: { zh: "待實測", en: "Untested", cls: "badge-launcher-untested" },
  issue: { zh: "異常待修", en: "Degraded", cls: "badge-launcher-issue" }
};

function LauncherAccordionRow({
  item,
  lang,
  status,
  hideSuggestionsLink,
  onReport
}: {
  item: LauncherGuideEntry;
  lang: Lang;
  status: LauncherVerifiedStatus;
  hideSuggestionsLink: boolean;
  onReport: (launcherName: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const steps = lang === "zh" ? item.stepsZh : item.stepsEn;
  const warning = lang === "zh" ? item.warningZh : item.warningEn;
  const displayName = lang === "zh" ? item.nameZh : item.name;
  const statusMeta = VERIFIED_LABELS[status] || VERIFIED_LABELS.untested;

  const handleSummaryClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("a")) return;
    const sel = window.getSelection?.();
    if (sel && sel.toString().length > 0 && e.currentTarget.contains(sel.anchorNode)) {
      return;
    }
    setIsOpen((prev) => !prev);
  };

  return (
    <div className={`launcher-acc-item${isOpen ? " is-open" : ""}`}>
      <div className="launcher-acc-summary" onClick={handleSummaryClick}>
        <span className="launcher-acc-title-wrap">
          <strong className="launcher-acc-name">{displayName}</strong>
          <span className="launcher-acc-badges">
            <span
              className={`badge ${
                item.accountType === "microsoft" ? "badge-ms-account" : "badge-offline-account"
              }`}
            >
              {item.accountType === "microsoft"
                ? lang === "zh"
                  ? "正版 Microsoft"
                  : "Microsoft"
                : lang === "zh"
                  ? "支援離線"
                  : "Offline OK"}
            </span>
            <span className={`badge ${statusMeta.cls}`}>
              {lang === "zh" ? statusMeta.zh : statusMeta.en}
            </span>
          </span>
        </span>
        {item.officialUrl && (
          <a
            href={item.officialUrl}
            target="_blank"
            rel="noreferrer"
            className="text-link launcher-acc-official"
            onClick={(e) => e.stopPropagation()}
          >
            <span>{item.officialUrlLabel || (lang === "zh" ? "官網" : "Site")}</span>
            <ExternalLinkIcon size={12} />
          </a>
        )}
        <button
          type="button"
          className="launcher-acc-toggle"
          aria-expanded={isOpen}
          aria-controls={panelId}
          aria-label={
            isOpen
              ? lang === "zh"
                ? `收合 ${displayName} 安裝步驟`
                : `Collapse ${displayName} setup steps`
              : lang === "zh"
                ? `展開 ${displayName} 安裝步驟`
                : `Expand ${displayName} setup steps`
          }
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen((prev) => !prev);
          }}
        >
          <ChevronDownIcon size={16} className="launcher-acc-chevron" />
        </button>
      </div>

      <div id={panelId} className="launcher-acc-panel" aria-hidden={!isOpen} inert={!isOpen ? true : undefined}>
        <div className="launcher-acc-panel-inner">
          <div className="launcher-acc-body">
            {warning && <div className="launcher-warn-box">{warning}</div>}
            <ol className="launcher-steps-list">
              {steps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
            {!hideSuggestionsLink && (
              <div className="launcher-acc-footer">
                <button
                  type="button"
                  className="btn-link-inline launcher-report-link"
                  onClick={() => onReport(item.name)}
                >
                  {lang === "zh" ? "回報問題／實測結果 →" : "Report Issue / Test Result →"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LauncherGuideModal({
  open,
  lang,
  config,
  hideSuggestionsLink = false,
  showDevicesFaqLink = false,
  onOpenDevicesFaq,
  onClose,
  onCopy,
  onGoSuggestions
}: LauncherGuideModalProps) {
  const [query, setQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState<LauncherAccountFilter>("all");
  const [recommendOpen, setRecommendOpen] = useState(false);
  const [showAllGroupB, setShowAllGroupB] = useState(false);

  const statusMap = config.launcherVerifiedStatus || {};
  const hasSearch = query.trim().length > 0;

  const counts = useMemo(() => {
    const base = filterLaunchers(query, "all");
    return {
      all: base.length,
      microsoft: base.filter((l) => l.accountType === "microsoft").length,
      offline: base.filter((l) => l.accountType === "offline-or-microsoft").length
    };
  }, [query]);

  const filtered = useMemo(() => filterLaunchers(query, accountFilter), [query, accountFilter]);
  const groupA = useMemo(() => filtered.filter((l) => l.category === "auto"), [filtered]);
  const groupBAll = useMemo(() => filtered.filter((l) => l.category === "multi-instance"), [filtered]);
  const groupBPopular = useMemo(() => groupBAll.filter((l) => l.popular), [groupBAll]);
  const groupBExtra = useMemo(() => groupBAll.filter((l) => !l.popular), [groupBAll]);

  const effectiveShowExtra = hasSearch || showAllGroupB || accountFilter !== "all";
  const groupBVisible = effectiveShowExtra ? groupBAll : groupBPopular;

  const handleReportLauncher = (launcherName?: string) => {
    onClose();
    onGoSuggestions({
      tab: "feedback",
      subType: "installer_bug",
      targetName: launcherName
        ? lang === "zh"
          ? `[啟動器回報] ${launcherName}`
          : `[Launcher Report] ${launcherName}`
        : lang === "zh"
          ? "[新增啟動器建議] "
          : "[Launcher Request] "
    });
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={lang === "zh" ? "各啟動器安裝指南" : "Launcher Installation Guides"}
      closeLabel={lang === "zh" ? "關閉" : "Close"}
      size="wide"
    >
      <div className="stack-md launcher-modal-body">
        {/* Default-collapsed Recommendation Box (no duplicate anti-conflict box) */}
        <details
          className="launcher-recommend-details"
          open={recommendOpen}
          onToggle={(e) => setRecommendOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary className="launcher-recommend-summary">
            <span className="launcher-recommend-title">
              <span className="launcher-recommend-emoji" aria-hidden="true">✨</span>
              <span>
                {lang === "zh"
                  ? "尚未安裝啟動器？按帳號推薦下載"
                  : "Need a Launcher? Recommended by Account Type"}
              </span>
            </span>
            <span className="launcher-expand-pill">
              {recommendOpen
                ? lang === "zh"
                  ? "收合 ▴"
                  : "Collapse ▴"
                : lang === "zh"
                  ? "展開 ▾"
                  : "Expand ▾"}
            </span>
          </summary>

          <div className="launcher-recommend-body">
            <p className="muted-sm" style={{ margin: 0 }}>
              {lang === "zh"
                ? `下載並安裝以下任一款啟動器，建立 MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin}，完全關閉啟動器後再執行首頁一行安裝指令即可。`
                : `Install any launcher below, create MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin}, fully close the launcher, then run the one-line command on Home.`}
            </p>
            <div className="launcher-account-split">
              <div className="launcher-account-box">
                <span className="badge badge-ms-account">
                  {lang === "zh" ? "正版 Microsoft 帳號玩家" : "Microsoft Account Players"}
                </span>
                <div className="launcher-account-links">
                  <a href="https://prismlauncher.org/" target="_blank" rel="noreferrer" className="chip-link">
                    <span>Prism Launcher</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                  <a href="https://www.minecraft.net/" target="_blank" rel="noreferrer" className="chip-link">
                    <span>{lang === "zh" ? "官方 Minecraft Launcher" : "Official Launcher"}</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                  <a href="https://fabricmc.net/use/installer/" target="_blank" rel="noreferrer" className="chip-link">
                    <span>Fabric Installer</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              </div>

              <div className="launcher-account-box">
                <span className="badge badge-offline-account">
                  {lang === "zh" ? "未買正版／離線帳號玩家" : "Offline / Non-Premium Players"}
                </span>
                <div className="launcher-account-links">
                  <a href="https://skmedix.pl/" target="_blank" rel="noreferrer" className="chip-link chip-link-featured">
                    <span>SKlauncher</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                  <a href="https://freesmlauncher.org/" target="_blank" rel="noreferrer" className="chip-link chip-link-featured">
                    <span>Freesm Launcher</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                  <a href="https://hmcl.huangyuhui.net/" target="_blank" rel="noreferrer" className="chip-link">
                    <span>HMCL</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                  <a href="https://github.com/Hex-Dragon/PCL2" target="_blank" rel="noreferrer" className="chip-link">
                    <span>PCL2</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </details>

        {/* Instant Search Across All 27 Launchers + 3 Account Filter Pills with Live Counts */}
        <div className="launcher-filter-bar">
          <div className="launcher-search-box">
            <SearchIcon size={15} className="launcher-search-icon" />
            <input
              type="search"
              className="input launcher-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === "zh"
                  ? `搜尋 ${LAUNCHER_GUIDES.length} 款啟動器...`
                  : `Search ${LAUNCHER_GUIDES.length} launchers...`
              }
              aria-label={lang === "zh" ? "搜尋啟動器" : "Search launchers"}
            />
            {query && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setQuery("")}
                aria-label={lang === "zh" ? "清除搜尋" : "Clear search"}
              >
                <CloseIcon size={13} />
              </button>
            )}
          </div>

          <div className="launcher-account-pills" role="group" aria-label={lang === "zh" ? "帳號類型篩選" : "Filter by account type"}>
            <button
              type="button"
              className={`filter-pill ${accountFilter === "all" ? "active" : ""}`}
              onClick={() => setAccountFilter("all")}
            >
              {lang === "zh" ? `全部 (${counts.all})` : `All (${counts.all})`}
            </button>
            <button
              type="button"
              className={`filter-pill ${accountFilter === "microsoft" ? "active" : ""}`}
              onClick={() => setAccountFilter("microsoft")}
            >
              {lang === "zh" ? `正版 Microsoft (${counts.microsoft})` : `Microsoft (${counts.microsoft})`}
            </button>
            <button
              type="button"
              className={`filter-pill ${accountFilter === "offline" ? "active" : ""}`}
              onClick={() => setAccountFilter("offline")}
            >
              {lang === "zh" ? `支援離線 (${counts.offline})` : `Offline Supported (${counts.offline})`}
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            <p>
              {lang === "zh"
                ? "找不到符合的啟動器，請嘗試其他關鍵字或參考下方「通用 3 步法」。"
                : "No matching launchers found. Try another keyword or follow the Universal 3-Step Guide below."}
            </p>
          </div>
        ) : (
          <>
            {/* Group A: 9 Auto-Integrated Launchers */}
            {groupA.length > 0 && (
              <section className="stack-xs">
                <div className="launcher-group-header">
                  <h4>
                    {lang === "zh"
                      ? `A. 全自動偵測與設定（${groupA.length} 款）`
                      : `A. Full Auto-Detection & Setup (${groupA.length})`}
                  </h4>
                  <span className="muted-xs">
                    {lang === "zh"
                      ? "安裝程式自動偵測並寫入 unsup.jar 與 JVM 參數"
                      : "Installer auto-detects and writes unsup.jar & JVM arguments"}
                  </span>
                </div>
                <div className="launcher-acc-list">
                  {groupA.map((item) => (
                    <LauncherAccordionRow
                      key={item.id}
                      item={item}
                      lang={lang}
                      status={statusMap[item.id] || "untested"}
                      hideSuggestionsLink={hideSuggestionsLink}
                      onReport={(name) => handleReportLauncher(name)}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Group B: Multi-Instance / Manual JVM Arg (Top 7 + Expandable +11) */}
            {groupBAll.length > 0 && (
              <section className="launcher-group-section">
                <div className="launcher-group-header launcher-group-header-action">
                  <div className="min-w-0">
                    <h4>
                      {lang === "zh"
                        ? `B. 多實例隔離／手動加入參數（${groupBAll.length} 款）`
                        : `B. Multi-Instance / Manual JVM Flag (${groupBAll.length})`}
                    </h4>
                    <span className="muted-xs">
                      {lang === "zh"
                        ? "建好 1.19.4 + Fabric 實例 → 安裝器選 [m] 指向實例資料夾 → 加入 JVM 參數"
                        : "Create 1.19.4 + Fabric instance → pick [m] in installer → add JVM flag"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    onClick={() => onCopy(JAVAAGENT_ARG, JAVAAGENT_ARG)}
                  >
                    <CopyIcon size={13} />
                    <span>{lang === "zh" ? `複製 ${JAVAAGENT_ARG}` : `Copy ${JAVAAGENT_ARG}`}</span>
                  </button>
                </div>

                <div className="launcher-acc-list">
                  {groupBVisible.map((item) => (
                    <LauncherAccordionRow
                      key={item.id}
                      item={item}
                      lang={lang}
                      status={statusMap[item.id] || "untested"}
                      hideSuggestionsLink={hideSuggestionsLink}
                      onReport={(name) => handleReportLauncher(name)}
                    />
                  ))}
                </div>

                {!hasSearch && accountFilter === "all" && groupBExtra.length > 0 && (
                  <div className="launcher-more-wrap">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-nowrap"
                      onClick={() => setShowAllGroupB((prev) => !prev)}
                    >
                      {showAllGroupB
                        ? lang === "zh"
                          ? `收合其餘 ${groupBExtra.length} 款啟動器 ▴`
                          : `Hide ${groupBExtra.length} More Launchers ▴`
                        : lang === "zh"
                          ? `顯示其餘 ${groupBExtra.length} 款啟動器 (+${groupBExtra.length}) ▾`
                          : `Show ${groupBExtra.length} More Launchers (+${groupBExtra.length}) ▾`}
                    </button>
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {/* Group C: Universal 3-Step Guide */}
        <section className="launcher-universal-card">
          <h4>
            {lang === "zh"
              ? "C. 其他任何 Java 版啟動器（通用 3 步法）"
              : "C. Any Other Java Edition Launcher (Universal 3-Step Guide)"}
          </h4>
          <p className="muted-sm" style={{ margin: 0 }}>
            {lang === "zh"
              ? "只要該啟動器支援 Minecraft 1.19.4 + Fabric Loader ≥ 0.18.4 及自訂 JVM 參數，均可依照以下通用流程使用："
              : "Any Java launcher supporting MC 1.19.4 + Fabric ≥ 0.18.4 and custom JVM arguments works with these 3 steps:"}
          </p>
          <ol className="launcher-steps-list">
            <li>
              {lang === "zh"
                ? `於啟動器建立 MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} 實例（建議獨立資料夾）並完全關閉啟動器。`
                : `Create an MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} instance (isolated folder recommended) and close the launcher.`}
            </li>
            <li>
              {lang === "zh"
                ? "執行首頁的一行安裝指令，選 [m] 手動輸入或選擇該實例的遊戲資料夾。"
                : "Run the one-line installer on Home and choose [m] to select that instance's game folder."}
            </li>
            <li>
              {lang === "zh"
                ? "在啟動器該實例的 JVM 參數加入 -javaagent:unsup.jar，之後啟動遊戲即自動同步。"
                : "Add -javaagent:unsup.jar to the instance's JVM arguments, then launch to auto-sync."}
            </li>
          </ol>

          <div className="launcher-universal-actions">
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-nowrap"
              onClick={() => onCopy(JAVAAGENT_ARG, JAVAAGENT_ARG)}
            >
              <CopyIcon size={13} />
              <span>{lang === "zh" ? `複製 ${JAVAAGENT_ARG}` : `Copy ${JAVAAGENT_ARG}`}</span>
            </button>
            {!hideSuggestionsLink && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => handleReportLauncher()}
              >
                {lang === "zh"
                  ? "沒有你的啟動器？前往建議區回報補充 →"
                  : "Launcher not listed? Request it on the Board →"}
              </button>
            )}
          </div>
        </section>

        {/* Unsupported Clients Notice */}
        <div className="alert alert-danger launcher-unsupported-box">
          <strong>{lang === "zh" ? "不支援的客戶端：" : "Unsupported Clients:"}</strong>{" "}
          {lang === "zh"
            ? "基岩版（手機／平板／Switch／主機）及封閉式 PvP 客戶端（如 Lunar Client、Badlion Client 等不支援自訂 Fabric 模組與 JVM 參數之客戶端）無法進入本服。"
            : "Bedrock Edition (Mobile / Console / Windows Bedrock) and closed PvP clients (such as Lunar Client or Badlion Client that block custom Fabric mods or JVM agents) are not supported."}
          <hr className="launcher-unsupported-divider" />
          <p className="launcher-unsupported-hint">
            {lang === "zh"
              ? "如使用 Android／iOS／鴻蒙第三方 Java 版啟動器或舊版 Windows／BSD，無須執行電腦指令，可改以 .mrpack 手動匯入"
              : "Using a third-party Java launcher on Android/iOS/HarmonyOS or legacy Windows/BSD? Skip the desktop command and import the .mrpack file manually"}
            {showDevicesFaqLink && onOpenDevicesFaq ? (
              <>
                {" → "}
                <button
                  type="button"
                  className="launcher-unsupported-link"
                  onClick={() => {
                    onClose();
                    onOpenDevicesFaq();
                  }}
                >
                  {lang === "zh" ? "查看支援裝置 FAQ" : "View Supported Devices FAQ"}
                </button>
              </>
            ) : lang === "zh" ? (
              "。"
            ) : (
              "."
            )}
          </p>
        </div>
      </div>
    </ModalDialog>
  );
}
