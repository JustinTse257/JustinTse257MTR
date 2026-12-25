import React, { useMemo, useState } from "react";
import { filterLaunchers, type LauncherGuideEntry } from "../../shared/launchers";
import type { Lang, PortalConfig } from "../../shared/types";
import {
  AlertIcon,
  BookOpenIcon,
  CopyIcon,
  ExternalLinkIcon,
  InfoTipIcon,
  RocketIcon,
  SearchIcon
} from "./Icons";
import { ModalDialog } from "./ModalDialog";

interface LauncherGuideModalProps {
  open: boolean;
  lang: Lang;
  config: PortalConfig;
  hideSuggestionsLink?: boolean;
  onClose: () => void;
  onCopy: (text: string, label?: string) => void;
  onGoSuggestions: () => void;
}

export function LauncherGuideModal({
  open,
  lang,
  config,
  hideSuggestionsLink = false,
  onClose,
  onCopy,
  onGoSuggestions
}: LauncherGuideModalProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => filterLaunchers(query), [query]);
  const autoList = useMemo(() => filtered.filter((l) => l.category === "auto"), [filtered]);
  const multiList = useMemo(() => filtered.filter((l) => l.category === "multi-instance"), [filtered]);

  const renderLauncherCard = (item: LauncherGuideEntry) => {
    const isMsOnly = item.accountType === "microsoft";
    const steps = lang === "zh" ? item.stepsZh : item.stepsEn;
    const warning = lang === "zh" ? item.warningZh : item.warningEn;

    return (
      <article key={item.id} className="launcher-guide-card">
        <div className="launcher-guide-card-head">
          <div className="launcher-guide-name-wrap">
            <h4 className="launcher-guide-name">{lang === "zh" ? item.nameZh : item.name}</h4>
            <span className={`badge ${isMsOnly ? "badge-ms-account" : "badge-offline-account"}`}>
              {isMsOnly
                ? lang === "zh"
                  ? "需正版 Microsoft 帳號"
                  : "Microsoft Account Required"
                : lang === "zh"
                  ? "支援離線／正版帳號"
                  : "Offline / Microsoft Account"}
            </span>
          </div>
          {item.officialUrl && (
            <a
              href={item.officialUrl}
              target="_blank"
              rel="noreferrer"
              className="text-link link-nowrap launcher-official-link"
            >
              <span>{item.officialUrlLabel || (lang === "zh" ? "官方網站" : "Official Site")}</span>
              <ExternalLinkIcon size={12} />
            </a>
          )}
        </div>

        {warning && (
          <div className="launcher-warn-box">
            <AlertIcon size={14} className="launcher-warn-icon" />
            <span>{warning}</span>
          </div>
        )}

        <ol className="launcher-steps-list">
          {steps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ol>
      </article>
    );
  };

  return (
    <ModalDialog
      open={open}
      size="wide"
      title={lang === "zh" ? "各啟動器安裝指南 (Launcher Guides)" : "Minecraft Launcher Setup Guides"}
      onClose={onClose}
      closeLabel={lang === "zh" ? "關閉" : "Close"}
    >
      <div className="stack-md launcher-modal-body">
        {/* Top Beginner Onboarding Card: "Haven't installed any launcher yet?" */}
        <section className="launcher-onboarding-card">
          <div className="launcher-section-head">
            <RocketIcon size={16} />
            <h3>{lang === "zh" ? "尚未安裝任何啟動器？新手 3 步入門" : "No Launcher Installed Yet? 3-Step Quick Start"}</h3>
          </div>

          <ol className="launcher-onboarding-steps">
            <li>
              {lang === "zh"
                ? "先下載下方適合你帳號類型的啟動器並完成登入。"
                : "Download a launcher matching your account type below and sign in."}
            </li>
            <li>
              {lang === "zh" ? (
                <>
                  建立 <code>MC {config.mcVersion} + Fabric ≥ {config.fabricLoaderMin}</code> 後，
                  <strong>完全關閉啟動器</strong>。
                </>
              ) : (
                <>
                  Create an <code>MC {config.mcVersion} + Fabric ≥ {config.fabricLoaderMin}</code> profile/instance,
                  then <strong>close the launcher completely</strong>.
                </>
              )}
            </li>
            <li>
              {lang === "zh"
                ? "再返回網站上方執行一行安裝指令，即可自動同步全部模組與資源包。"
                : "Run the one-line install command on the Home page to auto-sync all mods and resource packs."}
            </li>
          </ol>

          <div className="launcher-account-split">
            <div className="launcher-account-box">
              <div className="launcher-account-title">
                <span className="badge badge-ms-account">
                  {lang === "zh" ? "正版 Microsoft 帳號玩家" : "Licensed Microsoft Account"}
                </span>
              </div>
              <p className="muted-sm">
                {lang === "zh"
                  ? "推薦 Prism Launcher（免費開源輕量、安裝器自動偵測實例）或官方 Minecraft Launcher："
                  : "Recommended: Prism Launcher (free, open-source, auto-detected by our installer) or Official Minecraft Launcher:"}
              </p>
              <div className="row-gap wrap-row">
                <a href="https://prismlauncher.org/" target="_blank" rel="noreferrer" className="chip-link">
                  <span>Prism Launcher</span>
                  <ExternalLinkIcon size={12} />
                </a>
                <a href="https://www.minecraft.net/" target="_blank" rel="noreferrer" className="chip-link">
                  <span>{lang === "zh" ? "官方 Minecraft Launcher" : "Official Minecraft Launcher"}</span>
                  <ExternalLinkIcon size={12} />
                </a>
                <a href="https://fabricmc.net/use/installer/" target="_blank" rel="noreferrer" className="chip-link">
                  <span>{lang === "zh" ? "Fabric Installer（官方啟動器必備）" : "Fabric Installer (for Official Launcher)"}</span>
                  <ExternalLinkIcon size={12} />
                </a>
              </div>
            </div>

            <div className="launcher-account-box">
              <div className="launcher-account-title">
                <span className="badge badge-offline-account">
                  {lang === "zh" ? "未買正版／離線帳號玩家" : "Offline / Non-Licensed Account"}
                </span>
              </div>
              <p className="muted-sm">
                {lang === "zh"
                  ? "推薦 HMCL、PCL2 或 SKlauncher（唯一官方網址：https://skmedix.pl/，切勿從山寨網下載以防木馬）："
                  : "Recommended: HMCL, PCL2, or SKlauncher (ONLY official URL: https://skmedix.pl/ — avoid fake sites to prevent malware):"}
              </p>
              <div className="row-gap wrap-row">
                <a href="https://hmcl.huangyuhui.net/" target="_blank" rel="noreferrer" className="chip-link">
                  <span>HMCL</span>
                  <ExternalLinkIcon size={12} />
                </a>
                <span className="chip-link chip-static">PCL2</span>
                <a href="https://skmedix.pl/" target="_blank" rel="noreferrer" className="chip-link">
                  <span>SKlauncher (skmedix.pl)</span>
                  <ExternalLinkIcon size={12} />
                </a>
              </div>
            </div>
          </div>
          <div className="launcher-isolation-note">
            <InfoTipIcon size={15} className="tip-icon" />
            <span>
              {lang === "zh"
                ? "防衝突小貼士：整合包已內建或標記為「可選」的優化模組（如 Sodium 等），請直接於開遊戲時的 unsup 彈窗勾選，勿手動重複放入同名 .jar 至 mods/ 以免重複模組衝突。"
                : 'Conflict Tip: Optimization mods bundled or marked as "Optional" in the modpack (such as Sodium) can be toggled directly in the unsup launch popup — do not manually drop duplicate .jar files into mods/ to avoid duplicate mod conflicts.'}
            </span>
          </div>
        </section>

        {/* Instant Local Search Bar + Quick Copy JVM Arg */}
        <div className="launcher-search-row">
          <div className="launcher-search-box">
            <SearchIcon size={15} className="launcher-search-icon" />
            <input
              type="search"
              className="input launcher-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === "zh"
                  ? "即時搜尋啟動器名稱（例如 Prism、HMCL、PCL2、SKlauncher、Modrinth...）"
                  : "Filter launchers instantly (e.g. Prism, HMCL, PCL2, SKlauncher, Modrinth...)"
              }
              aria-label={lang === "zh" ? "搜尋啟動器" : "Search launchers"}
            />
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary btn-nowrap"
            onClick={() => onCopy("-javaagent:unsup.jar", "JVM Argument")}
            title={lang === "zh" ? "複製常用 JVM 參數" : "Copy JVM argument"}
          >
            <CopyIcon size={13} />
            <span className="mono">-javaagent:unsup.jar</span>
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            <p>
              {lang === "zh"
                ? `找不到符合「${query}」的啟動器。請參考下方「通用 3 步法」或到建議區回報！`
                : `No launchers matched "${query}". See the universal 3-step guide below or request it on the Board!`}
            </p>
          </div>
        ) : (
          <div className="stack-md">
            {/* Group A: Auto-Integrated Launchers */}
            {autoList.length > 0 && (
              <section className="stack-sm">
                <div className="launcher-group-header">
                  <BookOpenIcon size={15} />
                  <h3>
                    {lang === "zh"
                      ? `A. 一鍵自動整合類（安裝器自動偵測／寫入設定）(${autoList.length})`
                      : `A. One-Click Auto-Integrated (Auto-Detected by Installer) (${autoList.length})`}
                  </h3>
                </div>
                <div className="launcher-isolation-note">
                  <InfoTipIcon size={15} className="tip-icon" />
                  <span>
                    {lang === "zh"
                      ? "版本隔離說明：官方啟動器與 Prism Launcher 會自動使用獨立資料夾，無需手動開啟版本隔離；若使用 SKlauncher 或 TLauncher 且已自行開啟「版本隔離／獨立實例資料夾」，執行安裝器時請選擇該 1.19.4 Fabric 版本的獨立資料夾並確認 JVM 參數包含 -javaagent:unsup.jar。"
                      : "Version Isolation Note: Official Launcher and Prism Launcher automatically use isolated folders with no extra setup. If you use SKlauncher or TLauncher with version isolation / separate instance folders enabled, select that 1.19.4 Fabric instance folder in the installer and confirm JVM arguments include -javaagent:unsup.jar."}
                  </span>
                </div>
                <div className="launcher-grid">{autoList.map(renderLauncherCard)}</div>
              </section>
            )}

            {/* Group B: Multi-Instance Isolated Launchers */}
            {multiList.length > 0 && (
              <section className="stack-sm">
                <div className="launcher-group-header">
                  <BookOpenIcon size={15} />
                  <h3>
                    {lang === "zh"
                      ? `B. 多實例隔離類（手動選實例資料夾 + 加 JVM 參數）(${multiList.length})`
                      : `B. Multi-Instance Isolated Launchers (${multiList.length})`}
                  </h3>
                </div>
                <div className="launcher-isolation-note">
                  <InfoTipIcon size={15} className="tip-icon" />
                  <span>
                    {lang === "zh"
                      ? `共通步驟：先在啟動器建立 MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} 實例 → 執行安裝器輸入 [m] 手動選擇該實例資料夾 → 於實例 JVM 參數加入 -javaagent:unsup.jar。`
                      : `Common Steps: Create an MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} instance → run installer & choose [m] to select that instance folder → add -javaagent:unsup.jar to the instance JVM arguments.`}
                  </span>
                </div>
                <div className="launcher-grid">{multiList.map(renderLauncherCard)}</div>
              </section>
            )}
          </div>
        )}

        {/* Group C: Any Other Java Edition Launcher (Universal 3-Step Method) */}
        <section className="launcher-universal-card">
          <h3>
            {lang === "zh"
              ? "C. 其他任何 Java 版啟動器（通用 3 步法）"
              : "C. Any Other Java Edition Launcher (Universal 3-Step Method)"}
          </h3>
          <p className="muted-sm">
            {lang === "zh"
              ? `只要啟動器支援 Minecraft ${config.mcVersion} + Fabric Loader ≥ ${config.fabricLoaderMin} 並允許自訂 JVM 參數，皆可透過以下通用步驟使用：`
              : `Any launcher supporting Minecraft ${config.mcVersion} + Fabric Loader ≥ ${config.fabricLoaderMin} and custom JVM arguments works with these 3 steps:`}
          </p>
          <ol className="launcher-steps-list">
            <li>
              {lang === "zh"
                ? `建立並準備好 MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} 實例後，完全關閉啟動器。`
                : `Create an MC ${config.mcVersion} + Fabric ≥ ${config.fabricLoaderMin} instance and close the launcher completely.`}
            </li>
            <li>
              {lang === "zh"
                ? "執行網站上方的一行安裝指令，輸入 [m] 手動選擇該實例的遊戲資料夾（包含 mods 資料夾的目錄）。"
                : "Run the one-line installer above and select [m] to point to that instance's game directory."}
            </li>
            <li>
              {lang === "zh"
                ? "在啟動器該實例的 JVM 參數中加入 -javaagent:unsup.jar，之後啟動遊戲即會自動同步。"
                : "Add -javaagent:unsup.jar to the instance's JVM arguments, then launch to auto-sync."}
            </li>
          </ol>
          {!hideSuggestionsLink && (
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                onClick={() => {
                  onClose();
                  onGoSuggestions();
                }}
              >
                <span>
                  {lang === "zh"
                    ? "沒有你的啟動器？前往建議區回報補充"
                    : "Missing your launcher? Request it on the Board"}
                </span>
              </button>
            </div>
          )}
        </section>

        {/* Unsupported Clients Notice */}
        <div className="alert alert-danger launcher-unsupported-box">
          <div className="alert-title-row">
            <AlertIcon size={15} />
            <strong>{lang === "zh" ? "不支援的客戶端" : "Unsupported Clients"}</strong>
          </div>
          <p>
            {lang === "zh"
              ? "本伺服器為 Java 版 Fabric 模組伺服器，不支援 Minecraft 基岩版（Bedrock／手機／平板／主機），亦不支援不允許載入 Fabric 模組或自訂 JVM 參數的封閉式 PvP 客戶端。"
              : "This is a Java Edition Fabric modded server. Minecraft Bedrock Edition (Mobile / Console / Windows Bedrock) and closed PvP clients that disallow Fabric mods or custom JVM arguments are not supported."}
          </p>
        </div>
      </div>
    </ModalDialog>
  );
}
