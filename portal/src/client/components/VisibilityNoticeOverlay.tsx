import React from "react";
import type { Lang } from "../../shared/types";
import { LockIcon } from "./Icons";

interface VisibilityNoticeOverlayProps {
  lang: Lang;
  title?: string;
  hideMessage?: boolean;
  messageZh: string;
  messageEn: string;
  variant?: "card" | "terminal" | "commands" | "grid" | "board" | "maintenance";
  theme?: "light" | "dark";
  action?: React.ReactNode;
}

/**
 * Purely decorative blurred skeleton + glassmorphism lock notice card.
 * Strictly renders ZERO real domain data; decorative skeleton layer is marked
 * `aria-hidden="true"` and `inert` so assistive technology and keyboard focus
 * only encounter the accessible lock message card.
 */
export function VisibilityNoticeOverlay({
  lang,
  title,
  hideMessage = false,
  messageZh,
  messageEn,
  variant = "card",
  theme = "light",
  action
}: VisibilityNoticeOverlayProps) {
  const message = hideMessage ? "" : lang === "zh" ? messageZh || messageEn : messageEn || messageZh;

  const renderDecorativeSkeleton = () => {
    if (variant === "terminal") {
      return (
        <div className="vis-skel-block vis-skel-terminal">
          <span className="vis-skel-code" />
          <div className="vis-skel-row">
            <span className="vis-skel-bar vis-skel-w-60" />
            <span className="vis-skel-bar vis-skel-w-25" />
          </div>
          <span className="vis-skel-bar vis-skel-w-75" />
        </div>
      );
    }

    if (variant === "commands") {
      return (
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
      );
    }

    if (variant === "grid") {
      return (
        <div className="vis-skel-grid-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="vis-skel-block">
              <div className="vis-skel-row">
                <span className="vis-skel-bar vis-skel-w-60" />
                <span className="vis-skel-pill" />
              </div>
              <span className="vis-skel-bar vis-skel-w-95" />
              <span className="vis-skel-bar vis-skel-w-75" />
              <div className="vis-skel-row">
                <span className="vis-skel-pill" />
                <span className="vis-skel-bar vis-skel-w-25" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (variant === "board") {
      return (
        <div className="vis-skel-stack">
          {[0, 1, 2].map((i) => (
            <div key={i} className="vis-skel-block">
              <div className="vis-skel-row">
                <span className="vis-skel-pill" />
                <span className="vis-skel-bar vis-skel-w-50" />
              </div>
              <span className="vis-skel-bar vis-skel-w-90" />
              <span className="vis-skel-bar vis-skel-w-65" />
            </div>
          ))}
        </div>
      );
    }

    if (variant === "maintenance") {
      return (
        <div className="vis-skel-stack">
          <div className="vis-skel-block">
            <div className="vis-skel-row">
              <span className="vis-skel-bar vis-skel-w-45" />
              <span className="vis-skel-pill" />
            </div>
            <span className="vis-skel-code" />
          </div>
          <div className="vis-skel-grid-2">
            {[0, 1].map((i) => (
              <div key={i} className="vis-skel-block">
                <span className="vis-skel-bar vis-skel-w-60" />
                <span className="vis-skel-bar vis-skel-w-95" />
                <span className="vis-skel-bar vis-skel-w-75" />
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="vis-skel-block">
        <div className="vis-skel-row">
          <span className="vis-skel-bar vis-skel-w-50" />
          <span className="vis-skel-pill" />
        </div>
        <span className="vis-skel-code" />
        <span className="vis-skel-bar vis-skel-w-75" />
      </div>
    );
  };

  return (
    <div
      className={`vis-lock-shell vis-lock-shell-${variant} ${theme === "dark" ? "vis-lock-shell-dark" : ""}`}
    >
      {/* Purely decorative blurred skeleton layer — zero real data, non-interactive */}
      <div className="vis-skel-backdrop" aria-hidden="true" {...({ inert: "" } as Record<string, string>)}>
        {renderDecorativeSkeleton()}
      </div>

      {/* Glassmorphism foreground lock card */}
      <div className="vis-glass-overlay">
        <div
          className={`vis-glass-card ${theme === "dark" ? "vis-glass-card-dark" : ""} ${!message && !title ? "vis-glass-card-blank" : ""}`}
          role="status"
          aria-live="polite"
          aria-label={!message && !title ? (lang === "zh" ? "內容已鎖定" : "Content locked") : undefined}
        >
          <div className="vis-glass-icon-ring" aria-hidden="true">
            <LockIcon size={20} />
          </div>
          {!hideMessage && title && <h3 className="vis-glass-title">{title}</h3>}
          {message && <p className="vis-glass-message">{message}</p>}
          {action && <div className="vis-glass-actions">{action}</div>}
        </div>
      </div>
    </div>
  );
}
