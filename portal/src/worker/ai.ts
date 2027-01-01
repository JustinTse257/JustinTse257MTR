import type { BatchOperation } from "../shared/types";
import { BUILTIN_MOD_DESCRIPTIONS, getPackInventory } from "./github";
import { batchSetCustomDescriptions, getCustomDescriptions } from "./kv";
import { fetchModrinthRequiredDependencies } from "./modrinth";
import type { Env } from "./types";

export const AI_PRIMARY_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const AI_FALLBACK_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
export const AI_MODEL_CHAIN = [AI_PRIMARY_MODEL, AI_FALLBACK_MODEL] as const;

const MODRINTH_API = "https://api.modrinth.com/v2";
const USER_AGENT = "JustinTse257MTR-Portal/1.8";

export interface GenerateDescInput {
  name: string;
  filename?: string;
  kind: "mod" | "resourcepack";
  rawDescription?: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  existingZh?: string;
  existingEn?: string;
  requiredDependencies?: string[];
}

export interface GenerateDescResult {
  usedAi: boolean;
  zh: string;
  en: string;
  requiredDependencies: string[];
  modelUsed?: string;
  fallbackReason?: string;
}

const FEW_SHOT_MESSAGES: Array<{ role: "user" | "assistant"; content: string }> = [
  {
    role: "user",
    content: [
      "Server Context: JustinTse257MTR (Minecraft 1.19.4 Fabric + MTR 3.2.2 transit & railway server)",
      "Type: Minecraft Fabric Mod",
      "Name: Joban Client Mod (JCM)",
      "Required Dependencies (excluding Fabric API): Minecraft Transit Railway",
      "Modrinth/Original Description: Adds Hong Kong MTR style PIDS, ticket barriers, station signage, and announcement blocks for MTR."
    ].join("\n")
  },
  {
    role: "assistant",
    content: JSON.stringify({
      zh: "港鐵風格顯示屏、閘機、車站廣播與裝飾元件",
      en: "HK-style PIDS displays, ticket barriers, announcements & decor"
    })
  },
  {
    role: "user",
    content: [
      "Server Context: JustinTse257MTR (Minecraft 1.19.4 Fabric + MTR 3.2.2 transit & railway server)",
      "Type: Minecraft Fabric Mod",
      "Name: Sound Physics Remastered",
      "Modrinth/Original Description: A Minecraft mod that provides realistic sound attenuation, reverberation, and absorption through blocks."
    ].join("\n")
  },
  {
    role: "assistant",
    content: JSON.stringify({
      zh: "真實車站與隧道空間迴音、混響與隔音物理效果",
      en: "Realistic reverb, echo & acoustic occlusion for stations & tunnels"
    })
  },
  {
    role: "user",
    content: [
      "Server Context: JustinTse257MTR (Minecraft 1.19.4 Fabric + MTR 3.2.2 transit & railway server)",
      "Type: Minecraft Fabric Mod",
      "Name: YUNG's API",
      "Modrinth/Original Description: Common library mod required for YUNG's mods including Paxi."
    ].join("\n")
  },
  {
    role: "assistant",
    content: JSON.stringify({
      zh: "Paxi 必裝前置基礎函式庫（純客戶端）",
      en: "Required core library dependency for Paxi (Client)"
    })
  }
];

