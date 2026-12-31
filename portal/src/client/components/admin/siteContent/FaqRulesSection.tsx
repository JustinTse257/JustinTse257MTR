import React from "react";
import type { Lang, SiteFaqContext, SiteFaqItem, SiteRuleItem } from "../../../../shared/types";
import { SITE_FAQ_CONTEXT_GROUPS } from "../../../../shared/visibilityDefaults";
import { RefreshIcon, TrashIcon } from "../../Icons";
import { AiTranslateButton } from "./AiTranslateButton";

export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,，、\n]/)) {
    const clean = part.trim().slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

interface FaqEditorSectionProps {
  lang: Lang;
  writeLocked: boolean;
  faqEnabled: boolean;
  faqItems: SiteFaqItem[];
  translatingKey: string | null;
  onToggleEnabled: (enabled: boolean) => void;
  onLoadPresets: () => void;
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<SiteFaqItem>) => void;
  onMove: (idx: number, dir: -1 | 1) => void;
  onRemove: (idx: number) => void;
  onTranslate: (idx: number, direction: "zh_to_en" | "en_to_zh") => void;
}

export function FaqEditorSection({
  lang,
  writeLocked,
  faqEnabled,
  faqItems,
  translatingKey,
  onToggleEnabled,
  onLoadPresets,
  onAdd,
  onUpdate,
  onMove,
  onRemove,
  onTranslate
}: FaqEditorSectionProps) {
  return (
    <div className="site-content-block stack-sm">
      <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={faqEnabled}
            disabled={writeLocked}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          <strong>
            {lang === "zh"
              ? `啟用常見問題 FAQ（目前 ${faqItems.length} 則 · 顯示於頂欄 ? 幫助中心）`
              : `Enable FAQ (${faqItems.length} · shown in topbar ? Help Center)`}
          </strong>
        </label>
        <div className="row-gap wrap-row">
          <button
            type="button"
            className="btn btn-xs btn-ghost btn-nowrap"
            disabled={writeLocked}
            onClick={onLoadPresets}
          >
            <RefreshIcon size={12} />
            <span>{lang === "zh" ? "載入預設 FAQ（5 條）" : "Load Preset FAQs (5)"}</span>
          </button>
          <button
            type="button"
            className="btn btn-xs btn-secondary btn-nowrap"
            disabled={writeLocked}
            onClick={onAdd}
          >
            <span aria-hidden="true">+</span>
            <span>{lang === "zh" ? "新增常見問題" : "Add FAQ"}</span>
          </button>
        </div>
      </div>

      {faqItems.length === 0 ? (
        <p className="muted-xs" style={{ margin: 0 }}>
          {lang === "zh"
            ? "尚未新增任何常見問題。可按「載入預設 FAQ（5 條）」一鍵填入實用範本。"
            : "No FAQs yet. Click Load Preset FAQs (5) to populate helpful starter items."}
        </p>
      ) : (
        <div className="stack-sm">
          {faqItems.map((item, idx) => {
            const tKey = `faq:${item.id}`;
            const hasZh = Boolean((item.questionZh || "").trim() || (item.answerZh || "").trim());
            const hasEn = Boolean((item.questionEn || "").trim() || (item.answerEn || "").trim());
            return (
              <div key={item.id} className="site-content-row">
                <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                  <div className="row-gap wrap-row">
                    <span className="muted-xs">
                      FAQ #{idx + 1}
                      {item.builtin ? (lang === "zh" ? "（內建資源包說明）" : " (Built-in Pack Guide)") : ""}
                    </span>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={writeLocked || idx === 0}
                      onClick={() => onMove(idx, -1)}
                      aria-label={lang === "zh" ? `上移 FAQ #${idx + 1}` : `Move FAQ #${idx + 1} up`}
                      title={lang === "zh" ? "上移" : "Move up"}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={writeLocked || idx === faqItems.length - 1}
                      onClick={() => onMove(idx, 1)}
                      aria-label={lang === "zh" ? `下移 FAQ #${idx + 1}` : `Move FAQ #${idx + 1} down`}
                      title={lang === "zh" ? "下移" : "Move down"}
                    >
                      ↓
                    </button>
                  </div>
                  <div className="row-gap wrap-row">
                    <AiTranslateButton
                      lang={lang}
                      hasZh={hasZh}
                      hasEn={hasEn}
                      disabled={writeLocked || (translatingKey !== null && translatingKey !== tKey)}
                      loading={translatingKey === tKey}
                      onTranslate={(dir) => onTranslate(idx, dir)}
                    />
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-danger-text"
                      disabled={writeLocked}
                      onClick={() => onRemove(idx)}
                    >
                      <TrashIcon size={12} />
                      <span>{lang === "zh" ? "移除" : "Remove"}</span>
                    </button>
                  </div>
                </div>

                <div className="field-grid-2">
                  <label className="field site-content-meta-field">
                    <span className="muted-xs">{lang === "zh" ? "關聯位置（開啟 ? 時自動置頂）" : "Context (auto-pin when ? opens)"}</span>
                    <select
                      className="input input-sm"
                      value={item.context || "general"}
                      disabled={writeLocked}
                      onChange={(e) => onUpdate(idx, { context: e.target.value as SiteFaqContext })}
                      aria-label={lang === "zh" ? `FAQ #${idx + 1} 關聯位置` : `FAQ #${idx + 1} context`}
                    >
                      {SITE_FAQ_CONTEXT_GROUPS.map((group) => (
                        <optgroup key={group.groupEn} label={lang === "zh" ? group.groupZh : group.groupEn}>
                          {group.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {lang === "zh" ? opt.labelZh : opt.labelEn}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>

                  <label className="field site-content-meta-field">
                    <span className="muted-xs">{lang === "zh" ? "標籤（以逗號分隔，自動彙總熱門捷徑）" : "Tags (comma-separated, feeds quick chips)"}</span>
                    <input
                      type="text"
                      className="input input-sm"
                      disabled={writeLocked}
                      value={(item.tags || []).join(", ")}
                      onChange={(e) => onUpdate(idx, { tags: parseTagsInput(e.target.value) })}
                      placeholder={lang === "zh" ? "例如：安裝, 資源包, 效能" : "e.g. Install, Packs, RAM"}
                    />
                  </label>
                </div>

                <div className="field-grid-2">
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    maxLength={200}
                    value={item.questionZh}
                    onChange={(e) => onUpdate(idx, { questionZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文問題標題" : "Traditional Chinese question"}
                  />
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    maxLength={200}
                    value={item.questionEn}
                    onChange={(e) => onUpdate(idx, { questionEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 問題標題" : "English question"}
                  />
                </div>
                <div className="field-grid-2">
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    maxLength={2000}
                    value={item.answerZh}
                    onChange={(e) => onUpdate(idx, { answerZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文解答（支援換行分段）" : "Traditional Chinese answer"}
                  />
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    maxLength={2000}
                    value={item.answerEn}
                    onChange={(e) => onUpdate(idx, { answerEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 解答（支援換行分段）" : "English answer"}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface RulesEditorSectionProps {
  lang: Lang;
  writeLocked: boolean;
  rulesEnabled: boolean;
  ruleItems: SiteRuleItem[];
  translatingKey: string | null;
  onToggleEnabled: (enabled: boolean) => void;
  onAdd: () => void;
  onUpdate: (idx: number, patch: Partial<SiteRuleItem>) => void;
  onMove: (idx: number, dir: -1 | 1) => void;
  onRemove: (idx: number) => void;
  onTranslate: (idx: number, direction: "zh_to_en" | "en_to_zh") => void;
}

export function RulesEditorSection({
  lang,
  writeLocked,
  rulesEnabled,
  ruleItems,
  translatingKey,
  onToggleEnabled,
  onAdd,
  onUpdate,
  onMove,
  onRemove,
  onTranslate
}: RulesEditorSectionProps) {
  return (
    <div className="site-content-block stack-sm">
      <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={rulesEnabled}
            disabled={writeLocked}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          <strong>
            {lang === "zh"
              ? `啟用伺服器規則（目前 ${ruleItems.length} 條 · 關閉或留空時隱藏規則頁籤）`
              : `Enable Server Rules (${ruleItems.length} · hides Rules tab when off or empty)`}
          </strong>
        </label>
        <button
          type="button"
          className="btn btn-xs btn-secondary btn-nowrap"
          disabled={writeLocked}
          onClick={onAdd}
        >
          <span aria-hidden="true">+</span>
          <span>{lang === "zh" ? "新增規則" : "Add Rule"}</span>
        </button>
      </div>

      {ruleItems.length === 0 ? (
        <p className="muted-xs" style={{ margin: 0 }}>
          {lang === "zh"
            ? "尚未新增伺服器規則（留空時幫助中心自動隱藏規則頁籤）。"
            : "No server rules yet (the Rules tab is hidden automatically when empty)."}
        </p>
      ) : (
        <div className="stack-sm">
          {ruleItems.map((rule, idx) => {
            const tKey = `rule:${rule.id}`;
            const hasZh = Boolean((rule.titleZh || "").trim() || (rule.bodyZh || "").trim());
            const hasEn = Boolean((rule.titleEn || "").trim() || (rule.bodyEn || "").trim());
            return (
              <div key={rule.id} className="site-content-row">
                <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                  <div className="row-gap wrap-row">
                    <span className="muted-xs">{lang === "zh" ? `規則 #${idx + 1}` : `Rule #${idx + 1}`}</span>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={writeLocked || idx === 0}
                      onClick={() => onMove(idx, -1)}
                      aria-label={lang === "zh" ? `上移規則 #${idx + 1}` : `Move Rule #${idx + 1} up`}
                      title={lang === "zh" ? "上移" : "Move up"}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={writeLocked || idx === ruleItems.length - 1}
                      onClick={() => onMove(idx, 1)}
                      aria-label={lang === "zh" ? `下移規則 #${idx + 1}` : `Move Rule #${idx + 1} down`}
                      title={lang === "zh" ? "下移" : "Move down"}
                    >
                      ↓
                    </button>
                  </div>
                  <div className="row-gap wrap-row">
                    <AiTranslateButton
                      lang={lang}
                      hasZh={hasZh}
                      hasEn={hasEn}
                      disabled={writeLocked || (translatingKey !== null && translatingKey !== tKey)}
                      loading={translatingKey === tKey}
                      onTranslate={(dir) => onTranslate(idx, dir)}
                    />
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-danger-text"
                      disabled={writeLocked}
                      onClick={() => onRemove(idx)}
                    >
                      <TrashIcon size={12} />
                      <span>{lang === "zh" ? "移除" : "Remove"}</span>
                    </button>
                  </div>
                </div>

                <label className="field site-content-meta-field">
                  <span className="muted-xs">{lang === "zh" ? "標籤（選填，以逗號分隔）" : "Tags (optional, comma-separated)"}</span>
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    value={(rule.tags || []).join(", ")}
                    onChange={(e) => onUpdate(idx, { tags: parseTagsInput(e.target.value) })}
                    placeholder={lang === "zh" ? "例如：建築, 禮儀, 紅石" : "e.g. Building, Etiquette, Redstone"}
                  />
                </label>

                <div className="field-grid-2">
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    maxLength={200}
                    value={rule.titleZh}
                    onChange={(e) => onUpdate(idx, { titleZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文規則標題" : "Traditional Chinese rule title"}
                  />
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    maxLength={200}
                    value={rule.titleEn}
                    onChange={(e) => onUpdate(idx, { titleEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 規則標題" : "English rule title"}
                  />
                </div>
                <div className="field-grid-2">
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    maxLength={2000}
                    value={rule.bodyZh}
                    onChange={(e) => onUpdate(idx, { bodyZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文規則詳情（支援換行分段）" : "Traditional Chinese rule details"}
                  />
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    maxLength={2000}
                    value={rule.bodyEn}
                    onChange={(e) => onUpdate(idx, { bodyEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 規則詳情（支援換行分段）" : "English rule details"}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
