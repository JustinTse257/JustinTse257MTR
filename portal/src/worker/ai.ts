import type { BatchOperation } from "../shared/types";
import { setCustomDescription } from "./kv";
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
}

export interface GenerateDescResult {
  usedAi: boolean;
  zh: string;
  en: string;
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

function buildFallbackDescriptions(input: GenerateDescInput): { zh: string; en: string } {
  const raw = (input.rawDescription || "").trim();
  const cleanName = input.name.trim() || input.filename || "Item";
  if (raw) {
    const shortEn = cleanSingleLine(raw, 110);
    return {
      zh: cleanSingleLine(raw, 60),
      en: shortEn
    };
  }
  if (input.kind === "resourcepack") {
    return {
      zh: cleanSingleLine(`${cleanName} 伺服器自訂資源包`, 60),
      en: cleanSingleLine(`${cleanName} server resource pack`, 110)
    };
  }
  return {
    zh: cleanSingleLine(`${cleanName} Minecraft 1.19.4 Fabric 模組`, 60),
    en: cleanSingleLine(`${cleanName} mod for Minecraft 1.19.4 Fabric`, 110)
  };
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
  if (!rawDescription && input.modrinthProjectId) {
    rawDescription = (await fetchModrinthSummary(input.modrinthProjectId)) || "";
  }

  const fallback = buildFallbackDescriptions({ ...input, rawDescription });

  if (!env.AI || typeof env.AI.run !== "function") {
    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      fallbackReason: "Workers AI 未綁定，已使用預設簡介降級 / Workers AI binding not configured; used fallback."
    };
  }

  const systemPrompt = [
    "You summarize Minecraft 1.19.4 Fabric (MTR 3.2.2 transit server) mods and resource packs.",
    "Return ONLY valid JSON with two keys: \"zh\" and \"en\". No markdown, no extra commentary.",
    "- \"zh\": Concise Traditional Chinese (Hong Kong/Taiwan style, NEVER Simplified Chinese), 1 short sentence, <= 25 characters.",
    "- \"en\": Concise English, 1 short phrase/sentence, <= 15 words."
  ].join("\n");

  const userPrompt = [
    `Type: ${input.kind === "resourcepack" ? "Minecraft Resource Pack" : "Minecraft Fabric Mod"}`,
    `Name: ${input.name}`,
    input.filename ? `Filename: ${input.filename}` : "",
    rawDescription ? `Original description: ${rawDescription.slice(0, 400)}` : ""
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
      max_tokens: 160,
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
        en: pair.en || fallback.en
      };
    }

    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      fallbackReason: "AI 回應格式未能解析，已安全降級 / AI output could not be parsed; used fallback."
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Workers AI error";
    return {
      usedAi: false,
      zh: fallback.zh,
      en: fallback.en,
      fallbackReason: `Workers AI 暫時不可用，已安全降級 (${msg.slice(0, 80)})`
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

function extractModrinthSlug(url: string): string | undefined {
  const m = url.match(/modrinth\.com\/(?:mod|resourcepack|plugin|datapack|shader)\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]) : undefined;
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

    if (op.op === "modrinth_add") {
      const folder = op.meta_folder || "mods";
      kind = folder === "mods" ? "mod" : "resourcepack";
      modrinthSlug = extractModrinthSlug(op.url);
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
        modrinthProjectId: modrinthSlug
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
