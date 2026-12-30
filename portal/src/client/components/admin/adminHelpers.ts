import type { BatchOperation, Lang, PackInventory } from "../../../shared/types";
import { getDict } from "../../i18n";
import type { ModSide } from "./adminTypes";

export async function computeFileSha512(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-512", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function detectModrinthSide(hit: { clientSide?: string; serverSide?: string }): ModSide {
  if (hit.clientSide === "unsupported" && hit.serverSide !== "unsupported") return "server";
  if (hit.serverSide === "unsupported" && hit.clientSide !== "unsupported") return "client";
  return "both";
}

export function findDuplicateMatch(
  pack: PackInventory | null,
  queue: BatchOperation[],
  lang: Lang,
  name?: string,
  url?: string,
  projectId?: string
): string | null {
  const cleanName = (name || "").trim().toLowerCase();
  const cleanUrl = (url || "").trim().toLowerCase();
  const cleanPid = (projectId || "").trim().toLowerCase();
  const slugFromUrl = cleanUrl.match(/modrinth\.com\/(?:mod|resourcepack)\/([^/?#]+)/i)?.[1]?.toLowerCase() || "";
  const allPack = [...(pack?.mods || []), ...(pack?.resourcePacks || [])];
  for (const item of allPack) {
    if (cleanPid && item.modrinthProjectId && item.modrinthProjectId.toLowerCase() === cleanPid) {
      return lang === "zh" ? `整合包已存在：${item.name}` : `Already in pack: ${item.name}`;
    }
    if (slugFromUrl && item.path.toLowerCase().includes(slugFromUrl)) {
      return lang === "zh" ? `整合包已存在：${item.name}` : `Already in pack: ${item.name}`;
    }
    if (cleanName && cleanName.length >= 3 && item.name.trim().toLowerCase() === cleanName) {
      return lang === "zh" ? `整合包已存在同名項目：${item.name}` : `Duplicate in pack: ${item.name}`;
    }
  }
  for (const op of queue) {
    if (op.op === "remove") continue;
    const opUrl = ("url" in op && op.url ? op.url : "").trim().toLowerCase();
    const opName = ("name" in op && op.name ? op.name : "").trim().toLowerCase();
    if (cleanUrl && opUrl && opUrl === cleanUrl) {
      return lang === "zh" ? `已在待發佈隊列：${op.name || opUrl}` : `Already in queue: ${op.name || opUrl}`;
    }
    if (cleanName && cleanName.length >= 3 && opName === cleanName) {
      return lang === "zh" ? `已在待發佈隊列：${op.name}` : `Already in queue: ${op.name}`;
    }
  }
  return null;
}

export function describeBatchOp(op: BatchOperation, lang: Lang, isDevMode: boolean): string {
  const t = getDict(lang);
  if (isDevMode) {
    switch (op.op) {
      case "modrinth_add":
        return `[modrinth_add] ${op.name || op.url} (${op.meta_folder || "mods"}, side=${op.side || "both"}${
          op.optional ? `, optional=true` : ""
        })`;
      case "modrinth_update":
        return `[modrinth_update] ${op.name || op.path} ${op.newVersion ? `→ ${op.newVersion}` : ""}`;
      case "curseforge_add":
        return `[curseforge_add] ${op.name || op.url} (side=${op.side || "both"}${op.optional ? ", optional=true" : ""})`;
      case "url_add_rp_auto":
        return `[url_add_rp_auto] ${op.name || op.url} → config/paxi/resourcepacks/`;
      case "url_add_rp_optional":
        return `[url_add_rp_optional] ${op.name || op.url} → resourcepacks/`;
      case "url_add_mod":
        return `[url_add_mod] ${op.name || op.url} (side=${op.side || "both"}${op.optional ? ", optional=true" : ""})`;
      case "set_optional":
        return `[set_optional] ${op.path} → optional=${op.optional}, default=${op.default !== false}`;
      case "move_rp":
        return `[move_rp] ${op.from} → ${op.to_mode === "auto" ? "config/paxi/resourcepacks/" : "resourcepacks/"}`;
      case "remove":
        return `[remove] ${op.path || op.name}`;
    }
  }

  const sideText = (s?: string) => (s === "client" ? t.sideClient : s === "server" ? t.sideServerShort : t.sideBoth);
  switch (op.op) {
    case "modrinth_add":
      if (op.meta_folder === "config/paxi/resourcepacks") {
        return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpAuto})`;
      }
      if (op.meta_folder === "resourcepacks") {
        return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpOptional})`;
      }
      return `${lang === "zh" ? "新增模組" : "Add Mod"}: ${op.name || op.url} (${sideText(op.side)}${
        op.optional ? ` · ${t.optionalModBadge}` : ""
      })`;
    case "modrinth_update":
      return `${lang === "zh" ? "更新模組" : "Update Mod"}: ${op.name || op.path} ${
        op.newVersion ? `→ ${op.newVersion}` : ""
      }`;
    case "curseforge_add":
    case "url_add_mod":
      return `${lang === "zh" ? "新增模組" : "Add Mod"}: ${op.name || op.url} (${sideText(op.side)}${
        op.optional ? ` · ${t.optionalModBadge}` : ""
      })`;
    case "url_add_rp_auto":
      return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpAuto})`;
    case "url_add_rp_optional":
      return `${lang === "zh" ? "新增資源包" : "Add Pack"}: ${op.name || op.url} (${t.rpOptional})`;
    case "set_optional":
      return `${lang === "zh" ? "可選設定" : "Optional"}: ${op.name || op.path} → ${
        op.optional ? (lang === "zh" ? "允許玩家自選" : "Player-selectable") : lang === "zh" ? "改為必裝" : "Required"
      }`;
    case "move_rp":
      return `${lang === "zh" ? "切換資源包模式" : "Switch Pack Mode"}: ${op.name || op.from} → ${
        op.to_mode === "auto" ? t.rpAuto : t.rpOptional
      }`;
    case "remove":
      return `${lang === "zh" ? "移除" : "Remove"}: ${op.name || op.path}`;
  }
}
