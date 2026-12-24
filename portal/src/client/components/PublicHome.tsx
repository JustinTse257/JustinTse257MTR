import React, { useMemo, useState } from "react";
import type { Lang, PackInventory, PortalConfig } from "../../shared/types";
import { getDict } from "../i18n";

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
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.filename.toLowerCase().includes(q) ||
        m.slug.toLowerCase().includes(q)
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
        r.path.toLowerCase().includes(q)
    );
  }, [pack, filter]);

  return (
    <div className="stack-lg">
      {/* Hero & One-Line Install */}
      <section className="card hero-card">
        <div className="hero-top">
          <div>
            <div className="lock-pill">
              <span className="dot-red" aria-hidden="true" />
              {t.lockBanner}
            </div>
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
              <strong>&gt;= {config.fabricLoaderMin}</strong>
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
              <span className="cmd-title">🍎 {t.macInstallLabel}</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onCopy(config.macInstallCmd, t.macInstallLabel)}
              >
                {t.copy}
              </button>
            </div>
            <pre className="cmd-code">
              <code>{config.macInstallCmd}</code>
            </pre>
          </div>

          <div className="cmd-card">
            <div className="cmd-header">
              <span className="cmd-title">🪟 {t.winInstallLabel}</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onCopy(config.winInstallCmd, t.winInstallLabel)}
              >
                {t.copy}
              </button>
            </div>
            <pre className="cmd-code">
              <code>{config.winInstallCmd}</code>
            </pre>
          </div>
        </div>

        <div className="hero-footer">
          <p className="muted-note">💡 {t.closeLauncherTip}</p>
          <div className="launcher-links">
            <span className="muted-note">{t.recommendedLaunchers}</span>
            <a href="https://prismlauncher.org/" target="_blank" rel="noreferrer" className="chip-link">
              Prism Launcher ↗
            </a>
            <a href="https://modrinth.com/app" target="_blank" rel="noreferrer" className="chip-link">
              Modrinth App ↗
            </a>
            <a href="https://fabricmc.net/use/installer/" target="_blank" rel="noreferrer" className="chip-link">
              Fabric Installer ↗
            </a>
          </div>
        </div>
      </section>

      {/* Live Mods & Resource Packs Inventory */}
      <section className="card">
        <div className="section-toolbar">
          <div className="tablist" role="tablist" aria-label="Pack Inventory">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "mods"}
              className={`tab-btn ${tab === "mods" ? "active" : ""}`}
              onClick={() => setTab("mods")}
            >
              {t.tabMods}
              <span className="count-pill">{pack?.mods.length ?? 0}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "rps"}
              className={`tab-btn ${tab === "rps" ? "active" : ""}`}
              onClick={() => setTab("rps")}
            >
              {t.tabRps}
              <span className="count-pill">{pack?.resourcePacks.length ?? 0}</span>
            </button>
          </div>

          <div className="toolbar-actions">
            <input
              type="search"
              className="input input-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t.searchFilterPlaceholder}
              aria-label={t.searchFilterPlaceholder}
            />
            <button type="button" className="btn btn-sm btn-ghost" onClick={onRefresh} disabled={loading}>
              {loading ? t.loading : `↻ ${t.refresh}`}
            </button>
          </div>
        </div>

        {loading && !pack ? (
          <div className="empty-state">{t.loading}</div>
        ) : tab === "mods" ? (
          <div className="inventory-grid">
            {filteredMods.map((mod) => (
              <article key={mod.path} className="item-card">
                <div className="item-card-top">
                  <h3 className="item-name">{mod.name}</h3>
                  <span className={`badge ${mod.side === "client" ? "badge-client" : "badge-both"}`}>
                    {mod.side === "client" ? t.sideClient : t.sideBoth}
                  </span>
                </div>
                <p className="item-meta mono">{mod.filename}</p>
                <div className="item-card-bottom">
                  <span className="version-tag">{mod.versionLabel}</span>
                  <div className="item-links">
                    {mod.mtr3Locked && (
                      <span className="badge badge-warn-subtle">MTR 3.2.2</span>
                    )}
                    <a href={mod.sourceUrl} target="_blank" rel="noreferrer" className="text-link">
                      {t.sourceLink} ↗
                    </a>
                  </div>
                </div>
              </article>
            ))}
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
                <p className="item-meta mono">{rp.filename}</p>
                <div className="item-card-bottom">
                  <span className="muted-sm mono">{rp.path}</span>
                  <a href={rp.sourceUrl} target="_blank" rel="noreferrer" className="text-link">
                    {t.sourceLink} ↗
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
