import React, { useEffect, useRef, useState } from "react";
import type { AnnouncementTone, Lang, SiteAnnouncementItem } from "../../shared/types";
import { ModalDialog } from "./ModalDialog";

interface AnnouncementBarProps {
  lang: Lang;
  enabled: boolean;
  items: SiteAnnouncementItem[];
}

const TONE_LABELS: Record<AnnouncementTone, { zh: string; en: string }> = {
  notice: { zh: "公告", en: "Notice" },
  maintenance: { zh: "維護", en: "Maintenance" },
  important: { zh: "重要", en: "Important" }
};

const HOLD_START_MS = 2000;
const HOLD_END_MS = 1400;
const SCROLL_SPEED_PX_PER_SEC = 42;
const SHORT_ITEM_ROTATE_MS = 6500;

export const AnnouncementBar: React.FC<AnnouncementBarProps> = ({ lang, enabled, items }) => {
  const activeItems = items.filter((item) => (lang === "zh" ? item.textZh || item.textEn : item.textEn || item.textZh).trim().length > 0);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const [offsetPx, setOffsetPx] = useState(0);
  const [overflowPx, setOverflowPx] = useState(0);
  const [fadeKey, setFadeKey] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);

  const count = activeItems.length;
  const safeIndex = count > 0 ? ((index % count) + count) % count : 0;
  const current = count > 0 ? activeItems[safeIndex] : null;
  const currentText = current ? (lang === "zh" ? current.textZh || current.textEn : current.textEn || current.textZh) : "";

  useEffect(() => {
    if (safeIndex !== index) setIndex(safeIndex);
  }, [safeIndex, index]);

  // Measure horizontal overflow whenever item text or viewport width changes
  useEffect(() => {
    if (!enabled || !current) return;
    const measure = () => {
      const vp = viewportRef.current;
      const tr = trackRef.current;
      if (!vp || !tr) return;
      const diff = Math.max(0, Math.ceil(tr.scrollWidth - vp.clientWidth));
      setOverflowPx(diff > 2 ? diff : 0);
      setOffsetPx(0);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro && viewportRef.current) ro.observe(viewportRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [enabled, current?.id, currentText]);

  // Trigger 180ms fade-in when active announcement changes
  useEffect(() => {
    setFadeKey((k) => k + 1);
    setOffsetPx(0);
  }, [safeIndex, current?.id]);

  // Hold-Scroll-Hold engine (~42 px/s; 2.0s hold at left without left mask; static & zero mask when not overflowing)
  useEffect(() => {
    if (!enabled || !current || paused || allOpen) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (overflowPx <= 0 || reducedMotion) {
      setOffsetPx(0);
      if (count <= 1) return;
      const timer = window.setTimeout(() => {
        setIndex((i) => (i + 1) % count);
      }, SHORT_ITEM_ROTATE_MS);
      return () => window.clearTimeout(timer);
    }

    let rafId = 0;
    let timerId = 0;
    let cancelled = false;

    const runCycle = () => {
      if (cancelled) return;
      setOffsetPx(0);
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        const durationMs = Math.max(800, (overflowPx / SCROLL_SPEED_PX_PER_SEC) * 1000);
        const startTs = performance.now();

        const step = (now: number) => {
          if (cancelled) return;
          const elapsed = now - startTs;
          const progress = Math.min(1, elapsed / durationMs);
          setOffsetPx(progress * overflowPx);
          if (progress < 1) {
            rafId = window.requestAnimationFrame(step);
          } else {
            timerId = window.setTimeout(() => {
              if (cancelled) return;
              if (count > 1) {
                setIndex((i) => (i + 1) % count);
              } else {
                runCycle();
              }
            }, HOLD_END_MS);
          }
        };
        rafId = window.requestAnimationFrame(step);
      }, HOLD_START_MS);
    };

    runCycle();
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [enabled, current?.id, paused, allOpen, overflowPx, count]);

  // Strict zero-render when disabled or empty
  if (!enabled || !current) return null;

  const isOverflowing = overflowPx > 0;
  const showLeftMask = isOverflowing && offsetPx > 2;
  const showRightMask = isOverflowing && offsetPx < overflowPx - 2;
  const toneLabel = TONE_LABELS[current.tone]?.[lang] || TONE_LABELS.notice[lang];

  const handlePrev = () => {
    setIndex((i) => (i - 1 + count) % count);
  };

  const handleNext = () => {
    setIndex((i) => (i + 1) % count);
  };

  return (
    <>
      <div
        className="scheme-a-bar"
        role="region"
        aria-label={lang === "zh" ? "網站公告" : "Site Announcements"}
        data-paused={paused ? "true" : "false"}
      >
        <div className="container scheme-a-inner">
          <span className={`scheme-a-pill tone-${current.tone}`}>{toneLabel}</span>

          <div
            ref={viewportRef}
            className={`scheme-a-viewport${showLeftMask ? " mask-left" : ""}${showRightMask ? " mask-right" : ""}`}
            onClick={() => setPaused((p) => !p)}
            title={
              paused
                ? lang === "zh"
                  ? "點擊繼續捲動"
                  : "Tap to resume scrolling"
                : lang === "zh"
                  ? "點擊暫停捲動"
                  : "Tap to pause scrolling"
            }
          >
            <span
              key={fadeKey}
              ref={trackRef}
              className="scheme-a-track scheme-a-fade-in"
              style={{ transform: `translate3d(${-offsetPx}px, 0, 0)` }}
            >
              {current.url ? (
                <a
                  href={current.url}
                  target="_blank"
                  rel="noreferrer"
                  className="scheme-a-link"
                  onClick={(e) => e.stopPropagation()}
                >
                  {currentText}
                </a>
              ) : (
                currentText
              )}
            </span>
          </div>

          {/* Desktop controls (>= 640px): ⏸ + ‹ 1/N › + 全部 */}
          <div className="scheme-a-controls-desktop">
            <button
              type="button"
              className="scheme-a-ctrl-btn"
              onClick={() => setPaused((p) => !p)}
              aria-label={
                paused
                  ? lang === "zh"
                    ? "繼續捲動"
                    : "Resume scrolling"
                  : lang === "zh"
                    ? "暫停捲動"
                    : "Pause scrolling"
              }
              title={
                paused
                  ? lang === "zh"
                    ? "繼續捲動"
                    : "Resume"
                  : lang === "zh"
                    ? "暫停捲動"
                    : "Pause"
              }
            >
              {paused ? "▶" : "⏸"}
            </button>
            <div className="scheme-a-pager">
              <button
                type="button"
                className="scheme-a-ctrl-btn"
                onClick={handlePrev}
                disabled={count <= 1}
                aria-label={lang === "zh" ? "上一則公告" : "Previous announcement"}
              >
                ‹
              </button>
              <span className="scheme-a-counter">
                {safeIndex + 1}/{count}
              </span>
              <button
                type="button"
                className="scheme-a-ctrl-btn"
                onClick={handleNext}
                disabled={count <= 1}
                aria-label={lang === "zh" ? "下一則公告" : "Next announcement"}
              >
                ›
              </button>
            </div>
            <button
              type="button"
              className="scheme-a-all-btn"
              onClick={() => setAllOpen(true)}
            >
              {lang === "zh" ? "全部" : "All"}
            </button>
          </div>

          {/* Mobile controls (< 640px): 1/N ▾ + › */}
          <div className="scheme-a-controls-mobile">
            <button
              type="button"
              className="scheme-a-all-btn scheme-a-mobile-count"
              onClick={() => setAllOpen(true)}
              aria-label={lang === "zh" ? "查看全部公告" : "View all announcements"}
            >
              {safeIndex + 1}/{count} ▾
            </button>
            <button
              type="button"
              className="scheme-a-ctrl-btn"
              onClick={handleNext}
              disabled={count <= 1}
              aria-label={lang === "zh" ? "下一則公告" : "Next announcement"}
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <ModalDialog
        open={allOpen}
        title={lang === "zh" ? `全部公告（${count}）` : `All Announcements (${count})`}
        onClose={() => setAllOpen(false)}
      >
        <div className="stack-sm">
          {activeItems.map((item) => {
            const text = lang === "zh" ? item.textZh || item.textEn : item.textEn || item.textZh;
            const pill = TONE_LABELS[item.tone]?.[lang] || TONE_LABELS.notice[lang];
            return (
              <div key={item.id} className="scheme-a-modal-item">
                <span className={`scheme-a-pill tone-${item.tone}`}>{pill}</span>
                <div className="scheme-a-modal-text">
                  {item.url ? (
                    <a href={item.url} target="_blank" rel="noreferrer" className="text-link">
                      {text}
                    </a>
                  ) : (
                    <span>{text}</span>
                  )}
                </div>
              </div>
            );
          })}
          <div className="modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setAllOpen(false)}>
              {lang === "zh" ? "關閉" : "Close"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </>
  );
};
