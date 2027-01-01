import type {
  AnnouncementTone,
  SiteAnnouncementItem,
  SiteContentConfig,
  SiteFaqContext,
  SiteFaqItem,
  SiteRuleItem
} from "../../shared/types";
import { LAUNCHER_GUIDES } from "../../shared/launchers";
import {
  DEFAULT_BUILTIN_RP_FAQ,
  DEFAULT_SITE_CONTENT,
  SITE_FAQ_CONTEXT_VALUES
} from "../../shared/visibilityDefaults";
import { generateRandomHex } from "../crypto";
import { kvPutWithRetry } from "./shared";

const SERVER_CONNECTION_KEY = "server_connection";

export const DEFAULT_SERVER_NOTE_ZH = "伺服器按需開啟，如顯示離線請於 Discord 通知管理員開服";
export const DEFAULT_SERVER_NOTE_EN = "Server starts on demand. If offline, ping an admin on Discord.";

export async function getServerConnection(kv: KVNamespace): Promise<import("../../shared/types").ServerConnectionRecord> {
  const raw = await kv.get(SERVER_CONNECTION_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<import("../../shared/types").ServerConnectionRecord>;
      if (parsed && typeof parsed === "object") {
        return {
          address: typeof parsed.address === "string" ? parsed.address : "",
          backupAddress: typeof parsed.backupAddress === "string" ? parsed.backupAddress : "",
          noteZh: typeof parsed.noteZh === "string" ? parsed.noteZh : DEFAULT_SERVER_NOTE_ZH,
          noteEn: typeof parsed.noteEn === "string" ? parsed.noteEn : DEFAULT_SERVER_NOTE_EN,
          helperUrl: typeof parsed.helperUrl === "string" ? parsed.helperUrl : "",
          updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
          updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : ""
        };
      }
    } catch {
      // fall through to defaults
    }
  }
  return {
    address: "",
    backupAddress: "",
    noteZh: DEFAULT_SERVER_NOTE_ZH,
    noteEn: DEFAULT_SERVER_NOTE_EN,
    helperUrl: "",
    updatedAt: "",
    updatedBy: ""
  };
}

export async function updateServerConnection(
  kv: KVNamespace,
  patch: {
    address?: string;
    backupAddress?: string;
    noteZh?: string;
    noteEn?: string;
    helperUrl?: string;
  },
  updatedBy: string
): Promise<
  | { ok: true; record: import("../../shared/types").ServerConnectionRecord }
  | { ok: false; status: number; error: string }
> {
  const existing = await getServerConnection(kv);

  const address = patch.address !== undefined ? String(patch.address).trim() : existing.address;
  const backupAddress = patch.backupAddress !== undefined ? String(patch.backupAddress).trim() : existing.backupAddress;
  const noteZh = patch.noteZh !== undefined ? String(patch.noteZh).trim() : existing.noteZh;
  const noteEn = patch.noteEn !== undefined ? String(patch.noteEn).trim() : existing.noteEn;
  const helperUrl = patch.helperUrl !== undefined ? String(patch.helperUrl).trim() : existing.helperUrl;

  if (address.length > 200 || /[\r\n\t<>]/.test(address)) {
    return {
      ok: false,
      status: 400,
      error: "主連線位址格式無效（最多 200 字元且不可含控制字元） / Invalid primary server address."
    };
  }
  if (backupAddress.length > 200 || /[\r\n\t<>]/.test(backupAddress)) {
    return {
      ok: false,
      status: 400,
      error: "備用連線位址格式無效（最多 200 字元且不可含控制字元） / Invalid backup server address."
    };
  }
  if (noteZh.length > 400 || noteEn.length > 400) {
    return {
      ok: false,
      status: 400,
      error: "連線備註不可超過 400 字元 / Connection note must be 400 characters or fewer."
    };
  }
  if (helperUrl) {
    if (helperUrl.length > 500) {
      return {
        ok: false,
        status: 400,
        error: "輔助連結過長（最多 500 字元） / Helper URL exceeds 500 characters."
      };
    }
    let validUrl = false;
    try {
      const u = new URL(helperUrl);
      validUrl = u.protocol === "https:" || u.protocol === "http:";
    } catch {
      validUrl = false;
    }
    if (!validUrl) {
      return {
        ok: false,
        status: 400,
        error: "輔助連結必須為有效的 http(s) 網址 / Helper URL must be a valid http(s) URL."
      };
    }
  }

  const current = await getServerConnection(kv);
  const unchanged =
    current.address === address &&
    (current.backupAddress || "") === backupAddress &&
    current.noteZh === noteZh &&
    current.noteEn === noteEn &&
    (current.helperUrl || "") === helperUrl &&
    Boolean(current.updatedAt);

  if (unchanged) {
    return { ok: true, record: current };
  }

  const record: import("../../shared/types").ServerConnectionRecord = {
    address,
    backupAddress,
    noteZh,
    noteEn,
    helperUrl,
    updatedAt: new Date().toISOString(),
    updatedBy
  };

  await kvPutWithRetry(kv, SERVER_CONNECTION_KEY, JSON.stringify(record));
  return { ok: true, record };
}

