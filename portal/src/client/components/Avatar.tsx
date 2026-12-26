import React, { useEffect, useState } from "react";

export const AVATAR_PALETTE = [
  "#C8102E",
  "#1D4ED8",
  "#059669",
  "#7C3AED",
  "#EA580C",
  "#0891B2",
  "#DB2777",
  "#CA8A04",
  "#65A30D",
  "#475569"
];

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(raw: string): string | null {
  const v = raw.trim();
  return HEX_COLOR_RE.test(v) ? v.toUpperCase() : null;
}

/**
 * Computes WCAG 2.x relative luminance (0 = black, 1 = white) for a 6-digit hex color.
 */
export function getRelativeLuminance(hex: string): number {
  const clean = normalizeHexColor(hex);
  if (!clean) return 0;
  const r8 = parseInt(clean.slice(1, 3), 16) / 255;
  const g8 = parseInt(clean.slice(3, 5), 16) / 255;
  const b8 = parseInt(clean.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
}

/**
 * Returns dark or white foreground text color maximizing WCAG contrast against `bgHex`.
 * Threshold 0.17913 is the exact WCAG luminance crossover where black vs white yields >= 4.5:1.
 */
export function getContrastTextColor(bgHex: string): "#FFFFFF" | "#0F172A" {
  return getRelativeLuminance(bgHex) > 0.17913 ? "#0F172A" : "#FFFFFF";
}

function computeColor(name: string): string {
  let hash = 0;
  const s = name.trim().toLowerCase();
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function computeInitials(name: string): string {
  const t = name.trim();
  if (!t) return "?";
  const chars = Array.from(t);
  if (chars.length === 1) return chars[0].toUpperCase();
  if (/[\u4e00-\u9fff\u3040-\u30ff]/.test(chars[0])) return chars[0];
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
  return (chars[0] + chars[1]).toUpperCase();
}

export function Avatar({
  name,
  color,
  initials,
  src,
  size = 30
}: {
  name: string;
  color?: string;
  initials?: string;
  src?: string;
  size?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="initials-avatar avatar-img"
        style={{ width: size, height: size }}
        aria-hidden="true"
        onError={() => setImgFailed(true)}
      />
    );
  }

  const bg = (color && normalizeHexColor(color)) || computeColor(name);
  const fg = getContrastTextColor(bg);
  const text = initials || computeInitials(name);
  return (
    <span
      className="initials-avatar"
      style={{
        backgroundColor: bg,
        color: fg,
        width: size,
        height: size,
        fontSize: Math.max(11, Math.round(size * 0.42))
      }}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}
