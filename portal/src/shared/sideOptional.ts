/**
 * 全站 side × optional 一致化規則：
 * - client／both 皆可設為可選模組（optional）。
 * - 僅 server（僅伺服器端）禁止 optional：玩家同步時自動跳過，不存在必裝／可選選項。
 */
export type ModSide = "client" | "both" | "server";

export function normalizeModSide(side: unknown): ModSide {
  return side === "client" ? "client" : side === "server" ? "server" : "both";
}

export function sideSupportsOptional(side: unknown): boolean {
  return side !== "server";
}

export const BOTH_OPTIONAL_WARNING_ZH =
  "溫馨提醒：請確認伺服器端不強制玩家安裝此模組，否則未勾選玩家將無法進服。";
export const BOTH_OPTIONAL_WARNING_EN =
  "Heads-up: make sure the server does not require players to install this mod, otherwise players who leave it unchecked will not be able to join.";

export const SERVER_ONLY_INSTALL_NOTE_ZH = "僅安裝於伺服器，玩家同步時自動跳過";
export const SERVER_ONLY_INSTALL_NOTE_EN = "Server-only: skipped automatically when players sync";

export function bothOptionalWarning(lang: "zh" | "en"): string {
  return lang === "zh" ? BOTH_OPTIONAL_WARNING_ZH : BOTH_OPTIONAL_WARNING_EN;
}

export function serverOnlyInstallNote(lang: "zh" | "en"): string {
  return lang === "zh" ? SERVER_ONLY_INSTALL_NOTE_ZH : SERVER_ONLY_INSTALL_NOTE_EN;
}