// ─── v1.8.0: Launcher Verified Status KV (`launcher_verified_status`) ────────

export const LAUNCHER_VERIFIED_STATUS_KEY = "launcher_verified_status";
const VALID_LAUNCHER_IDS = new Set<string>(LAUNCHER_GUIDES.map((l) => l.id));

export function isValidLauncherVerifiedStatus(
  raw: unknown
): raw is import("../../shared/types").LauncherVerifiedStatus {
  return raw === "untested" || raw === "verified" || raw === "issue";
}

export async function getLauncherVerifiedStatus(
  kv: KVNamespace
): Promise<import("../../shared/types").LauncherVerifiedMap> {
  const defaults: import("../../shared/types").LauncherVerifiedMap = {};
  for (const l of LAUNCHER_GUIDES) {
    defaults[l.id] = "untested";
  }
  const raw = await kv.get(LAUNCHER_VERIFIED_STATUS_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;
    for (const [k, v] of Object.entries(parsed)) {
      if (VALID_LAUNCHER_IDS.has(k) && isValidLauncherVerifiedStatus(v)) {
        defaults[k] = v;
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export async function updateLauncherVerifiedStatus(
  kv: KVNamespace,
  patch: Record<string, unknown>
): Promise<
  | {
      ok: true;
      statusMap: import("../../shared/types").LauncherVerifiedMap;
      changed: Array<{ id: string; status: import("../../shared/types").LauncherVerifiedStatus }>;
    }
  | { ok: false; status: number; error: string }
> {
  const entries = Object.entries(patch || {});
  if (entries.length === 0) {
    return { ok: false, status: 400, error: "請提供要更新的啟動器狀態 / Please provide launcher status updates." };
  }
  const current = await getLauncherVerifiedStatus(kv);
  const changed: Array<{ id: string; status: import("../../shared/types").LauncherVerifiedStatus }> = [];

  for (const [id, rawVal] of entries) {
    if (!VALID_LAUNCHER_IDS.has(id)) {
      return { ok: false, status: 400, error: `未知的啟動器代號：${id} / Unknown launcher ID: ${id}` };
    }
    if (!isValidLauncherVerifiedStatus(rawVal)) {
      return {
        ok: false,
        status: 400,
        error: `無效的實測狀態（僅支援 untested / verified / issue） / Invalid status for ${id}.`
      };
    }
    if (current[id] !== rawVal) {
      current[id] = rawVal;
      changed.push({ id, status: rawVal });
    }
  }

  if (changed.length > 0) {
    await kvPutWithRetry(kv, LAUNCHER_VERIFIED_STATUS_KEY, JSON.stringify(current));
  }
  return { ok: true, statusMap: current, changed };
}

// ─── v1.8.0 Batch 2: Site Content KV (Announcements, Map Link, Collapsible FAQ) ─

export const SITE_CONTENT_KEY = "site_content:v1";

function sanitizeOptionalHttpUrl(raw: unknown): string {
  const s = String(raw || "").trim().slice(0, 500);
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return "";
}

function normalizeAnnouncementTone(raw: unknown): AnnouncementTone {
  return raw === "maintenance" ? "maintenance" : raw === "important" ? "important" : "notice";
}

function sanitizeSiteAnnouncements(raw: unknown): SiteAnnouncementItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SiteAnnouncementItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const textZh = String(obj.textZh || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const textEn = String(obj.textEn || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    if (!textZh && !textEn) continue;
    const rawId = String(obj.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `ann_${i + 1}_${generateRandomHex(4)}`;
    seen.add(id);
    const url = sanitizeOptionalHttpUrl(obj.url);
    out.push({
      id,
      tone: normalizeAnnouncementTone(obj.tone),
      textZh: textZh || textEn,
      textEn: textEn || textZh,
      ...(url ? { url } : {})
    });
  }
  return out;
}

const VALID_FAQ_CONTEXTS = new Set<string>(SITE_FAQ_CONTEXT_VALUES);

function normalizeFaqContext(raw: unknown): SiteFaqContext {
  const s = String(raw || "").trim();
  return VALID_FAQ_CONTEXTS.has(s) ? (s as SiteFaqContext) : "general";
}

function sanitizeTags(raw: unknown): string[] | undefined {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,，、\n]/)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    const clean = String(entry || "")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeSiteFaqItems(raw: unknown): SiteFaqItem[] {
  if (!Array.isArray(raw)) return [{ ...DEFAULT_BUILTIN_RP_FAQ }];
  const out: SiteFaqItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const questionZh = String(obj.questionZh || "").trim().slice(0, 200);
    const questionEn = String(obj.questionEn || "").trim().slice(0, 200);
    const answerZh = String(obj.answerZh || "").trim().slice(0, 2000);
    const answerEn = String(obj.answerEn || "").trim().slice(0, 2000);
    if (!questionZh && !questionEn) continue;
    const rawId = String(obj.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `faq_${i + 1}_${generateRandomHex(4)}`;
    seen.add(id);
    const context = normalizeFaqContext(obj.context);
    const tags = sanitizeTags(obj.tags);
    const tagsEn = sanitizeTags(obj.tagsEn);
    out.push({
      id,
      questionZh: questionZh || questionEn,
      questionEn: questionEn || questionZh,
      answerZh: answerZh || answerEn,
      answerEn: answerEn || answerZh,
      ...(obj.builtin ? { builtin: true } : {}),
      ...(context !== "general" ? { context } : {}),
      ...(tags ? { tags } : {}),
      ...(tagsEn ? { tagsEn } : {})
    });
  }
  return out;
}

function sanitizeSiteRuleItems(raw: unknown): SiteRuleItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SiteRuleItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const titleZh = String(obj.titleZh || "").trim().slice(0, 200);
    const titleEn = String(obj.titleEn || "").trim().slice(0, 200);
    const bodyZh = String(obj.bodyZh || "").trim().slice(0, 2000);
    const bodyEn = String(obj.bodyEn || "").trim().slice(0, 2000);
    if (!titleZh && !titleEn && !bodyZh && !bodyEn) continue;
    const rawId = String(obj.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = rawId && !seen.has(rawId) ? rawId : `rule_${i + 1}_${generateRandomHex(4)}`;
    seen.add(id);
    const tags = sanitizeTags(obj.tags);
    out.push({
      id,
      titleZh: titleZh || titleEn || `規則 #${out.length + 1}`,
      titleEn: titleEn || titleZh || `Rule #${out.length + 1}`,
      bodyZh: bodyZh || bodyEn,
      bodyEn: bodyEn || bodyZh,
      ...(tags ? { tags } : {})
    });
  }
  return out;
}

export function normalizeSiteContent(raw: unknown): SiteContentConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_SITE_CONTENT,
      announcements: [],
      mapLink: { ...DEFAULT_SITE_CONTENT.mapLink },
      faqItems: [{ ...DEFAULT_BUILTIN_RP_FAQ }],
      rulesEnabled: false,
      ruleItems: []
    };
  }
  const obj = raw as Record<string, unknown>;
  const mapObj = (obj.mapLink && typeof obj.mapLink === "object" ? obj.mapLink : {}) as Record<string, unknown>;
  return {
    announcementsEnabled: Boolean(obj.announcementsEnabled),
    announcements: sanitizeSiteAnnouncements(obj.announcements),
    mapLink: {
      enabled: Boolean(mapObj.enabled),
      url: sanitizeOptionalHttpUrl(mapObj.url),
      labelZh: String(mapObj.labelZh || "").trim().slice(0, 80),
      labelEn: String(mapObj.labelEn || "").trim().slice(0, 80)
    },
    faqEnabled: obj.faqEnabled === undefined ? true : Boolean(obj.faqEnabled),
    faqItems: obj.faqItems === undefined ? [{ ...DEFAULT_BUILTIN_RP_FAQ }] : sanitizeSiteFaqItems(obj.faqItems),
    rulesEnabled: Boolean(obj.rulesEnabled),
    ruleItems: sanitizeSiteRuleItems(obj.ruleItems)
  };
}

