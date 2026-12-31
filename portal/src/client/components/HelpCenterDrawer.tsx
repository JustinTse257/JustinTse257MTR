import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Lang, SiteFaqContext, SiteFaqItem, SiteRuleItem } from "../../shared/types";
import { SITE_FAQ_CONTEXT_GROUPS } from "../../shared/visibilityDefaults";
import { ChevronDownIcon, CloseIcon, HelpCircleIcon } from "./Icons";

export const DEFAULT_VISIBLE_CHIP_LIMIT = 6;

export interface TagChipCount {
  tag: string;
  count: number;
}

/**
 * Aggregates tags across enabled items by descending frequency (tie-break by first seen).
 */
export function aggregatePopularTags(
  items: ReadonlyArray<{ tags?: string[] }>,
  defaultLimit = DEFAULT_VISIBLE_CHIP_LIMIT
): {
  allTags: TagChipCount[];
  visibleTags: TagChipCount[];
  hiddenCount: number;
} {
  const counts = new Map<string, { tag: string; count: number; order: number }>();
  let order = 0;
  for (const item of items) {
    if (!Array.isArray(item.tags)) continue;
    const seenInItem = new Set<string>();
    for (const raw of item.tags) {
      const clean = String(raw || "").trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenInItem.has(key)) continue;
      seenInItem.add(key);
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { tag: clean, count: 1, order: order++ });
      }
    }
  }
  const allTags = Array.from(counts.values())
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.order - b.order))
    .map(({ tag, count }) => ({ tag, count }));
  const visibleTags = allTags.slice(0, defaultLimit);
  const hiddenCount = Math.max(0, allTags.length - visibleTags.length);
  return { allTags, visibleTags, hiddenCount };
}

