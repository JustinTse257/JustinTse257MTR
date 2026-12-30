import type { BatchOperation, Lang, PackInventory } from "../../../shared/types";
import { bothOptionalWarning, serverOnlyInstallNote } from "../../../shared/sideOptional";
import { getDict } from "../../i18n";
import { AlertIcon, CloseIcon, PackageIcon, SearchIcon } from "../Icons";
import { TargetVersionField } from "../TargetVersionField";
import { detectModrinthSide, findDuplicateMatch } from "./adminHelpers";
import type { ModSide, RpMode } from "./adminTypes";
import type { AdminModrinthAddState } from "./useAdminModrinthAdd";

interface AdminModrinthAddTabProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  hidden: boolean;
  savingDraft: boolean;
  pack: PackInventory | null;
  queue: BatchOperation[];
  state: AdminModrinthAddState;
  pushQueue: (ops: BatchOperation[]) => void;
}

export function AdminModrinthAddTab({
  lang,
  isOwner,
  isOffline,
  hidden,
  savingDraft,
  pack,
  queue,
  state,
  pushQueue
}: AdminModrinthAddTabProps) {
  const t = getDict(lang);
  const {
    mrType,
    setMrType,
    mrQuery,
    setMrQuery,
    mrOnly1194,
    setMrOnly1194,
    mrHits,
    mrTotalHits,
    mrHasMore,
    mrSearched,
    mrError,
    mrLoading,
    mrLoadingMore,
    mrSideMap,
    setMrSideMap,
    mrOptMap,
    setMrOptMap,
    mrRpModeMap,
    setMrRpModeMap,
    mrSelected,
    setMrSelected,
    mrFormName,
    setMrFormName,
    mrFormUrl,
    setMrFormUrl,
    mrFormSide,
    setMrFormSide,
    mrFormOptional,
    setMrFormOptional,
    mrFormRpMode,
    setMrFormRpMode,
    mrFormRpOptional,
    setMrFormRpOptional,
    mrFormOptDefault,
    setMrFormOptDefault,
    mrFormOptDesc,
    setMrFormOptDesc,
    mrFormDraftOwnerOnly,
    setMrFormDraftOwnerOnly,
    mrFormHasProject,
    mrFormVersions,
    mrFormVersionId,
    setMrFormVersionId,
    mrFormVerLoading,
    mrFormVerError,
    abortAndClearMrFormVersions,
    resetMrAddForm,
    clearMrResults,
    handleMrQueryChange,
    handleMrSearch,
    handleMrLoadMore,
    selectMrHitForForm,
    handleQueueMrForm,
    handleSaveMrAsDraft,
    buildMrOp,
    queueSelectedMr
  } = state;

  return (
    <div
      role="tabpanel"
      aria-labelledby="add-tab-modrinth"
      hidden={hidden}
      className="stack-md"
    >
      <section className="card stack-md">
        <div className="section-toolbar">
          <div className="seg-control">
            <button
              type="button"
              className={`seg-btn ${mrType === "mod" ? "active" : ""}`}
              onClick={() => {
                if (mrType === "mod") return;
                setMrType("mod");
                clearMrResults();
                resetMrAddForm();
              }}
            >
              {lang === "zh" ? "搜尋模組 (1.19.4 Fabric)" : "Search Mods (1.19.4 Fabric)"}
            </button>
            <button
              type="button"
              className={`seg-btn ${mrType === "resourcepack" ? "active" : ""}`}
              onClick={() => {
                if (mrType === "resourcepack") return;
                setMrType("resourcepack");
                clearMrResults();
                resetMrAddForm();
              }}
            >
              {lang === "zh" ? "搜尋資源包" : "Search Resource Packs"}
            </button>
          </div>
          {Object.values(mrSelected).some(Boolean) && (
            <button type="button" className="btn btn-sm btn-primary btn-nowrap" onClick={queueSelectedMr}>
              + {lang === "zh" ? "將已勾選加入清單" : "Queue Selected"} (
              {Object.values(mrSelected).filter(Boolean).length})
            </button>
          )}
        </div>

        <form className="search-row" onSubmit={handleMrSearch}>
          <div className="search-input-wrap">
            <input
              type="text"
              className="input search-input-with-clear"
              value={mrQuery}
              onChange={(e) => handleMrQueryChange(e.target.value)}
              placeholder={mrType === "mod" ? t.modrinthSearchPlaceholder : t.modrinthRpSearchPlaceholder}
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
                <CloseIcon size={13} />
              </button>
            )}
          </div>
          {mrType === "resourcepack" && (
            <label className="toggle-pill">
              <input
                type="checkbox"
                checked={mrOnly1194}
                onChange={(e) => {
                  setMrOnly1194(e.target.checked);
                  clearMrResults();
                  abortAndClearMrFormVersions(true);
                }}
              />
              <span>{mrOnly1194 ? t.only1194Toggle : t.allVersionsToggle}</span>
            </label>
          )}
          <button type="submit" className="btn btn-primary btn-nowrap" disabled={mrLoading || isOffline}>
            <SearchIcon size={14} />
            <span>{mrLoading ? "..." : t.searchBtn}</span>
          </button>
        </form>

        {mrError && (
          <div className="alert alert-danger" role="alert">
            {mrError}
          </div>
        )}

        {mrHits.length > 0 ? (
          <div className="mr-results">
            {mrHits.map((h) => {
              const effectiveSide = mrSideMap[h.projectId] || detectModrinthSide(h);
              const effectiveOpt =
                mrOptMap[h.projectId] !== undefined
                  ? mrOptMap[h.projectId]
                  : effectiveSide === "client";
              const dupLabel = findDuplicateMatch(pack, queue, lang, h.title, h.pageUrl, h.projectId);
              return (
                <div key={h.projectId} className="mr-hit mr-hit-admin">
                  <input
                    type="checkbox"
                    checked={Boolean(mrSelected[h.projectId])}
                    onChange={(e) => setMrSelected((prev) => ({ ...prev, [h.projectId]: e.target.checked }))}
                    aria-label={h.title}
                  />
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
                      <a href={h.pageUrl} target="_blank" rel="noreferrer" className="text-link">
                        <strong>{h.title}</strong>
                      </a>
                      {h.latestVersionNumber && <span className="version-tag">{h.latestVersionNumber}</span>}
                      {dupLabel && (
                        <span className="badge badge-warn-subtle" title={dupLabel}>
                          {lang === "zh" ? "重複項目" : "Duplicate"}
                        </span>
                      )}
                      {h.projectType === "mod" && detectModrinthSide(h) === "client" && (
                        <span className="badge badge-client">{t.sideClient}</span>
                      )}
                      {h.projectType === "mod" && detectModrinthSide(h) === "server" && (
                        <span className="badge badge-server">{t.sideServerShort}</span>
                      )}
                      {h.mtr4Risk && (
                        <span className="badge badge-danger" title={h.mtr4WarningReason}>
                          <AlertIcon size={12} />
                          <span>{t.mtr4RiskBadge}</span>
                        </span>
                      )}
                    </div>
                    <p className="muted-sm line-clamp-2">{h.description}</p>
                    {dupLabel && <p className="muted-xs" style={{ color: "#92400e", margin: "0.15rem 0 0" }}>{dupLabel}</p>}
                    {h.mtr4WarningReason && <p className="danger-note">{h.mtr4WarningReason}</p>}
                  </div>

                  <div className="mr-hit-controls">
                    {h.projectType === "mod" ? (
                      <>
                        <select
                          className="input input-xs"
                          aria-label={lang === "zh" ? "安裝環境" : "Environment"}
                          value={effectiveSide}
                          onChange={(e) => {
                            const nextSide = e.target.value as ModSide;
                            setMrSideMap((prev) => ({ ...prev, [h.projectId]: nextSide }));
                            setMrOptMap((prev) => ({ ...prev, [h.projectId]: nextSide === "client" }));
                          }}
                        >
                          <option value="both">{t.sideBoth}</option>
                          <option value="client">{t.sideClient}</option>
                          <option value="server">{t.sideServer}</option>
                        </select>
                        {effectiveSide !== "server" && (
                          <label
                            className="toggle-pill toggle-pill-xs"
                            title={effectiveSide === "both" ? bothOptionalWarning(lang) : undefined}
                          >
                            <input
                              type="checkbox"
                              checked={effectiveOpt}
                              onChange={(e) =>
                                setMrOptMap((prev) => ({ ...prev, [h.projectId]: e.target.checked }))
                              }
                            />
                            <span>{t.optionalModBadge}</span>
                          </label>
                        )}
                        {effectiveSide === "server" && (
                          <span className="muted-xs">{serverOnlyInstallNote(lang)}</span>
                        )}
                      </>
                    ) : (
                      <select
                        className="input input-xs"
                        aria-label={lang === "zh" ? "資源包模式" : "Resource pack mode"}
                        value={mrRpModeMap[h.projectId] || "auto"}
                        onChange={(e) =>
                          setMrRpModeMap((prev) => ({
                            ...prev,
                            [h.projectId]: e.target.value as RpMode
                          }))
                        }
                      >
                        <option value="auto">{t.rpAuto}</option>
                        <option value="optional">{t.rpOptional}</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary btn-nowrap"
                      onClick={() => void selectMrHitForForm(h)}
                    >
                      {t.selectFromSearch}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      onClick={() => {
                        const op = buildMrOp(h);
                        if (op) pushQueue([op]);
                      }}
                    >
                      + {t.addToQueue}
                    </button>
                  </div>
                </div>
              );
            })}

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
        ) : mrSearched && !mrLoading && !mrError ? (
          <p className="muted-sm">{t.noSearchResults}</p>
        ) : null}
      </section>

      {/* Standalone Modrinth Add Form with Target Version Field */}
      <section className="card stack-sm">
        <div className="section-toolbar">
          <h2 className="section-title">
            {mrType === "mod"
              ? lang === "zh"
                ? "加入 Modrinth 模組（指定版本與安裝設定）"
                : "Add Modrinth Mod (Target Version & Settings)"
              : lang === "zh"
                ? "加入 Modrinth 資源包（指定版本與模式）"
                : "Add Modrinth Resource Pack (Target Version & Mode)"}
          </h2>
          {(mrFormName || mrFormUrl || mrFormHasProject) && (
            <button
              type="button"
              className="btn btn-xs btn-ghost btn-nowrap"
              onClick={resetMrAddForm}
            >
              {lang === "zh" ? "清空表單" : "Clear Form"}
            </button>
          )}
        </div>

        {(() => {
          const mrFormDup = findDuplicateMatch(pack, queue, lang, mrFormName, mrFormUrl);
          return mrFormDup ? (
            <div className="alert alert-warn alert-inline" role="status">
              <AlertIcon size={14} />
              <span>{mrFormDup}</span>
            </div>
          ) : null;
        })()}

        <form className="stack-sm" onSubmit={handleQueueMrForm}>
          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="admin-mr-name">{t.targetNameLabel}</label>
              <input
                id="admin-mr-name"
                type="text"
                className="input"
                value={mrFormName}
                onChange={(e) => {
                  setMrFormName(e.target.value);
                  if (mrFormHasProject || mrFormVersions.length > 0) {
                    abortAndClearMrFormVersions(true);
                  }
                }}
                placeholder={lang === "zh" ? "從上方搜尋結果按「套用」或手動填寫" : "Pick from search above or enter manually"}
                maxLength={140}
              />
            </div>

            {/* Standalone Target Version Field */}
            <TargetVersionField
              id="admin-mr-target-version"
              lang={lang}
              hasSelection={mrFormHasProject}
              loading={mrFormVerLoading}
              error={mrFormVerError}
              versions={mrFormVersions}
              selectedVersionId={mrFormVersionId}
              onSelectVersion={(v) => {
                setMrFormVersionId(v.id);
                setMrFormUrl(v.url || v.pageUrl);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="admin-mr-url">{t.targetUrlLabel}</label>
            <input
              id="admin-mr-url"
              type="url"
              className="input"
              value={mrFormUrl}
              onChange={(e) => {
                setMrFormUrl(e.target.value);
                if (mrFormHasProject || mrFormVersions.length > 0) {
                  abortAndClearMrFormVersions(true);
                }
              }}
              placeholder="https://modrinth.com/..."
              required
            />
          </div>

          {mrType === "mod" ? (
            <>
              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="admin-mr-side">{lang === "zh" ? "模組安裝環境" : "Mod Environment"}</label>
                  <select
                    id="admin-mr-side"
                    className="input"
                    value={mrFormSide}
                    onChange={(e) => {
                      const nextSide = e.target.value as ModSide;
                      setMrFormSide(nextSide);
                      setMrFormOptional(nextSide === "client");
                    }}
                  >
                    <option value="both">{t.sideBoth}</option>
                    <option value="client">{t.sideClient}</option>
                    <option value="server">{t.sideServer}</option>
                  </select>
                </div>

                {mrFormSide === "server" ? (
                  <div className="field">
                    <span className="muted-sm">{serverOnlyInstallNote(lang)}</span>
                  </div>
                ) : (
                  <div className="field">
                    <label htmlFor="admin-mr-install-mode">{t.installModeLabel}</label>
                    <select
                      id="admin-mr-install-mode"
                      className="input"
                      value={mrFormOptional ? "optional" : "required"}
                      onChange={(e) => setMrFormOptional(e.target.value === "optional")}
                    >
                      <option value="optional">{t.installModeOptional}</option>
                      <option value="required">{t.installModeRequired}</option>
                    </select>
                  </div>
                )}
              </div>

              {mrFormSide !== "server" && mrFormOptional && (
                <div className="optional-box stack-sm">
                  {mrFormSide === "both" && <p className="muted-sm">{bothOptionalWarning(lang)}</p>}
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={mrFormOptDefault}
                      onChange={(e) => setMrFormOptDefault(e.target.checked)}
                    />
                    <span>{t.optionalDefaultLabel}</span>
                  </label>
                  <input
                    type="text"
                    className="input input-sm"
                    value={mrFormOptDesc}
                    onChange={(e) => setMrFormOptDesc(e.target.value)}
                    placeholder={t.optionalDescLabel}
                    maxLength={200}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="admin-mr-rp-mode">
                    {lang === "zh" ? "資源包套用模式" : "Resource Pack Mode"}
                  </label>
                  <select
                    id="admin-mr-rp-mode"
                    className="input"
                    value={mrFormRpMode}
                    onChange={(e) => setMrFormRpMode(e.target.value as RpMode)}
                  >
                    <option value="auto">{t.rpAuto}</option>
                    <option value="optional">{t.rpOptional}</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="admin-mr-rp-opt">
                    {lang === "zh" ? "同步狀態（必定 / 可選）" : "Sync State (Required / Optional)"}
                  </label>
                  <select
                    id="admin-mr-rp-opt"
                    className="input"
                    value={mrFormRpOptional ? "optional" : "required"}
                    onChange={(e) => setMrFormRpOptional(e.target.value === "optional")}
                  >
                    <option value="required">{t.installModeRequired}</option>
                    <option value="optional">{t.installModeOptional}</option>
                  </select>
                </div>
              </div>

              {mrFormRpOptional && (
                <div className="optional-box stack-sm">
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={mrFormOptDefault}
                      onChange={(e) => setMrFormOptDefault(e.target.checked)}
                    />
                    <span>{t.optionalDefaultLabel}</span>
                  </label>
                  <input
                    type="text"
                    className="input input-sm"
                    value={mrFormOptDesc}
                    onChange={(e) => setMrFormOptDesc(e.target.value)}
                    placeholder={t.optionalDescLabel}
                    maxLength={200}
                  />
                </div>
              )}
            </>
          )}

          {isOwner && (
            <label className="check-inline">
              <input
                type="checkbox"
                checked={mrFormDraftOwnerOnly}
                onChange={(e) => setMrFormDraftOwnerOnly(e.target.checked)}
              />
              <span className="muted-sm">
                {lang === "zh"
                  ? "暫存草稿時設為「僅 Owner 可見」"
                  : "Mark as Owner-only when saving as draft"}
              </span>
            </label>
          )}

          <div className="row-gap wrap-row">
            <button type="submit" className="btn btn-primary btn-nowrap" disabled={!mrFormUrl.trim()}>
              + {t.addToQueue}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-nowrap"
              disabled={savingDraft || isOffline || (!mrFormName.trim() && !mrFormUrl.trim())}
              onClick={() => void handleSaveMrAsDraft()}
            >
              <PackageIcon size={14} />
              <span>
                {savingDraft
                  ? lang === "zh"
                    ? "暫存中..."
                    : "Saving..."
                  : lang === "zh"
                    ? "暫存為未決定草稿"
                    : "Save as Undecided Draft"}
              </span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
