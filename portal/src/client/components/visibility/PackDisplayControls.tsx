import React from "react";
import type {
  HighlightTone,
  Lang,
  PackCategory,
  PackSortMode,
  PinnedNoticeBanner
} from "../../../shared/types";
import { ChevronDownIcon, RefreshIcon, TrashIcon } from "../Icons";

export interface PackDisplayControlsProps {
  lang: Lang;
  writeDisabled: boolean;
  sortMode: PackSortMode;
  setSortMode: React.Dispatch<React.SetStateAction<PackSortMode>>;
  mergeAdjacentLocked: boolean;
  setMergeAdjacentLocked: React.Dispatch<React.SetStateAction<boolean>>;
  mergedTemplateZh: string;
  setMergedTemplateZh: React.Dispatch<React.SetStateAction<string>>;
  mergedTemplateEn: string;
  setMergedTemplateEn: React.Dispatch<React.SetStateAction<string>>;
  pinnedNoticeMods: PinnedNoticeBanner;
  setPinnedNoticeMods: React.Dispatch<React.SetStateAction<PinnedNoticeBanner>>;
  pinnedNoticeRps: PinnedNoticeBanner;
  setPinnedNoticeRps: React.Dispatch<React.SetStateAction<PinnedNoticeBanner>>;
  syncingSummaryTarget: "mods" | "rps" | null;
  handleSyncLatestSummary: (target: "mods" | "rps") => Promise<void>;
  categories: PackCategory[];
  newCatZh: string;
  setNewCatZh: React.Dispatch<React.SetStateAction<string>>;
  newCatEn: string;
  setNewCatEn: React.Dispatch<React.SetStateAction<string>>;
  addCategory: () => void;
  renameCategory: (id: string, field: "nameZh" | "nameEn", value: string) => void;
  moveCategoryOrder: (id: string, dir: -1 | 1) => void;
  removeCategory: (id: string) => void;
}

