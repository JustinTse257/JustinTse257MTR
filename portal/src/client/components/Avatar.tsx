import React, { useEffect, useState } from "react";

export const AVATAR_PALETTE = [
  "#BD013C",
  "#0B5394",
  "#0F766E",
  "#7C3AED",
  "#B45309",
  "#1D4ED8",
  "#047857",
  "#C8102E",
  "#0369A1",
  "#4338CA"
];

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

  const bg = color || computeColor(name);
  const text = initials || computeInitials(name);
  return (
    <span
      className="initials-avatar"
      style={{
        backgroundColor: bg,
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
