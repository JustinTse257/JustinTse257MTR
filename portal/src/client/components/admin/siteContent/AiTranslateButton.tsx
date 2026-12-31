import React, { useState } from "react";
import type { Lang } from "../../../../shared/types";

interface AiTranslateButtonProps {
  lang: Lang;
  hasZh: boolean;
  hasEn: boolean;
  disabled?: boolean;
  loading?: boolean;
  onTranslate: (direction: "zh_to_en" | "en_to_zh") => void;
}

/**
 * Single-button AI translation control:
 * - Only ZH filled -> translates ZH -> EN immediately.
 * - Only EN filled -> translates EN -> ZH immediately.
 * - Both sides filled -> shows inline direction confirmation to prevent accidental overwrites.
 */
export function AiTranslateButton({
  lang,
  hasZh,
  hasEn,
  disabled = false,
  loading = false,
  onTranslate
}: AiTranslateButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const neither = !hasZh && !hasEn;

  if (confirming && hasZh && hasEn && !loading) {
    return (
      <span className="ai-translate-confirm" role="group" aria-label={lang === "zh" ? "選擇 AI 翻譯方向" : "Choose AI translation direction"}>
        <span className="muted-xs">{lang === "zh" ? "覆寫：" : "Overwrite:"}</span>
        <button
          type="button"
          className="btn btn-xs btn-secondary btn-nowrap"
          disabled={disabled}
          onClick={() => {
            setConfirming(false);
            onTranslate("zh_to_en");
          }}
        >
          {lang === "zh" ? "中 → 英" : "ZH → EN"}
        </button>
        <button
          type="button"
          className="btn btn-xs btn-secondary btn-nowrap"
          disabled={disabled}
          onClick={() => {
            setConfirming(false);
            onTranslate("en_to_zh");
          }}
        >
          {lang === "zh" ? "英 → 中" : "EN → ZH"}
        </button>
        <button
          type="button"
          className="btn btn-xs btn-ghost btn-nowrap"
          onClick={() => setConfirming(false)}
        >
          {lang === "zh" ? "取消" : "Cancel"}
        </button>
      </span>
    );
  }

  const label = loading
    ? lang === "zh"
      ? "翻譯中..."
      : "Translating..."
    : hasZh && !hasEn
      ? lang === "zh"
        ? "AI 譯英文"
        : "AI → EN"
      : !hasZh && hasEn
        ? lang === "zh"
          ? "AI 譯中文"
          : "AI → ZH"
        : lang === "zh"
          ? "AI 翻譯"
          : "AI Translate";

  return (
    <button
      type="button"
      className="btn btn-xs btn-ghost btn-nowrap ai-translate-btn"
      disabled={disabled || loading || neither}
      title={
        neither
          ? lang === "zh"
            ? "請先填寫中文或英文內容"
            : "Enter Chinese or English text first"
          : lang === "zh"
            ? "使用 AI 翻譯另一種語言（只填入草稿，不自動覆寫未確認的手寫內容）"
            : "Translate to the other language via AI (fills draft only)"
      }
      onClick={() => {
        if (hasZh && !hasEn) {
          onTranslate("zh_to_en");
        } else if (!hasZh && hasEn) {
          onTranslate("en_to_zh");
        } else if (hasZh && hasEn) {
          setConfirming(true);
        }
      }}
    >
      <span aria-hidden="true">✨</span>
      <span>{label}</span>
    </button>
  );
}