function cleanSingleLine(text: string, maxLen: number): string {
  return text
    .replace(/[\r\n]+/g, " ")
    .replace(/^["'「『]+|["'」』]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function buildFallbackDescriptions(input: GenerateDescInput, deps: string[]): { zh: string; en: string } {
  const existingZh = (input.existingZh || "").trim();
  const existingEn = (input.existingEn || "").trim();
  const raw = (input.rawDescription || "").trim();
  const cleanName = input.name.trim() || input.filename || "Item";
  const depNoteZh = deps.length > 0 ? `（需搭配 ${deps.slice(0, 2).join("、")}）` : "";
  const depNoteEn = deps.length > 0 ? ` (Requires ${deps.slice(0, 2).join(", ")})` : "";

  const fallbackZh = existingZh
    ? cleanSingleLine(existingZh, 60)
    : raw
      ? cleanSingleLine(`${raw}${depNoteZh}`, 60)
      : input.kind === "resourcepack"
        ? cleanSingleLine(`${cleanName} 伺服器自訂資源包`, 60)
        : cleanSingleLine(`${cleanName} 鐵路伺服器擴充模組${depNoteZh}`, 60);

  const fallbackEn = existingEn
    ? cleanSingleLine(existingEn, 110)
    : raw
      ? cleanSingleLine(`${raw}${depNoteEn}`, 110)
      : input.kind === "resourcepack"
        ? cleanSingleLine(`${cleanName} server resource pack`, 110)
        : cleanSingleLine(`${cleanName} mod for JustinTse257MTR${depNoteEn}`, 110);

  return { zh: fallbackZh, en: fallbackEn };
}

function extractJsonPair(rawOutput: string): { zh?: string; en?: string } | null {
  const trimmed = rawOutput.trim();
  const candidates: string[] = [trimmed];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) candidates.unshift(fenceMatch[1].trim());
  const braceMatch = trimmed.match(/\{[\s\S]*\}/);
  if (braceMatch) candidates.push(braceMatch[0]);

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        const zh = typeof parsed.zh === "string" ? cleanSingleLine(parsed.zh, 80) : undefined;
        const en = typeof parsed.en === "string" ? cleanSingleLine(parsed.en, 120) : undefined;
        if (zh || en) return { zh, en };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

function extractRawAiText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";
  const obj = result as {
    response?: string;
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  if (typeof obj.response === "string") return obj.response;
  const content = obj.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  }
  return "";
}

async function fetchModrinthSummary(idOrSlug: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${MODRINTH_API}/project/${encodeURIComponent(idOrSlug)}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" }
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { description?: string };
    return typeof data.description === "string" ? data.description.trim() : undefined;
  } catch {
    return undefined;
  }
}