export function sortAndFilterFaqs(
  faqs: readonly SiteFaqItem[],
  opts: {
    lang: Lang;
    query: string;
    selectedTag: string | null;
    activeContext: SiteFaqContext;
  }
): { items: SiteFaqItem[]; pinnedIds: Set<string> } {
  const q = opts.query.trim().toLowerCase();
  const tagKey = opts.selectedTag ? opts.selectedTag.toLowerCase() : null;

  const filtered = faqs.filter((item) => {
    if (tagKey) {
      const hasTag = (item.tags || []).some((t) => t.trim().toLowerCase() === tagKey);
      if (!hasTag) return false;
    }
    if (q) {
      const haystack = [
        item.questionZh,
        item.questionEn,
        item.answerZh,
        item.answerEn,
        ...(item.tags || [])
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const pinnedIds = new Set<string>();
  if (opts.activeContext && opts.activeContext !== "general") {
    for (const item of filtered) {
      if (item.context === opts.activeContext) {
        pinnedIds.add(item.id);
      }
    }
  }

  if (pinnedIds.size === 0) {
    return { items: filtered, pinnedIds };
  }

  const pinned = filtered.filter((item) => pinnedIds.has(item.id));
  const rest = filtered.filter((item) => !pinnedIds.has(item.id));
  return { items: [...pinned, ...rest], pinnedIds };
}

export function filterRules(
  rules: readonly SiteRuleItem[],
  opts: { query: string; selectedTag: string | null }
): SiteRuleItem[] {
  const q = opts.query.trim().toLowerCase();
  const tagKey = opts.selectedTag ? opts.selectedTag.toLowerCase() : null;
  return rules.filter((item) => {
    if (tagKey) {
      const hasTag = (item.tags || []).some((t) => t.trim().toLowerCase() === tagKey);
      if (!hasTag) return false;
    }
    if (q) {
      const haystack = [item.titleZh, item.titleEn, item.bodyZh, item.bodyEn, ...(item.tags || [])]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function getContextLabel(context: SiteFaqContext, lang: Lang): string {
  for (const group of SITE_FAQ_CONTEXT_GROUPS) {
    for (const opt of group.options) {
      if (opt.value === context) {
        return lang === "zh" ? opt.labelZh : opt.labelEn;
      }
    }
  }
  return "";
}

export interface HelpCenterDrawerProps {
  open: boolean;
  lang: Lang;
  faqItems: SiteFaqItem[];
  ruleItems: SiteRuleItem[];
  activeContext: SiteFaqContext;
  hideSuggestionsLink?: boolean;
  onClose: () => void;
  onGoFeedback: () => void;
}

export function HelpCenterDrawer({
  open,
  lang,
  faqItems,
  ruleItems,
  activeContext,
  hideSuggestionsLink = false,
  onClose,
  onGoFeedback
}: HelpCenterDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const searchId = useId();

  const hasFaqs = faqItems.length > 0;
  const hasRules = ruleItems.length > 0;
  const showTabs = hasFaqs && hasRules;

  const [activeTab, setActiveTab] = useState<"faq" | "rules">(hasFaqs ? "faq" : "rules");
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [chipsExpanded, setChipsExpanded] = useState(false);

  // Sync active tab when available tabs change or drawer opens
  useEffect(() => {
    if (!hasFaqs && hasRules) {
      setActiveTab("rules");
    } else if (hasFaqs && !hasRules) {
      setActiveTab("faq");
    }
  }, [hasFaqs, hasRules]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedTag(null);
      setChipsExpanded(false);
      if (hasFaqs) setActiveTab("faq");
      else if (hasRules) setActiveTab("rules");
    }
  }, [open, hasFaqs, hasRules]);

  // Native <dialog> modal lifecycle
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Close event + Safari light-dismiss fallback (pointerdown & pointerup outside dialog box)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    if ("closedBy" in HTMLDialogElement.prototype) {
      return () => dialog.removeEventListener("close", handleClose);
    }

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  const effectiveTab: "faq" | "rules" = showTabs ? activeTab : hasFaqs ? "faq" : "rules";

  const tagSummary = useMemo(
    () => aggregatePopularTags(effectiveTab === "faq" ? faqItems : ruleItems, DEFAULT_VISIBLE_CHIP_LIMIT),
    [effectiveTab, faqItems, ruleItems]
  );

  const displayedTags = chipsExpanded ? tagSummary.allTags : tagSummary.visibleTags;

  const faqResult = useMemo(
    () =>
      sortAndFilterFaqs(faqItems, {
        lang,
        query,
        selectedTag,
        activeContext
      }),
    [faqItems, lang, query, selectedTag, activeContext]
  );

  const filteredRules = useMemo(
    () => filterRules(ruleItems, { query, selectedTag }),
    [ruleItems, query, selectedTag]
  );

  const contextLabel = activeContext !== "general" ? getContextLabel(activeContext, lang) : "";

  const drawerHeading =
    effectiveTab === "rules" && !showTabs
      ? lang === "zh"
        ? "伺服器規則"
        : "Server Rules"
      : lang === "zh"
        ? "幫助中心"
        : "Help Center";

  return (
    <dialog
      ref={dialogRef}
      className="help-drawer-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="help-drawer-shell">
        <div className="help-drawer-header">
          <div className="help-drawer-title-row">
            <HelpCircleIcon size={18} className="help-drawer-icon" aria-hidden="true" />
            <h1 id={titleId} className="help-drawer-title">
              {drawerHeading}
            </h1>
          </div>
          <button
            type="button"
            className="btn-icon help-drawer-close"
            onClick={() => dialogRef.current?.close()}
            aria-label={lang === "zh" ? "關閉幫助中心" : "Close Help Center"}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="help-drawer-controls">
          {showTabs && (
            <div className="seg-control help-drawer-tabs" role="tablist" aria-label={drawerHeading}>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "faq"}
                className={`seg-btn ${effectiveTab === "faq" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("faq");
                  setSelectedTag(null);
                  setChipsExpanded(false);
                }}
              >
                <span>{lang === "zh" ? "常見問題" : "FAQ"}</span>
                <span className="help-tab-count">{faqItems.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "rules"}
                className={`seg-btn ${effectiveTab === "rules" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("rules");
                  setSelectedTag(null);
                  setChipsExpanded(false);
                }}
              >
                <span>{lang === "zh" ? "伺服器規則" : "Server Rules"}</span>
                <span className="help-tab-count">{ruleItems.length}</span>
              </button>
            </div>
          )}

          <div className="help-search-wrap">
            <input
              id={searchId}
              type="search"
              className="input input-sm help-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                effectiveTab === "faq"
                  ? lang === "zh"
                    ? "搜尋常見問題、關鍵字或標籤..."
                    : "Search FAQs, keywords, or tags..."
                  : lang === "zh"
                    ? "搜尋伺服器規則..."
                    : "Search server rules..."
              }
              aria-label={lang === "zh" ? "搜尋幫助內容" : "Search help content"}
            />
          </div>

          {tagSummary.allTags.length > 0 && (
            <div
              className="help-chips-row"
              role="group"
              aria-label={lang === "zh" ? "熱門捷徑標籤" : "Popular topic tags"}
            >
              {displayedTags.map(({ tag }) => {
                const isActive = selectedTag?.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`filter-pill help-chip ${isActive ? "active" : ""}`}
                    aria-pressed={isActive}
                    onClick={() => setSelectedTag((prev) => (prev?.toLowerCase() === tag.toLowerCase() ? null : tag))}
                  >
                    #{tag}
                  </button>
                );
              })}
              {tagSummary.hiddenCount > 0 && (
                <button
                  type="button"
                  className="filter-pill help-chip help-chip-more"
                  aria-expanded={chipsExpanded}
                  onClick={() => setChipsExpanded((prev) => !prev)}
                >
                  {chipsExpanded
                    ? lang === "zh"
                      ? "收合"
                      : "Less"
                    : lang === "zh"
                      ? `+${tagSummary.hiddenCount} 更多`
                      : `+${tagSummary.hiddenCount} more`}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="help-drawer-body">
          {effectiveTab === "faq" ? (
            faqResult.items.length === 0 ? (
              <div className="help-empty-state" role="status">
                <p className="muted-sm" style={{ margin: 0 }}>
                  {lang === "zh" ? "搵唔到符合條件的常見問題。" : "No matching FAQs found."}
                </p>
                {(query.trim() || selectedTag) && (
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    onClick={() => {
                      setQuery("");
                      setSelectedTag(null);
                    }}
                  >
                    {lang === "zh" ? "清除篩選" : "Clear Filters"}
                  </button>
                )}
              </div>
            ) : (
              <div className="help-accordion-list">
                {faqResult.items.map((item) => {
                  const isPinned = faqResult.pinnedIds.has(item.id);
                  const qText = lang === "zh" ? item.questionZh || item.questionEn : item.questionEn || item.questionZh;
                  const aText = lang === "zh" ? item.answerZh || item.answerEn : item.answerEn || item.answerZh;
                  return (
                    <details
                      key={item.id}
                      className={`help-accordion-item ${isPinned ? "help-accordion-pinned" : ""}`}
                    >
                      <summary className="help-accordion-summary">
                        <span className="help-accordion-summary-main">
                          {isPinned && (
                            <span className="help-pinned-badge">
                              {lang === "zh" ? "目前頁面相關" : "Relevant here"}
                              {contextLabel ? ` · ${contextLabel}` : ""}
                            </span>
                          )}
                          <span className="help-accordion-question">{qText}</span>
                        </span>
                        <ChevronDownIcon size={15} className="details-chevron" aria-hidden="true" />
                      </summary>
                      <div className="help-accordion-answer">
                        {aText.split("\n").map((line, i) => (
                          <p key={i}>{line}</p>
                        ))}
                        {item.tags && item.tags.length > 0 && (
                          <div className="help-item-tags">
                            {item.tags.map((tag) => (
                              <span key={tag} className="help-item-tag">
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            )
          ) : filteredRules.length === 0 ? (
            <div className="help-empty-state" role="status">
              <p className="muted-sm" style={{ margin: 0 }}>
                {lang === "zh" ? "搵唔到符合條件的伺服器規則。" : "No matching server rules found."}
              </p>
              {(query.trim() || selectedTag) && (
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => {
                    setQuery("");
                    setSelectedTag(null);
                  }}
                >
                  {lang === "zh" ? "清除篩選" : "Clear Filters"}
                </button>
              )}
            </div>
          ) : (
            <div className="help-accordion-list">
              {filteredRules.map((rule, idx) => {
                const titleText = lang === "zh" ? rule.titleZh || rule.titleEn : rule.titleEn || rule.titleZh;
                const bodyText = lang === "zh" ? rule.bodyZh || rule.bodyEn : rule.bodyEn || rule.bodyZh;
                return (
                  <details key={rule.id} className="help-accordion-item" open={idx < 3 && !query.trim()}>
                    <summary className="help-accordion-summary">
                      <span className="help-accordion-summary-main">
                        <span className="help-accordion-question">
                          <span className="help-rule-index">{idx + 1}.</span> {titleText}
                        </span>
                      </span>
                      <ChevronDownIcon size={15} className="details-chevron" aria-hidden="true" />
                    </summary>
                    <div className="help-accordion-answer">
                      {bodyText.split("\n").map((line, i) => (
                        <p key={i}>{line}</p>
                      ))}
                      {rule.tags && rule.tags.length > 0 && (
                        <div className="help-item-tags">
                          {rule.tags.map((tag) => (
                            <span key={tag} className="help-item-tag">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </div>

        {!hideSuggestionsLink && (
          <div className="help-drawer-footer">
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-full help-feedback-cta"
              onClick={() => {
                dialogRef.current?.close();
                onGoFeedback();
              }}
            >
              <span>
                {lang === "zh" ? "搵唔到答案？前往意見回饋 →" : "Can't find an answer? Go to Feedback →"}
              </span>
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