export function PackDisplayControls({
  lang,
  writeDisabled,
  sortMode,
  setSortMode,
  mergeAdjacentLocked,
  setMergeAdjacentLocked,
  mergedTemplateZh,
  setMergedTemplateZh,
  mergedTemplateEn,
  setMergedTemplateEn,
  pinnedNoticeMods,
  setPinnedNoticeMods,
  pinnedNoticeRps,
  setPinnedNoticeRps,
  syncingSummaryTarget,
  handleSyncLatestSummary,
  categories,
  newCatZh,
  setNewCatZh,
  newCatEn,
  setNewCatEn,
  addCategory,
  renameCategory,
  moveCategoryOrder,
  removeCategory
}: PackDisplayControlsProps) {
  return (
    <fieldset className="vis-fieldset" disabled={writeDisabled}>
      <div className="field-grid-2">
        <div className="field">
          <label htmlFor="pack-sort-mode">{lang === "zh" ? "前台清單排列模式" : "Public List Sort Mode"}</label>
          <select
            id="pack-sort-mode"
            className="input input-sm"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as PackSortMode)}
          >
            <option value="default">
              {lang === "zh" ? "預設（必裝 → 可選 → 伺服器端 → 鎖定）" : "Default (Required → Optional → Server → Locked)"}
            </option>
            <option value="category">
              {lang === "zh" ? "按類別分組排列（未分類歸尾）" : "Group by Category (Uncategorized last)"}
            </option>
            <option value="name_asc">{lang === "zh" ? "名稱 A–Z（鎖定置尾防洩漏）" : "Name A–Z (Locked at end)"}</option>
            <option value="custom">
              {lang === "zh" ? "自訂排序（拖曳 ≡／上移／下移／置頂）" : "Custom Order (Drag ≡ / Up / Down / Top)"}
            </option>
          </select>
        </div>

        <div className="field" style={{ justifyContent: "flex-end" }}>
          <label className="vis-switch-label" style={{ width: "fit-content" }}>
            <span className="muted-sm">
              {lang === "zh" ? "合併相鄰鎖定項目" : "Merge Adjacent Locked Cards"}
            </span>
            <input
              type="checkbox"
              className="switch-input"
              checked={mergeAdjacentLocked}
              onChange={(e) => setMergeAdjacentLocked(e.target.checked)}
              {...({ switch: "" } as Record<string, string>)}
            />
          </label>
        </div>
      </div>

      {mergeAdjacentLocked && (
        <div className="optional-box stack-sm">
          <div className="vis-override-head">
            <span className="muted-xs">
              {lang === "zh"
                ? "合併鎖定卡自訂雙語模板（含 {count} 時自動代入數量；不含則純顯示自訂文字）"
                : "Custom bilingual label for merged locked cards ({count} inserts the count; omit it for plain text)"}
            </span>
            <button
              type="button"
              className="btn btn-xs btn-ghost btn-nowrap"
              onClick={() => {
                setMergedTemplateZh("{count} 個籌備中項目");
                setMergedTemplateEn("{count} items in preparation");
              }}
            >
              <RefreshIcon size={12} />
              <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
            </button>
          </div>
          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="merged-tpl-zh" className="muted-xs">
                {lang === "zh" ? "中文模板" : "Chinese Template"}
              </label>
              <div className="tpl-input-row">
                <input
                  id="merged-tpl-zh"
                  type="text"
                  className="input input-sm"
                  maxLength={120}
                  value={mergedTemplateZh}
                  onChange={(e) => setMergedTemplateZh(e.target.value)}
                  placeholder={lang === "zh" ? "{count} 個籌備中項目" : "Chinese template"}
                />
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  onClick={() =>
                    setMergedTemplateZh((prev) => (prev.includes("{count}") ? prev : `${prev}{count}`))
                  }
                >
                  + {lang === "zh" ? "插入數量" : "Insert Count"}
                </button>
              </div>
              <p className="tpl-preview-line">
                {lang === "zh" ? "預覽：" : "Preview: "}
                {(mergedTemplateZh.trim() || "{count} 個籌備中項目").replaceAll("{count}", "3")}
              </p>
            </div>
            <div className="field">
              <label htmlFor="merged-tpl-en" className="muted-xs">
                {lang === "zh" ? "英文模板" : "English Template"}
              </label>
              <div className="tpl-input-row">
                <input
                  id="merged-tpl-en"
                  type="text"
                  className="input input-sm"
                  maxLength={120}
                  value={mergedTemplateEn}
                  onChange={(e) => setMergedTemplateEn(e.target.value)}
                  placeholder="{count} items in preparation"
                />
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  onClick={() =>
                    setMergedTemplateEn((prev) => (prev.includes("{count}") ? prev : `${prev}{count}`))
                  }
                >
                  + {lang === "zh" ? "插入數量" : "Insert Count"}
                </button>
              </div>
              <p className="tpl-preview-line">
                Preview: {(mergedTemplateEn.trim() || "{count} items in preparation").replaceAll("{count}", "3")}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* v1.6.3: Pinned Notice Banners for Mods & Resource Packs */}
      <details className="vis-sub-accordion vis-pinned-notices-card">
        <summary className="vis-sub-summary">
          <ChevronDownIcon size={14} className="vis-accordion-chevron" />
          <span>
            {lang === "zh"
              ? "清單頂部置頂公告提示條（模組／資源包獨立設定）"
              : "Pinned Top Notice Banners (Independent for Mods & Packs)"}
          </span>
        </summary>
        <div className="vis-sub-body stack-md">
          {(["mods", "rps"] as const).map((target) => {
            const banner = target === "mods" ? pinnedNoticeMods : pinnedNoticeRps;
            const setBanner = target === "mods" ? setPinnedNoticeMods : setPinnedNoticeRps;
            const titleZh = target === "mods" ? "模組清單置頂公告條" : "資源包清單置頂公告條";
            const titleEn = target === "mods" ? "Mods List Pinned Notice" : "Resource Packs Pinned Notice";
            return (
              <div key={target} className="optional-box stack-sm">
                <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={banner.enabled}
                      onChange={(e) => setBanner((prev) => ({ ...prev, enabled: e.target.checked }))}
                    />
                    <strong>{lang === "zh" ? titleZh : titleEn}</strong>
                  </label>
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary btn-nowrap"
                    disabled={syncingSummaryTarget === target || writeDisabled}
                    onClick={() => void handleSyncLatestSummary(target)}
                  >
                    <RefreshIcon size={12} />
                    <span>
                      {syncingSummaryTarget === target
                        ? lang === "zh"
                          ? "讀取中..."
                          : "Loading..."
                        : lang === "zh"
                          ? "同步最新發佈摘要"
                          : "Sync Latest Release Summary"}
                    </span>
                  </button>
                </div>
                <div className="field">
                  <label htmlFor={`pin-tone-${target}`} className="muted-xs">
                    {lang === "zh" ? "樣式色系" : "Style Tone"}
                  </label>
                  <select
                    id={`pin-tone-${target}`}
                    className="input input-sm"
                    style={{ maxWidth: 240 }}
                    value={banner.tone}
                    onChange={(e) =>
                      setBanner((prev) => ({ ...prev, tone: e.target.value as HighlightTone }))
                    }
                  >
                    <option value="info">{lang === "zh" ? "資訊藍 (info)" : "Info Blue"}</option>
                    <option value="warning">{lang === "zh" ? "注意黃 (warning)" : "Warning Amber"}</option>
                    <option value="danger">{lang === "zh" ? "重點紅 (danger)" : "Danger Red"}</option>
                    <option value="featured">{lang === "zh" ? "新品紫金 (featured)" : "Featured Gold"}</option>
                  </select>
                </div>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor={`pin-zh-${target}`} className="muted-xs">
                      {lang === "zh" ? "中文公告文字" : "Chinese Message"}
                    </label>
                    <input
                      id={`pin-zh-${target}`}
                      type="text"
                      className="input input-sm"
                      maxLength={240}
                      value={banner.messageZh}
                      onChange={(e) => setBanner((prev) => ({ ...prev, messageZh: e.target.value }))}
                      placeholder={lang === "zh" ? "例如：已更新 MTR 擴展，重開遊戲即自動同步" : "Chinese notice"}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`pin-en-${target}`} className="muted-xs">
                      {lang === "zh" ? "英文公告文字" : "English Message"}
                    </label>
                    <input
                      id={`pin-en-${target}`}
                      type="text"
                      className="input input-sm"
                      maxLength={240}
                      value={banner.messageEn}
                      onChange={(e) => setBanner((prev) => ({ ...prev, messageEn: e.target.value }))}
                      placeholder="e.g. Updated addons — restart game to auto-sync."
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {/* v1.6.0: Manage Custom Categories (Add / Rename / Delete / Reorder) */}
      <details className="vis-sub-accordion cat-manager-accordion">
        <summary className="vis-sub-summary">
          <ChevronDownIcon size={14} className="vis-accordion-chevron" />
          <span>
            {lang === "zh"
              ? `管理類別（${categories.length} 個 · 改動後請按右上「儲存排序、類別與合併設定」）`
              : `Manage Categories (${categories.length} · click Save Display Settings to persist)`}
          </span>
        </summary>
        <div className="vis-sub-body stack-sm">
          <div className="cat-manager-list">
            {categories.map((cat, cIdx) => (
              <div key={cat.id} className="cat-manager-row">
                <input
                  type="text"
                  className="input input-sm"
                  value={cat.nameZh}
                  maxLength={40}
                  aria-label={lang === "zh" ? `類別中文名稱：${cat.nameZh}` : `Category Chinese name: ${cat.id}`}
                  onChange={(e) => renameCategory(cat.id, "nameZh", e.target.value)}
                  placeholder={lang === "zh" ? "中文名稱" : "Chinese name"}
                />
                <input
                  type="text"
                  className="input input-sm"
                  value={cat.nameEn}
                  maxLength={40}
                  aria-label={lang === "zh" ? `類別英文名稱：${cat.nameEn}` : `Category English name: ${cat.id}`}
                  onChange={(e) => renameCategory(cat.id, "nameEn", e.target.value)}
                  placeholder={lang === "zh" ? "英文名稱" : "English name"}
                />
                <div className="row-gap wrap-row">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-nowrap"
                    disabled={cIdx === 0 || writeDisabled}
                    onClick={() => moveCategoryOrder(cat.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-nowrap"
                    disabled={cIdx === categories.length - 1 || writeDisabled}
                    onClick={() => moveCategoryOrder(cat.id, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-danger btn-nowrap"
                    disabled={writeDisabled}
                    onClick={() => removeCategory(cat.id)}
                  >
                    <TrashIcon size={12} />
                    <span>{lang === "zh" ? "刪除" : "Delete"}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="cat-manager-add">
            <input
              type="text"
              className="input input-sm"
              value={newCatZh}
              maxLength={40}
              placeholder={lang === "zh" ? "新類別中文名…" : "New category (ZH)…"}
              onChange={(e) => setNewCatZh(e.target.value)}
            />
            <input
              type="text"
              className="input input-sm"
              value={newCatEn}
              maxLength={40}
              placeholder={lang === "zh" ? "新類別英文名…" : "New category (EN)…"}
              onChange={(e) => setNewCatEn(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-nowrap"
              disabled={writeDisabled || (!newCatZh.trim() && !newCatEn.trim())}
              onClick={addCategory}
            >
              {lang === "zh" ? "+ 新增類別" : "+ Add Category"}
            </button>
          </div>
        </div>
      </details>
    </fieldset>
  );
}
