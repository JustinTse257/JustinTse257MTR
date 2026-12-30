/**
 * Shared dynamic MTR 3.2.2 lock detection and compact bilingual `unsup` option description formatting.
 */

export const MTR3_LOCKED_SLUGS = new Set([
  "minecraft-transit-railway",
  "jcm",
  "the-tube",
  "station-decoration",
  "mtr-ante",
  "mtr-nte",
  "fangsu-mtr-addon",
  "reality-city-construction",
  "slideshow-fabric",
  "london-underground",
  "jsblock",
  "mtr-steamloco",
  "nemo-transit-expansion",
  "russian-metro-addon",
  "joban-client-mod"
]);

const MTR3_NAME_PATTERNS: RegExp[] = [
  /\bminecraft\s+transit\s+railway\b/i,
  /\bmtr\b.*\b(addon|ante|nte|steamloco|station|decoration|expansion|metro|transit)\b/i,
  /\b(joban|jsblock|fangsu|london\s+underground|reality\s+city\s+construction|the\s+tube|station\s+decoration)\b/i
];

export interface Mtr3DetectInput {
  slug?: string;
  name?: string;
  filename?: string;
  versionLabel?: string;
  categoryId?: string;
  mtr3Locked?: boolean;
}

/**
 * Dynamically detects whether a mod is locked to MTR 3.2.2:
 * - Assigned to `mtr-core` category
 * - Matches known MTR 3.2.2 core/addon slugs or names
 * - Filename/version explicitly tags MTR 3.2.2 / MTR3 (excluding MTR4-only markers)
 */
export function detectMtr3Locked(input: Mtr3DetectInput): boolean {
  if (input.mtr3Locked) return true;
  if (input.categoryId === "mtr-core") return true;

  const slug = (input.slug || "").trim().toLowerCase();
  if (slug && MTR3_LOCKED_SLUGS.has(slug)) return true;
  if (slug && /(^|[-_])(mtr3|mtr-3|mtr-addon|mtr-nte|mtr-ante|jsblock|fangsu)($|[-_])/.test(slug)) {
    return true;
  }

  const name = (input.name || "").trim();
  if (name && MTR3_NAME_PATTERNS.some((re) => re.test(name))) return true;

  const verAndFile = `${input.filename || ""} ${input.versionLabel || ""}`;
  if (/(\[?mtr[-_\s]?3(\.2(\.2)?)?\]?|\b3\.2\.2(?:-hotfix-\d+)?\b)/i.test(verAndFile) && !/\bmtr[-_\s]?4\b/i.test(verAndFile)) {
    return true;
  }

  return false;
}

export type UnsupPrefixKind = "mod" | "rp_auto" | "rp_manual";

const UNSUP_PREFIX_MAP: Record<UnsupPrefixKind, string> = {
  mod: "[模組 / Mod]",
  rp_auto: "[資源包·自動 / RP·Auto]",
  rp_manual: "[資源包·手動 / RP·Manual]"
};

const RP_MANUAL_ENABLE_HINT = "（需於遊戲內資源包手動啟用 / Enable manually in-game）";

/**
 * Strips any existing compact bilingual prefix so re-formatting is idempotent.
 */
export function stripUnsupPrefix(raw: string): string {
  return String(raw || "")
    .replace(/^\[(模組\s*\/\s*Mod|資源包·自動\s*\/\s*RP·Auto|資源包·手動\s*\/\s*RP·Manual)\]\s*/i, "")
    .replace(/\s*（需於遊戲內資源包手動啟用\s*\/\s*Enable manually in-game）\s*$/i, "")
    .trim();
}

export interface FormatUnsupOptionInput {
  kind: "mod" | "resourcepack";
  rpMode?: "auto" | "optional";
  baseDescription: string;
}

/**
 * Builds a compact bilingual `unsup` `[option].description` string (<= 200 chars)
 * with consistent type prefix and manual-enable hint for manual resource packs.
 */
export function formatUnsupOptionDescription(kind: UnsupPrefixKind, rawBody: string): string;
export function formatUnsupOptionDescription(input: FormatUnsupOptionInput): string;
export function formatUnsupOptionDescription(
  kindOrInput: UnsupPrefixKind | FormatUnsupOptionInput,
  rawBody?: string
): string {
  const kind: UnsupPrefixKind =
    typeof kindOrInput === "string"
      ? kindOrInput
      : kindOrInput.kind === "mod"
        ? "mod"
        : kindOrInput.rpMode === "optional"
          ? "rp_manual"
          : "rp_auto";
  const bodySource = typeof kindOrInput === "string" ? rawBody || "" : kindOrInput.baseDescription || "";
  const prefix = UNSUP_PREFIX_MAP[kind];
  const body = stripUnsupPrefix(bodySource).replace(/[\r\n\t]+/g, " ").trim();
  const suffix = kind === "rp_manual" ? ` ${RP_MANUAL_ENABLE_HINT}` : "";

  if (!body) {
    return `${prefix}${suffix}`.trim().slice(0, 200);
  }

  const maxBodyLen = Math.max(16, 200 - prefix.length - 1 - suffix.length);
  const clippedBody = body.length > maxBodyLen ? `${body.slice(0, maxBodyLen - 1).trimEnd()}…` : body;
  return `${prefix} ${clippedBody}${suffix}`.slice(0, 200);
}

const CJK_CHAR_REGEX = /[\u3400-\u9FFF]/;

/**
 * Formats an optional item note for player-facing UI cards:
 * - Strips leading `unsup:` and internal `[模組 / Mod]`-style prefixes
 * - Splits `;`-separated bilingual notes so each language only renders its own segment
 */
export function formatLocalizedOptionNote(raw: string | undefined | null, lang: "zh" | "en"): string {
  const cleaned = stripUnsupPrefix(String(raw || "").replace(/^\s*unsup\s*:\s*/i, "")).trim();
  if (!cleaned) return "";

  const parts = cleaned
    .split(/\s*;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length <= 1) {
    return cleaned;
  }

  if (lang === "zh") {
    const zhPart = parts.find((p) => CJK_CHAR_REGEX.test(p));
    return zhPart || parts[0];
  }

  const enPart = parts.find((p) => !CJK_CHAR_REGEX.test(p));
  return enPart || parts[parts.length - 1];
}

