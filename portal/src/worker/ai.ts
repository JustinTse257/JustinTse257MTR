import type { BatchOperation } from "../shared/types";
import { setCustomDescription } from "./kv";
import { fetchModrinthRequiredDependencies } from "./modrinth";
import type { Env } from "./types";

const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";
const MODRINTH_API = "https://api.modrinth.com/v2";
const USER_AGENT = "JustinTse257MTR-Portal/1.0";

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
  fallbackReason?: string;
}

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
    "請從玩家視角，以 1 句精簡繁體中文（約 25 字內、香港／台灣自然用語、嚴禁簡體字）與 1 句精簡 English（約 15 字內），說明該項目於本服中的實際用途。",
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

  try {
    const result = (await (env.AI as unknown as {
      run: (model: string, payload: Record<string, unknown>) => Promise<unknown>;
    }).run(AI_MODEL, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      max_tokens: 180,
      temperature: 0.2
    })) as { response?: string; choices?: Array<{ message?: { content?: string } }> } | string;

    let rawText = "";
    if (typeof result === "string") {
      rawText = result;
    } else if (result && typeof result === "object") {
      if (typeof result.response === "string") {
        rawText = result.response;
      } else if (Array.isArray(result.choices) && typeof result.choices[0]?.message?.content === "string") {
        rawText = result.choices[0].message.content;
      }
    }

    const pair = extractJsonPair(rawText);
    if (pair && (pair.zh || pair.en)) {
      return {
        usedAi: true,
        zh: pair.zh || fallback.zh,
        en: pair.en || fallback.en,
        requiredDependencies
      };
    }

    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      requiredDependencies,
      fallbackReason: "AI 回應格式未能解析，已套用預設簡介 / AI output could not be parsed; fallback used."
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Workers AI error";
    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      requiredDependencies,
      fallbackReason: `AI 服務暫時不可用，已改用預設簡介 (${msg.slice(0, 80)})`
    };
  }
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
 * after a batch_sync workflow is dispatched. Never overwrites manual admin descriptions and
 * degrades silently if env.AI is unbound.
 */
export async function autoGenerateDescriptionsForBatch(env: Env, operations: BatchOperation[]): Promise<void> {
  if (!env.AI || typeof env.AI.run !== "function") return;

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
        await setCustomDescription(env.PORTAL_KV, targetPath, generated.zh, generated.en, {
          source: "ai",
          onlyIfNotManual: true
        });
      }
    } catch {
      // Background task must never fail the batch_sync response
    }
  }
}