export async function generateBilingualDescription(
  env: Env,
  input: GenerateDescInput
): Promise<GenerateDescResult> {
  let rawDescription = (input.rawDescription || "").trim();
  let requiredDependencies = Array.isArray(input.requiredDependencies) ? [...input.requiredDependencies] : [];

  const fetches: Promise<void>[] = [];
  if (!rawDescription && input.modrinthProjectId) {
    fetches.push(
      fetchModrinthSummary(input.modrinthProjectId).then((desc) => {
        if (desc) rawDescription = desc;
      })
    );
  }
  if (requiredDependencies.length === 0 && input.modrinthProjectId) {
    fetches.push(
      fetchModrinthRequiredDependencies(input.modrinthProjectId, input.modrinthVersionId, input.kind).then((deps) => {
        requiredDependencies = deps;
      })
    );
  }
  if (fetches.length > 0) {
    await Promise.all(fetches);
  }

  const fallback = buildFallbackDescriptions({ ...input, rawDescription }, requiredDependencies);

  if (!env.AI || typeof env.AI.run !== "function") {
    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      requiredDependencies,
      fallbackReason: "AI 服務尚未啟用，已提供預設簡介供微調 / AI service not bound; fallback summary provided."
    };
  }

  const systemPrompt = [
    "這是 JustinTse257MTR（Minecraft 1.19.4 Fabric + MTR 3.2.2 鐵路伺服器）。",
    "請從玩家視角，以 1 句精簡港式繁體中文（約 25 字內、自然香港用語、嚴禁簡體字）與 1 句精簡 English（約 15 字內），說明該項目於本服中的實際用途。",
    "- 語氣須緊貼範例：直截了當、簡潔準確、零廢話。",
    "- 若項目屬於前置函式庫／API，請明確標示其前置角色（例如「某某模組必裝前置函式庫」）。",
    "- 若下方提供必要前置清單（例如 Minecraft Transit Railway、Architectury API、YUNG's API），請視需要簡短註明（無須提及 Fabric API）。",
    "- 若管理員已先手填了繁體中文或英文草稿，請優先尊重並參考已填文字的語意，協助潤飾並補齊另一種語言。",
    "- Avoid raw technical jargon like .pw.toml, packwiz, unsup, or file paths.",
    "Return ONLY valid JSON with exactly two string keys: {\"zh\": \"...\", \"en\": \"...\"}. No markdown or extra text."
  ].join("\n");

  const existingZh = (input.existingZh || "").trim();
  const existingEn = (input.existingEn || "").trim();

  const userPrompt = [
    `Server Context: JustinTse257MTR (Minecraft 1.19.4 Fabric + MTR 3.2.2 transit & railway server)`,
    `Type: ${input.kind === "resourcepack" ? "Minecraft Resource Pack" : "Minecraft Fabric Mod"}`,
    `Name: ${input.name}`,
    input.filename ? `Filename: ${input.filename}` : "",
    requiredDependencies.length > 0 ? `Required Dependencies (excluding Fabric API): ${requiredDependencies.join(", ")}` : "",
    rawDescription ? `Modrinth/Original Description: ${rawDescription.slice(0, 400)}` : "",
    existingZh ? `Admin Draft (Traditional Chinese — prioritize & polish): ${existingZh.slice(0, 200)}` : "",
    existingEn ? `Admin Draft (English — prioritize & polish): ${existingEn.slice(0, 200)}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  const messages = [
    { role: "system", content: systemPrompt },
    ...FEW_SHOT_MESSAGES,
    { role: "user", content: userPrompt }
  ];

  const aiRunner = env.AI as unknown as {
    run: (model: string, payload: Record<string, unknown>) => Promise<unknown>;
  };

  let lastErrorMsg = "";
  for (const model of AI_MODEL_CHAIN) {
    try {
      const result = await aiRunner.run(model, {
        messages,
        max_tokens: 180,
        temperature: 0.2
      });
      const rawText = extractRawAiText(result);
      const pair = extractJsonPair(rawText);
      if (pair && (pair.zh || pair.en)) {
        return {
          usedAi: true,
          zh: pair.zh || fallback.zh,
          en: pair.en || fallback.en,
          requiredDependencies,
          modelUsed: model
        };
      }
      lastErrorMsg = `Unparseable output from ${model}`;
    } catch (err) {
      lastErrorMsg = err instanceof Error ? err.message : "Workers AI error";
    }
  }

  return {
    usedAi: false,
    zh: fallback.zh,
    en: fallback.en,
    requiredDependencies,
    fallbackReason: lastErrorMsg
      ? `AI 服務暫時不可用，已改用預設簡介 (${lastErrorMsg.slice(0, 80)})`
      : "AI 回應格式未能解析，已套用預設簡介 / AI output could not be parsed; fallback used."
  };
}

export interface BackfillMissingDescriptionsResult {
  processed: number;
  skipped: number;
  failed: number;
  remaining: number;
  items: Array<{
    path: string;
    name: string;
    kind: "mod" | "resourcepack";
    status: "generated" | "skipped" | "failed";
    zh?: string;
    en?: string;
    modelUsed?: string;
    reason?: string;
  }>;
}

/**
 * One-click backfill for pack items completely missing KV bilingual descriptions.
 * Strictly NEVER overwrites any existing `manual` OR existing `ai` KV description.
 * By default skips mods that already have BUILTIN_MOD_DESCRIPTIONS unless `includeBuiltin: true`.
 */
export async function backfillMissingDescriptions(
  env: Env,
  options?: { limit?: number; includeBuiltin?: boolean }
): Promise<BackfillMissingDescriptionsResult> {
  const limit = Math.min(20, Math.max(1, Math.floor(Number(options?.limit) || 10)));
  const includeBuiltin = Boolean(options?.includeBuiltin);

  const [inventory, customMap] = await Promise.all([
    getPackInventory(env, false),
    getCustomDescriptions(env.PORTAL_KV)
  ]);

  type Candidate = {
    path: string;
    name: string;
    filename: string;
    kind: "mod" | "resourcepack";
    modrinthProjectId?: string;
    modrinthVersionId?: string;
    slug?: string;
  };

  const allItems: Candidate[] = [
    ...inventory.mods.map((m) => ({
      path: m.path,
      name: m.name,
      filename: m.filename,
      kind: "mod" as const,
      modrinthProjectId: m.modrinthProjectId,
      modrinthVersionId: m.modrinthVersionId,
      slug: m.slug
    })),
    ...inventory.resourcePacks.map((rp) => ({
      path: rp.path,
      name: rp.name,
      filename: rp.filename,
      kind: "resourcepack" as const,
      modrinthProjectId: rp.modrinthProjectId,
      modrinthVersionId: rp.modrinthVersionId
    }))
  ];

  const missingCandidates: Candidate[] = [];
  let skipped = 0;

  for (const item of allItems) {
    const existing = customMap[item.path];
    // Never overwrite manual OR existing ai KV entries (any entry already stored in KV with zh or en)
    if (existing && (existing.zh?.trim() || existing.en?.trim())) {
      skipped += 1;
      continue;
    }
    if (!includeBuiltin && item.kind === "mod" && item.slug && BUILTIN_MOD_DESCRIPTIONS[item.slug]) {
      skipped += 1;
      continue;
    }
    missingCandidates.push(item);
  }

  const batch = missingCandidates.slice(0, limit);
  const remaining = Math.max(0, missingCandidates.length - batch.length);

  let processed = 0;
  let failed = 0;
  const items: BackfillMissingDescriptionsResult["items"] = [];
  const generatedBatch: Array<{
    item: Candidate;
    zh: string;
    en: string;
    modelUsed?: string;
  }> = [];

  for (const item of batch) {
    try {
      const gen = await generateBilingualDescription(env, {
        name: item.name,
        filename: item.filename,
        kind: item.kind,
        modrinthProjectId: item.modrinthProjectId,
        modrinthVersionId: item.modrinthVersionId
      });
      if (!gen.usedAi) {
        failed += 1;
        items.push({
          path: item.path,
          name: item.name,
          kind: item.kind,
          status: "failed",
          reason: gen.fallbackReason || "AI unavailable"
        });
        continue;
      }
      generatedBatch.push({
        item,
        zh: gen.zh,
        en: gen.en,
        modelUsed: gen.modelUsed
      });
    } catch (err) {
      failed += 1;
      items.push({
        path: item.path,
        name: item.name,
        kind: item.kind,
        status: "failed",
        reason: err instanceof Error ? err.message : "Unexpected error"
      });
    }
  }

  if (generatedBatch.length > 0) {
    const batchRes = await batchSetCustomDescriptions(
      env.PORTAL_KV,
      generatedBatch.map((g) => ({ path: g.item.path, zh: g.zh, en: g.en })),
      { source: "ai", onlyIfMissing: true }
    );
    for (let i = 0; i < generatedBatch.length; i += 1) {
      const g = generatedBatch[i];
      const r = batchRes.results[i];
      if (!r || r.status === "invalid") {
        failed += 1;
        items.push({
          path: g.item.path,
          name: g.item.name,
          kind: g.item.kind,
          status: "failed",
          reason: r?.error || "Invalid item path"
        });
      } else if (r.status === "skipped") {
        skipped += 1;
        items.push({
          path: g.item.path,
          name: g.item.name,
          kind: g.item.kind,
          status: "skipped",
          reason: "Already has KV description"
        });
      } else {
        processed += 1;
        items.push({
          path: g.item.path,
          name: g.item.name,
          kind: g.item.kind,
          status: "generated",
          zh: g.zh,
          en: g.en,
          modelUsed: g.modelUsed
        });
      }
    }
  }

  return { processed, skipped, failed, remaining, items };
}

function slugifyName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._\-\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractModrinthRef(url: string): { slug?: string; versionId?: string } {
  const m = url.match(/modrinth\.com\/(?:mod|resourcepack|plugin|datapack|shader)\/([^/?#]+)(?:\/version\/([^/?#]+))?/i);
  if (!m) return {};
  return {
    slug: decodeURIComponent(m[1]),
    versionId: m[2] ? decodeURIComponent(m[2]) : undefined
  };
}

/**
 * Asynchronously generates & stores bilingual descriptions for newly added mods/resource packs
 * after a batch_sync workflow is dispatched. Merges all generated descriptions into a single
 * KV PUT against `pack:descriptions:v1`, never overwrites manual admin descriptions, and
 * degrades silently if env.AI is unbound.
 */
export async function autoGenerateDescriptionsForBatch(env: Env, operations: BatchOperation[]): Promise<void> {
  if (!env.AI || typeof env.AI.run !== "function") return;

  const entriesToSave: Array<{ path: string; zh: string; en: string }> = [];

  for (const op of operations) {
    let targetPath: string | undefined;
    let kind: "mod" | "resourcepack" = "mod";
    let name = "";
    let modrinthSlug: string | undefined;
    let modrinthVersionId: string | undefined;

    if (op.op === "modrinth_add") {
      const folder = op.meta_folder || "mods";
      kind = folder === "mods" ? "mod" : "resourcepack";
      const ref = extractModrinthRef(op.url);
      modrinthSlug = ref.slug;
      modrinthVersionId = ref.versionId;
      name = op.name || modrinthSlug || "Mod";
      const slug = modrinthSlug || slugifyName(name);
      if (slug) targetPath = `${folder}/${slug}.pw.toml`;
    } else if (op.op === "url_add_rp_auto" || op.op === "url_add_rp_optional") {
      kind = "resourcepack";
      const folder = op.op === "url_add_rp_auto" ? "config/paxi/resourcepacks" : "resourcepacks";
      name = op.name || "Resource Pack";
      const slug = slugifyName(name);
      if (slug) targetPath = `${folder}/${slug}.pw.toml`;
    } else if (op.op === "url_add_mod" || op.op === "curseforge_add") {
      kind = "mod";
      name = op.name || "Mod";
      const slug = slugifyName(name);
      if (slug) targetPath = `mods/${slug}.pw.toml`;
    } else {
      continue;
    }

    if (!targetPath) continue;
    try {
      const generated = await generateBilingualDescription(env, {
        name,
        kind,
        modrinthProjectId: modrinthSlug,
        modrinthVersionId
      });
      if (generated.usedAi) {
        entriesToSave.push({ path: targetPath, zh: generated.zh, en: generated.en });
      }
    } catch {
      // Background task must never fail the batch_sync response
    }
  }

  if (entriesToSave.length > 0) {
    try {
      await batchSetCustomDescriptions(env.PORTAL_KV, entriesToSave, {
        source: "ai",
        onlyIfMissing: true
      });
    } catch {
      // Background task must never fail the batch_sync response
    }
  }
}

export type SiteContentTranslateKind = "announcement" | "faq" | "rule";
export type SiteContentTranslateDirection = "zh_to_en" | "en_to_zh";

export interface SiteContentTranslateInput {
  kind: SiteContentTranslateKind;
  direction: SiteContentTranslateDirection;
  text?: string;
  title?: string;
  body?: string;
  tags?: string[];
}

export interface SiteContentTranslateResult {
  ok: boolean;
  usedAi: boolean;
  text?: string;
  title?: string;
  body?: string;
  tags?: string[];
  modelUsed?: string;
  error?: string;
}

function cleanMultiLine(text: string, maxLen: number): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^\s+|\s+$/g, "")
    .slice(0, maxLen);
}

function cleanTagList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = cleanSingleLine(item, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

function extractTranslatedJson(
  rawOutput: string,
  kind: SiteContentTranslateKind
): { text?: string; title?: string; body?: string; tags?: string[] } | null {
  const trimmed = rawOutput.trim();
  const candidates: string[] = [trimmed];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) candidates.unshift(fenceMatch[1].trim());
  const braceMatch = trimmed.match(/\{[\s\S]*\}/);
  if (braceMatch) candidates.push(braceMatch[0]);

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") continue;
      if (kind === "announcement") {
        const text = typeof parsed.text === "string" ? cleanSingleLine(parsed.text, 300) : "";
        if (text) return { text };
      } else {
        const title = typeof parsed.title === "string" ? cleanSingleLine(parsed.title, 200) : "";
        const body = typeof parsed.body === "string" ? cleanMultiLine(parsed.body, 2000) : "";
        const tags = cleanTagList(parsed.tags);
        if (title || body || tags.length > 0) {
          return { title, body, ...(tags.length > 0 ? { tags } : {}) };
        }
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Translates a single site content entry (announcement, FAQ, or server rule) between
 * Hong Kong Traditional Chinese and English via Workers AI (AI_MODEL_CHAIN).
 */
export async function translateSiteContent(
  env: Env,
  input: SiteContentTranslateInput
): Promise<SiteContentTranslateResult> {
  const kind = input.kind;
  const direction = input.direction;
  const toEnglish = direction === "zh_to_en";

  const srcText = cleanSingleLine(String(input.text || ""), 300);
  const srcTitle = cleanSingleLine(String(input.title || ""), 200);
  const srcBody = cleanMultiLine(String(input.body || ""), 2000);
  const srcTags = kind === "faq" ? cleanTagList(input.tags) : [];

  if (kind === "announcement" && !srcText) {
    return {
      ok: false,
      usedAi: false,
      error: "請先輸入要翻譯的公告內容 / Please enter announcement text to translate."
    };
  }
  if ((kind === "faq" || kind === "rule") && !srcTitle && !srcBody && srcTags.length === 0) {
    return {
      ok: false,
      usedAi: false,
      error: "請先輸入標題、內文或標籤再進行翻譯 / Please enter a title, body, or tags to translate."
    };
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return {
      ok: false,
      usedAi: false,
      error: "AI 翻譯服務尚未啟用，請手動輸入 / AI translation service is not bound."
    };
  }

  const targetLangDesc = toEnglish
    ? "clear, natural English for Minecraft players"
    : "自然流暢的香港繁體中文（嚴禁簡體字）";

  const includeTags = kind === "faq" && srcTags.length > 0;
  const schemaDesc =
    kind === "announcement"
      ? 'Return ONLY valid JSON with a single key: {"text": "..."}.'
      : includeTags
        ? 'Return ONLY valid JSON with exactly three keys: {"title": "...", "body": "...", "tags": ["..."]}. Preserve line breaks (\\n) and numbered lists in "body". Translate each tag concisely using standard Minecraft/MTR terminology (keep same order and count, up to 8 tags). If a text field is empty, return an empty string for that key.'
        : 'Return ONLY valid JSON with exactly two keys: {"title": "...", "body": "..."}. Preserve line breaks (\\n) and numbered lists in "body". If an input field is empty, return an empty string for that key.';

  const systemPrompt = [
    "You are a bilingual translator for JustinTse257MTR (Minecraft 1.19.4 Fabric + MTR 3.2.2 railway server portal).",
    `Translate the provided ${kind} faithfully into ${targetLangDesc}.`,
    "- Keep Minecraft / MTR terms accurate (e.g., Resource Packs / 資源包, Launcher / 啟動器, Fabric, MTR, Saves / 存檔, Updates / 更新, Performance / 效能, RAM, Install / 安裝, Devices / 裝置, Feedback Board / 建議板, Account / 帳號).",
    "- Do not add commentary, markdown fences, or extra keys.",
    schemaDesc
  ].join("\n");

  const userPrompt =
    kind === "announcement"
      ? `Announcement (${toEnglish ? "ZH -> EN" : "EN -> ZH"}):\n${srcText}`
      : [
          `Type: ${kind === "faq" ? "FAQ (Question & Answer)" : "Server Rule (Title & Details)"}`,
          `Direction: ${toEnglish ? "Traditional Chinese -> English" : "English -> Traditional Chinese"}`,
          `Title/Question: ${srcTitle}`,
          `Body/Answer:\n${srcBody}`,
          ...(includeTags ? [`Tags: ${JSON.stringify(srcTags)}`] : [])
        ].join("\n");

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];

  const aiRunner = env.AI as unknown as {
    run: (model: string, payload: Record<string, unknown>) => Promise<unknown>;
  };

  let lastErrorMsg = "";
  for (const model of AI_MODEL_CHAIN) {
    try {
      const result = await aiRunner.run(model, {
        messages,
        max_tokens: kind === "announcement" ? 200 : 900,
        temperature: 0.2
      });
      const rawText = extractRawAiText(result);
      const parsed = extractTranslatedJson(rawText, kind);
      if (parsed) {
        return {
          ok: true,
          usedAi: true,
          ...parsed,
          modelUsed: model
        };
      }
      lastErrorMsg = `Unparseable output from ${model}`;
    } catch (err) {
      lastErrorMsg = err instanceof Error ? err.message : "Workers AI error";
    }
  }

  return {
    ok: false,
    usedAi: false,
    error: lastErrorMsg
      ? `AI 翻譯暫時不可用（${lastErrorMsg.slice(0, 80)}） / AI translation unavailable.`
      : "AI 翻譯結果無法解析，請稍後再試 / Could not parse AI translation output."
  };
}

