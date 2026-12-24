import React, { useMemo, useState } from "react";
import { getBuiltinModDescription } from "../../shared/modDescriptions";
import type { Lang, PackInventory, PortalConfig } from "../../shared/types";
import { getDict } from "../i18n";
import {
  AppleIcon,
  ChevronDownIcon,
  CopyIcon,
  ExternalLinkIcon,
  HelpCircleIcon,
  InfoTipIcon,
  RefreshIcon,
  WindowsIcon
} from "./Icons";

interface PublicHomeProps {
  lang: Lang;
  config: PortalConfig;
  pack: PackInventory | null;
  loading: boolean;
  onRefresh: () => void;
  onCopy: (text: string, label?: string) => void;
}

export function PublicHome({ lang, config, pack, loading, onRefresh, onCopy }: PublicHomeProps) {
  const t = getDict(lang);
  const [tab, setTab] = useState<"mods" | "rps">("mods");
  const [filter, setFilter] = useState("");

  const filteredMods = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = pack?.mods || [];
    if (!q) return list;
    return list.filter((m) => {
      const builtin = getBuiltinModDescription(m.slug);
      const zh = (m.summaryZh || builtin?.zh || "").toLowerCase();
      const en = (m.summaryEn || builtin?.en || "").toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.filename.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q) ||
        zh.includes(q) ||
        en.includes(q)
      );
    });
  }, [pack, filter]);

  const filteredRps = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = pack?.resourcePacks || [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q)
    );
  }, [pack, filter]);

  const faqItems = [
    { q: t.faqQ1, a: t.faqA1 },
    { q: t.faqQ2, a: t.faqA2 },
    { q: t.faqQ3, a: t.faqA3 }
  ];

  return (
    <div className="stack-lg">
      {/* Hero & One-Line Install */}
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
            <div className="spec-box spec-box-accent">
              <span className="spec-label">MTR Core</span>
              <strong>{config.mtrVersion}</strong>
            </div>
          </div>
        </div>

        <div className="install-grid">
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
        </div>

        <div className="hero-footer">
          <p className="tip-row muted-note">
            <InfoTipIcon size={15} className="tip-icon" />
            <span>{t.closeLauncherTip}</span>
          </p>
          <div className="launcher-links-groups">
            <div className="launcher-links">
              <span className="muted-note">{t.officialLauncherRequired}</span>
              <a href="https://fabricmc.net/use/installer/" target="_blank" rel="noreferrer" className="chip-link">
                <span>Fabric Installer</span>
                <ExternalLinkIcon size={12} />
              </a>
            </div>
            <div className="launcher-links">
              <span className="muted-note">{t.recommendedLaunchers}</span>
              <a href="https://prismlauncher.org/" target="_blank" rel="noreferrer" className="chip-link">
                <span>Prism Launcher</span>
                <ExternalLinkIcon size={12} />
              </a>
              <a href="https://modrinth.com/app" target="_blank" rel="noreferrer" className="chip-link">
                <span>Modrinth App</span>
                <ExternalLinkIcon size={12} />
              </a>
            </div>
          </div>
        </div>
      </section>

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

      {/* Live Mods & Resource Packs Inventory */}
      <section className="card">
        <div className="section-toolbar pack-toolbar">
          <div className="tablist pack-tablist" role="tablist" aria-label="Pack Inventory">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "mods"}
              className={`tab-btn ${tab === "mods" ? "active" : ""}`}
              onClick={() => setTab("mods")}
            >
              <span>{t.tabMods}</span>
              <span className="count-pill">{pack?.mods.length ?? 0}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "rps"}
              className={`tab-btn ${tab === "rps" ? "active" : ""}`}
              onClick={() => setTab("rps")}
            >
              <span>{t.tabRps}</span>
              <span className="count-pill">{pack?.resourcePacks.length ?? 0}</span>
            </button>
          </div>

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
        </div>

        {loading && !pack ? (
          <div className="empty-state">{t.loading}</div>
        ) : tab === "mods" ? (
          <div className="inventory-grid">
            {filteredMods.map((mod) => {
              const showSeparateFilename =
                mod.filename.replace(/\.jar$/i, "").toLowerCase() !== mod.versionLabel.toLowerCase();
              const builtin = getBuiltinModDescription(mod.slug);
              const summary =
                lang === "zh"
                  ? mod.summaryZh || builtin?.zh || mod.summaryEn || builtin?.en
                  : mod.summaryEn || builtin?.en || mod.summaryZh || builtin?.zh;
              return (
                <article key={mod.path} className="item-card">
                  <div className="item-card-top">
                    <h3 className="item-name">{mod.name}</h3>
                    <span className={`badge ${mod.side === "client" ? "badge-client" : "badge-both"}`}>
                      {mod.side === "client" ? t.sideClient : t.sideBoth}
                    </span>
                  </div>
                  {summary && (
                    <p className="item-desc" title={summary}>
                      {summary}
                    </p>
                  )}
                  {showSeparateFilename && (
                    <p className="item-meta mono" title={mod.filename}>
                      {mod.filename}
                    </p>
                  )}
                  <div className="item-card-bottom">
                    <div className="item-card-tags">
                      <span className="version-tag" title={mod.versionLabel}>
                        {mod.versionLabel}
                      </span>
                      {mod.mtr3Locked && <span className="badge badge-warn-subtle">MTR 3.2.2</span>}
                    </div>
                    <a href={mod.sourceUrl} target="_blank" rel="noreferrer" className="text-link item-source-link">
                      <span>{t.sourceLink}</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        ) : filteredRps.length === 0 ? (
          <div className="empty-state">
            <p>{t.noRpsYet}</p>
          </div>
        ) : (
          <div className="inventory-grid">
            {filteredRps.map((rp) => (
              <article key={rp.path} className="item-card">
                <div className="item-card-top">
                  <h3 className="item-name">{rp.name}</h3>
                  <span className={`badge ${rp.mode === "auto" ? "badge-paxi" : "badge-optional"}`}>
                    {rp.mode === "auto" ? t.rpAuto : t.rpOptional}
                  </span>
                </div>
                <p className="item-meta mono" title={rp.filename}>
                  {rp.filename}
                </p>
                <div className="item-card-bottom">
                  <div className="item-card-tags">
                    <span className="version-tag" title={rp.path}>
                      {rp.path}
                    </span>
                  </div>
                  <a href={rp.sourceUrl} target="_blank" rel="noreferrer" className="text-link item-source-link">
                    <span>{t.sourceLink}</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