export async function getSiteContent(kv: KVNamespace): Promise<SiteContentConfig> {
  const raw = await kv.get(SITE_CONTENT_KEY);
  if (!raw) return normalizeSiteContent(null);
  try {
    return normalizeSiteContent(JSON.parse(raw));
  } catch {
    return normalizeSiteContent(null);
  }
}

export async function saveSiteContent(
  kv: KVNamespace,
  patch: Partial<SiteContentConfig>
): Promise<SiteContentConfig> {
  const current = await getSiteContent(kv);
  const merged = normalizeSiteContent({
    announcementsEnabled:
      patch.announcementsEnabled !== undefined ? patch.announcementsEnabled : current.announcementsEnabled,
    announcements: patch.announcements !== undefined ? patch.announcements : current.announcements,
    mapLink: patch.mapLink !== undefined ? { ...current.mapLink, ...patch.mapLink } : current.mapLink,
    faqEnabled: patch.faqEnabled !== undefined ? patch.faqEnabled : current.faqEnabled,
    faqItems: patch.faqItems !== undefined ? patch.faqItems : current.faqItems,
    rulesEnabled: patch.rulesEnabled !== undefined ? patch.rulesEnabled : current.rulesEnabled,
    ruleItems: patch.ruleItems !== undefined ? patch.ruleItems : current.ruleItems
  });
  const currentJson = JSON.stringify(current);
  const mergedJson = JSON.stringify(merged);
  if (currentJson !== mergedJson) {
    await kvPutWithRetry(kv, SITE_CONTENT_KEY, mergedJson);
  }
  return merged;
}
