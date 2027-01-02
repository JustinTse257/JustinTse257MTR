import type {
  AternosTodoItem,
  BatchOperation,
  PackInventory,
  PackModItem,
  PackResourcePackItem,
  SuggestionItem,
  SuggestionStatus,
  SuggestionType
} from "../shared/types";
import { getCustomDescriptions, putKvWithTtl } from "./kv";
import { detectMtr3Locked } from "./modrinth";
import type { Env } from "./types";

const GH_API = "https://api.github.com";
const MODRINTH_API = "https://api.modrinth.com/v2";
const USER_AGENT = "JustinTse257MTR-Portal/1.0";
const PACK_CACHE_KEY = "cache:pack_inventory:v3";
const SUGGESTIONS_CACHE_KEY = "cache:suggestions:v1";
const MR_DESC_CACHE_KEY = "cache:modrinth_descriptions:v1";

export const BUILTIN_MOD_DESCRIPTIONS: Record<string, { zh: string; en: string }> = {
  "minecraft-transit-railway": {
    zh: "核心鐵路與大眾運輸系統模組（鎖定 MTR 3.2.2）",
    en: "Core transit & railway simulation mod (locked to MTR 3.2.2)"
  },
  "mtr-ante": {
    zh: "進階列車模型、OBJ 導入與客製化鐵路擴充（ANTE）",
    en: "Advanced train models, OBJ import & railway expansion (ANTE)"
  },
  "fangsu-mtr-addon": {
    zh: "方速 MTR 擴充，提供現代車站物件與月台設備",
    en: "FangSu MTR addon with modern station props & platform equipment"
  },
  jcm: {
    zh: "港鐵風格顯示屏、閘機、車站廣播與裝飾元件",
    en: "HK-style PIDS displays, ticket barriers, announcements & decor"
  },
  "station-decoration": {
    zh: "額外車站建築裝飾、指示牌與地鐵細節方塊",
    en: "Extra station building decor, signage & subway detail blocks"
  },
  "the-tube": {
    zh: "倫敦地鐵風格列車、月台標示與地下鐵建築組件",
    en: "London Underground trains, roundels & tube station blocks"
  },
  "reality-city-construction": {
    zh: "現代城市道路、交通燈、標線與市政建築方塊",
    en: "Realistic city roads, traffic signals, markings & urban blocks"
  },
  "slideshow-fabric": {
    zh: "於遊戲內投射自訂圖片與車站告示板幻燈片",
    en: "In-game custom image projector & slideshow display boards"
  },
  "sound-physics-remastered": {
    zh: "真實車站與隧道空間迴音、混響與隔音物理效果",
    en: "Realistic reverb, echo & acoustic occlusion for stations & tunnels"
  },
  "fabric-api": {
    zh: "Fabric 模組必裝核心基礎函式庫",
    en: "Essential core hooks & library required by Fabric mods"
  },
  "architectury-api": {
    zh: "跨載入器前置 API（MTR 核心必裝依賴）",
    en: "Cross-loader intermediary API required by MTR"
  },
  paxi: {
    zh: "開機自動強制載入伺服器資源包，免手動套用（純客戶端）",
    en: "Auto-loads server resource packs on startup without manual toggling (Client)"
  },
  "yungs-api": {
    zh: "Paxi 必裝前置基礎函式庫（純客戶端）",
    en: "Required core library dependency for Paxi (Client)"
  }
};

function ghHeaders(env: Env, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra
  };
  if (env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }
  return headers;
}

function repoBase(env: Env): string {
  return `${GH_API}/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}`;
}

export function parsePwToml(content: string): {
  name?: string;
  filename?: string;
  side?: "both" | "client" | "server";
  downloadUrl?: string;
  hash?: string;
  hashFormat?: string;
  modrinthProjectId?: string;
  modrinthVersionId?: string;
  optional?: boolean;
  optionalDefault?: boolean;
  optionalDescription?: string;
} {
  const pick = (key: string, scope = content): string | undefined => {
    const m = scope.match(new RegExp(`^${key}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`, "m"));
    if (!m) return undefined;
    try {
      return JSON.parse(`"${m[1]}"`) as string;
    } catch {
      return m[1];
    }
  };
  const sideRaw = pick("side");
  const side = sideRaw === "client" || sideRaw === "server" || sideRaw === "both" ? sideRaw : "both";

  // Extract [download] section if present so hash & hash-format are read cleanly
  const dlBlockMatch = content.match(/(?:^|\n)\[download\]\s*\n([\s\S]*?)(?=\n\[[^\]]+\]|\s*$)/);
  const dlScope = dlBlockMatch ? dlBlockMatch[1] : content;

  // Extract [option] section if present
  let optional = false;
  let optionalDefault: boolean | undefined;
  let optionalDescription: string | undefined;
  const optBlockMatch = content.match(/(?:^|\n)\[option\]\s*\n([\s\S]*?)(?=\n\[[^\]]+\]|\s*$)/);
  if (optBlockMatch) {
    const block = optBlockMatch[1];
    const optVal = block.match(/^\s*optional\s*=\s*(true|false)\b/m);
    const defVal = block.match(/^\s*default\s*=\s*(true|false)\b/m);
    if (optVal) optional = optVal[1] === "true";
    if (defVal) optionalDefault = defVal[1] === "true";
    optionalDescription = pick("description", block);
  }

  return {
    name: pick("name"),
    filename: pick("filename"),
    side,
    downloadUrl: pick("url", dlScope) || pick("url"),
    hash: pick("hash", dlScope),
    hashFormat: pick("hash-format", dlScope),
    modrinthProjectId: pick("mod-id"),
    modrinthVersionId: pick("version"),
    optional,
    optionalDefault,
    optionalDescription
  };
}

export function extractVersionFromFilename(filename: string, slug = ""): string {
  let s = filename.replace(/\.(jar|zip)$/i, "").trim();
  const isMtr3Tagged = /^\[MTR3\]/i.test(s);
  s = s.replace(/^\[[^\]]+\]\s*/, "");

  // Strip known slug prefix first
  if (slug) {
    s = s.replace(new RegExp(`^${slug.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}[-_]?`, "i"), "");
  }

  // Strip trailing noisy build timestamps / snapshot-fix suffixes
  s = s.replace(/[-_](?:build|SNAPSHOT)[A-Za-z0-9._-]*$/i, "");
  // Strip trailing +1.19.4 / -fabric / +fabric.1.19.4 etc.
  s = s.replace(/[+_-](?:mc)?1\.19(?:\.\d+)?(?:[-_+.]fabric)?$/i, "");
  s = s.replace(/[-_+]fabric$/i, "");

  // Remove embedded MC version & loader tokens (e.g. -fabric-1.19.4- or -mc1.19.4-FABRIC-)
  s = s.replace(/(?:^|[-_+])(?:fabric|forge|neoforge|quilt)(?=$|[-_+])/gi, "-");
  s = s.replace(/(?:^|[-_+])(?:mc)?1\.19(?:\.\d+)?(?=$|[-_+])/gi, "-");
  // For MTR addons like MTR-MSD-Addon-...-3.2.2-1.3.4-enhancement-1, strip intermediate MTR core 3.2.2 if another semver follows
  s = s.replace(/(?:^|[-_+])3\.2\.2(?=[-_+]\d+\.\d+)/, "-");
  s = s.replace(/-+/g, "-").replace(/^[-_+]+|[-_+]+$/g, "");

  // Extract from the first semver-like token (e.g. 3.2.2-hotfix-1, 1.0.0-unofficial-7, 2.1.2-hotfix2)
  const verMatch = s.match(/v?(\d+\.\d+(?:\.\d+)?(?:[-_.](?:hotfix|unofficial|enhancement|beta|alpha|rc|pre|fix)[-_.]?\d*)*)/i);
  const core = verMatch ? verMatch[1].replace(/[-_.]+$/, "") : s;
  if (!core) return filename.replace(/\.(jar|zip)$/i, "");
  return isMtr3Tagged && !core.toUpperCase().startsWith("MTR3") ? `MTR3 ${core}` : core;
}

async function fetchRawFile(env: Env, path: string): Promise<string> {
  const encoded = path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  const res = await fetch(`${repoBase(env)}/contents/${encoded}?ref=${encodeURIComponent(env.GITHUB_BRANCH || "main")}`, {
    headers: ghHeaders(env, { Accept: "application/vnd.github.raw+json" })
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${path} (${res.status})`);
  }
  return res.text();
}

async function fetchModrinthDescriptions(env: Env, projectIds: string[]): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(projectIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  let cachedMap: Record<string, string> = {};
  const rawCached = await env.PORTAL_KV.get(MR_DESC_CACHE_KEY);
  if (rawCached) {
    try {
      const parsed = JSON.parse(rawCached);
      if (parsed && typeof parsed === "object") cachedMap = parsed as Record<string, string>;
    } catch {
      cachedMap = {};
    }
  }

  const missing = uniqueIds.filter((id) => !cachedMap[id]);
  if (missing.length > 0) {
    try {
      const idsParam = encodeURIComponent(JSON.stringify(missing));
      const res = await fetch(`${MODRINTH_API}/projects?ids=${idsParam}`, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" }
      });
      if (res.ok) {
        const projects = (await res.json()) as Array<{ id?: string; description?: string }>;
        let updated = false;
        for (const proj of projects) {
          if (proj?.id && typeof proj.description === "string" && proj.description.trim()) {
            cachedMap[proj.id] = proj.description.trim().slice(0, 200);
            updated = true;
          }
        }
        if (updated) {
          await putKvWithTtl(env.PORTAL_KV, MR_DESC_CACHE_KEY, JSON.stringify(cachedMap), 3600);
        }
      }
    } catch {
      // Non-fatal: fallback gracefully without Modrinth descriptions
    }
  }

  return cachedMap;
}

function applyDescriptions(
  inventory: PackInventory,
  customMap: Record<string, { zh?: string; en?: string }>,
  mrDescMap: Record<string, string>
): PackInventory {
  return {
    ...inventory,
    mods: inventory.mods.map((m) => {
      const custom = customMap[m.path];
      const builtin = BUILTIN_MOD_DESCRIPTIONS[m.slug];
      const mrDesc = m.modrinthProjectId ? mrDescMap[m.modrinthProjectId] : undefined;
      return {
        ...m,
        descriptionZh: custom?.zh || builtin?.zh || mrDesc || m.descriptionZh,
        descriptionEn: custom?.en || builtin?.en || mrDesc || m.descriptionEn
      };
    }),
    resourcePacks: inventory.resourcePacks.map((rp) => {
      const custom = customMap[rp.path];
      const mrDesc = rp.modrinthProjectId ? mrDescMap[rp.modrinthProjectId] : undefined;
      return {
        ...rp,
        descriptionZh: custom?.zh || mrDesc || rp.descriptionZh,
        descriptionEn: custom?.en || mrDesc || rp.descriptionEn
      };
    })
  };
}

type GqlTreeEntry = {
  name: string;
  type: string;
  object?: { text?: string | null } | null;
};

type GqlPackResponse = {
  data?: {
    repository?: {
      mods?: { entries?: GqlTreeEntry[] } | null;
      rpAuto?: { entries?: GqlTreeEntry[] } | null;
      rpOpt?: { entries?: GqlTreeEntry[] } | null;
    } | null;
  };
  errors?: Array<{ message: string }>;
};

export async function getPackInventory(env: Env, forceRefresh = false): Promise<PackInventory> {
  const customDescriptions = await getCustomDescriptions(env.PORTAL_KV);

  if (!forceRefresh) {
    const cached = await env.PORTAL_KV.get(PACK_CACHE_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as PackInventory;
        return applyDescriptions({ ...parsed, cached: true }, customDescriptions, {});
      } catch {
        // ignore broken cache
      }
    }
  }

  const branch = env.GITHUB_BRANCH || "main";
  const query = `
    query PackInventory($owner: String!, $repo: String!, $modsExpr: String!, $rpAutoExpr: String!, $rpOptExpr: String!) {
      repository(owner: $owner, name: $repo) {
        mods: object(expression: $modsExpr) {
          ... on Tree { entries { name type object { ... on Blob { text } } } }
        }
        rpAuto: object(expression: $rpAutoExpr) {
          ... on Tree { entries { name type object { ... on Blob { text } } } }
        }
        rpOpt: object(expression: $rpOptExpr) {
          ... on Tree { entries { name type object { ... on Blob { text } } } }
        }
      }
    }
  `;

  let modEntries: GqlTreeEntry[] = [];
  let rpAutoEntries: GqlTreeEntry[] = [];
  let rpOptEntries: GqlTreeEntry[] = [];

  let gqlSucceeded = false;
  let gqlFailureReason = "";
  try {
    const gqlRes = await fetch(`${GH_API}/graphql`, {
      method: "POST",
      headers: ghHeaders(env, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        query,
        variables: {
          owner: env.GITHUB_OWNER,
          repo: env.GITHUB_REPO,
          modsExpr: `${branch}:mods`,
          rpAutoExpr: `${branch}:config/paxi/resourcepacks`,
          rpOptExpr: `${branch}:resourcepacks`
        }
      })
    });
    if (gqlRes.ok) {
      const gqlData = (await gqlRes.json()) as GqlPackResponse;
      if (!gqlData.errors?.length) {
        const repo = gqlData.data?.repository;
        modEntries = (repo?.mods?.entries || [])
          .filter((e) => e.type === "blob" && e.name.endsWith(".pw.toml"))
          .sort((a, b) => a.name.localeCompare(b.name));
        rpAutoEntries = (repo?.rpAuto?.entries || [])
          .filter((e) => e.type === "blob" && e.name !== ".gitkeep")
          .sort((a, b) => a.name.localeCompare(b.name));
        rpOptEntries = (repo?.rpOpt?.entries || [])
          .filter((e) => e.type === "blob" && e.name !== ".gitkeep")
          .sort((a, b) => a.name.localeCompare(b.name));
        gqlSucceeded = true;
      } else {
        gqlFailureReason = `GitHub GraphQL error: ${gqlData.errors[0].message}`;
      }
    } else {
      gqlFailureReason = `GitHub GraphQL API failed (${gqlRes.status})`;
    }
  } catch (err) {
    gqlFailureReason = err instanceof Error ? err.message : String(err);
  }

  if (!gqlSucceeded) {
    const treeRes = await fetch(`${repoBase(env)}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
      headers: ghHeaders(env)
    });
    if (!treeRes.ok) {
      throw new Error(gqlFailureReason || `GitHub tree API failed (${treeRes.status})`);
    }
    const treeData = (await treeRes.json()) as {
      tree: Array<{ path: string; type: string }>;
    };
    const blobs = (treeData.tree || []).filter((e) => e.type === "blob").map((e) => e.path);
    modEntries = blobs
      .filter((p) => p.startsWith("mods/") && p.endsWith(".pw.toml"))
      .map((p) => ({ name: p.replace(/^mods\//, ""), type: "blob", object: null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    rpAutoEntries = blobs
      .filter((p) => p.startsWith("config/paxi/resourcepacks/") && !p.endsWith("/.gitkeep") && !p.endsWith(".gitkeep"))
      .map((p) => ({ name: p.replace(/^config\/paxi\/resourcepacks\//, ""), type: "blob", object: null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    rpOptEntries = blobs
      .filter((p) => p.startsWith("resourcepacks/") && !p.endsWith("/.gitkeep") && !p.endsWith(".gitkeep"))
      .map((p) => ({ name: p.replace(/^resourcepacks\//, ""), type: "blob", object: null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const mods: PackModItem[] = await Promise.all(
    modEntries.map(async (entry) => {
      const p = `mods/${entry.name}`;
      const slug = entry.name.replace(/\.pw\.toml$/, "");
      const raw = entry.object?.text ?? (await fetchRawFile(env, p));
      const parsed = parsePwToml(raw);
      const filename = parsed.filename || `${slug}.jar`;
      const sourceUrl = parsed.modrinthProjectId
        ? parsed.modrinthVersionId
          ? `https://modrinth.com/mod/${parsed.modrinthProjectId}/version/${parsed.modrinthVersionId}`
          : `https://modrinth.com/mod/${parsed.modrinthProjectId}`
        : parsed.downloadUrl || `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/blob/${branch}/${p}`;
      return {
        path: p,
        slug,
        name: parsed.name || slug,
        filename,
        side: parsed.side || "both",
        downloadUrl: parsed.downloadUrl || "",
        sourceUrl,
        hash: parsed.hash,
        hashFormat: parsed.hashFormat,
        modrinthProjectId: parsed.modrinthProjectId,
        modrinthVersionId: parsed.modrinthVersionId,
        versionLabel: extractVersionFromFilename(filename, slug),
        mtr3Locked: detectMtr3Locked({
          slug,
          name: parsed.name || slug,
          filename,
          versionLabel: extractVersionFromFilename(filename, slug)
        }),
        optional: parsed.side !== "server" && Boolean(parsed.optional),
        optionalDefault: parsed.optionalDefault,
        optionalDescription: parsed.optionalDescription
      };
    })
  );

  mods.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  const buildRpItem = async (
    entry: GqlTreeEntry,
    dir: string,
    mode: "auto" | "optional"
  ): Promise<PackResourcePackItem> => {
    const p = `${dir}/${entry.name}`;
    const baseName = entry.name;
    if (baseName.endsWith(".pw.toml")) {
      const raw = entry.object?.text ?? (await fetchRawFile(env, p));
      const parsed = parsePwToml(raw);
      const slug = baseName.replace(/\.pw\.toml$/, "");
      const sourceUrl = parsed.modrinthProjectId
        ? `https://modrinth.com/resourcepack/${parsed.modrinthProjectId}${
            parsed.modrinthVersionId ? `/version/${parsed.modrinthVersionId}` : ""
          }`
        : parsed.downloadUrl || `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/blob/${branch}/${p}`;
      return {
        path: p,
        name: parsed.name || slug,
        filename: parsed.filename || `${slug}.zip`,
        mode,
        isMetafile: true,
        downloadUrl: parsed.downloadUrl || "",
        sourceUrl,
        hash: parsed.hash,
        hashFormat: parsed.hashFormat,
        modrinthProjectId: parsed.modrinthProjectId,
        modrinthVersionId: parsed.modrinthVersionId,
        optional: Boolean(parsed.optional),
        optionalDefault: parsed.optionalDefault,
        optionalDescription: parsed.optionalDescription
      };
    }
    const rawUrl = `https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/${p}`;
    return {
      path: p,
      name: baseName.replace(/\.zip$/i, ""),
      filename: baseName,
      mode,
      isMetafile: false,
      downloadUrl: rawUrl,
      sourceUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/blob/${branch}/${p}`
    };
  };

  const resourcePacks = [
    ...(await Promise.all(rpAutoEntries.map((e) => buildRpItem(e, "config/paxi/resourcepacks", "auto")))),
    ...(await Promise.all(rpOptEntries.map((e) => buildRpItem(e, "resourcepacks", "optional"))))
  ];
  resourcePacks.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  // Batch fetch Modrinth descriptions only for items lacking built-in descriptions
  const mrIdsNeedingDesc = [
    ...mods.filter((m) => !BUILTIN_MOD_DESCRIPTIONS[m.slug] && m.modrinthProjectId).map((m) => m.modrinthProjectId!),
    ...resourcePacks.filter((rp) => rp.modrinthProjectId).map((rp) => rp.modrinthProjectId!)
  ];
  const mrDescMap = await fetchModrinthDescriptions(env, mrIdsNeedingDesc);

  const baseInventory: PackInventory = applyDescriptions(
    {
      fetchedAt: new Date().toISOString(),
      cached: false,
      mods,
      resourcePacks
    },
    {},
    mrDescMap
  );

  await putKvWithTtl(env.PORTAL_KV, PACK_CACHE_KEY, JSON.stringify(baseInventory), 600);
  return applyDescriptions(baseInventory, customDescriptions, mrDescMap);
}

export async function invalidatePackCache(env: Env): Promise<void> {
  await env.PORTAL_KV.delete(PACK_CACHE_KEY);
}

export async function invalidateSuggestionsCache(env: Env): Promise<void> {
  await env.PORTAL_KV.delete(SUGGESTIONS_CACHE_KEY);
}

interface RawGitHubIssue {
  number: number;
  html_url: string;
  title: string;
  body: string | null;
  state: "open" | "closed";
  comments: number;
  created_at: string;
  updated_at: string;
  labels: Array<{ name: string }>;
  pull_request?: unknown;
}

interface RawGitHubComment {
  id: number;
  body: string | null;
  created_at: string;
}

interface EmbeddedSuggestionMeta {
  type: SuggestionType;
  submitterName: string;
  submitterId: string;
  targetName: string;
  targetUrl?: string;
  modFile?: string;
  currentVersion?: string;
  suggestedSide?: "both" | "client" | "server" | "unknown";
  suggestedOptional?: boolean;
  suggestedRpMode?: "admin" | "auto" | "optional";
  notes?: string;
  attachmentAssetId?: number;
  attachmentAssetName?: string;
  attachmentReleaseTag?: string;
}

const META_REGEX = /<!--\s*portal-meta:(\{[\s\S]*?\})\s*-->/;
const UPVOTE_REGEX = /<!--\s*portal-upvote:([^:\s]+):([^\s>]+)\s*-->/g;
const DECISION_REGEX = /<!--\s*portal-decision:(\{[\s\S]*?\})\s*-->/;

function parseSuggestionIssue(issue: RawGitHubIssue, comments: RawGitHubComment[]): SuggestionItem {
  const labelNames = new Set((issue.labels || []).map((l) => l.name));
  let type: SuggestionType = "mod";
  if (labelNames.has("type:resourcepack")) type = "resourcepack";
  else if (labelNames.has("type:mod-update")) type = "mod-update";

  let status: SuggestionStatus = "pending";
  if (labelNames.has("status:approved")) status = "approved";
  else if (labelNames.has("status:updated")) status = "updated";
  else if (labelNames.has("status:declined")) status = "declined";
  else if (issue.state === "closed") status = "declined";

  const body = issue.body || "";
  let meta: Partial<EmbeddedSuggestionMeta> = {};
  const metaMatch = body.match(META_REGEX);
  if (metaMatch) {
    try {
      meta = JSON.parse(metaMatch[1]) as Partial<EmbeddedSuggestionMeta>;
    } catch {
      meta = {};
    }
  }

  const upvoterIds = new Set<string>();
  const upvoterNames: string[] = [];
  let declineReason: string | undefined;

  for (const c of comments) {
    const cBody = c.body || "";
    let m: RegExpExecArray | null;
    UPVOTE_REGEX.lastIndex = 0;
    while ((m = UPVOTE_REGEX.exec(cBody)) !== null) {
      const uid = m[1];
      const uname = decodeURIComponent(m[2]);
      if (!upvoterIds.has(uid)) {
        upvoterIds.add(uid);
        upvoterNames.push(uname);
      }
    }
    const decMatch = cBody.match(DECISION_REGEX);
    if (decMatch) {
      try {
        const parsed = JSON.parse(decMatch[1]) as { decision?: string; reason?: string };
        if (parsed.reason) {
          declineReason = parsed.reason;
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    issueNumber: issue.number,
    issueUrl: issue.html_url,
    title: issue.title,
    type: meta.type || type,
    status,
    submitterName: meta.submitterName || "Unknown",
    submitterId: meta.submitterId,
    targetName: meta.targetName || issue.title,
    targetUrl: meta.targetUrl,
    modFile: meta.modFile,
    currentVersion: meta.currentVersion,
    suggestedSide: meta.suggestedSide,
    suggestedOptional: meta.suggestedOptional,
    suggestedRpMode: meta.suggestedRpMode,
    notes: meta.notes,
    declineReason: status === "declined" ? declineReason : undefined,
    attachmentAssetId: typeof meta.attachmentAssetId === "number" ? meta.attachmentAssetId : undefined,
    attachmentAssetName: typeof meta.attachmentAssetName === "string" ? meta.attachmentAssetName : undefined,
    attachmentReleaseTag: typeof meta.attachmentReleaseTag === "string" ? meta.attachmentReleaseTag : undefined,
    upvotes: upvoterIds.size,
    upvoters: upvoterNames,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at
  };
}

export async function listSuggestions(env: Env, forceRefresh = false): Promise<SuggestionItem[]> {
  if (!forceRefresh) {
    const cached = await env.PORTAL_KV.get(SUGGESTIONS_CACHE_KEY);
    if (cached) {
      try {
        return JSON.parse(cached) as SuggestionItem[];
      } catch {
        // ignore broken cache
      }
    }
  }

  const res = await fetch(
    `${repoBase(env)}/issues?labels=portal-suggestion&state=all&per_page=50&sort=updated&direction=desc`,
    { headers: ghHeaders(env) }
  );
  if (!res.ok) {
    throw new Error(`GitHub issues list failed (${res.status})`);
  }
  const rawIssues = ((await res.json()) as RawGitHubIssue[]).filter((i) => !i.pull_request);

  const items = await Promise.all(
    rawIssues.map(async (issue) => {
      let comments: RawGitHubComment[] = [];
      if (issue.comments > 0) {
        const cRes = await fetch(`${repoBase(env)}/issues/${issue.number}/comments?per_page=100`, {
          headers: ghHeaders(env)
        });
        if (cRes.ok) {
          comments = (await cRes.json()) as RawGitHubComment[];
        }
      }
      return parseSuggestionIssue(issue, comments);
    })
  );

  await putKvWithTtl(env.PORTAL_KV, SUGGESTIONS_CACHE_KEY, JSON.stringify(items), 60);
  return items;
}

export class GitHubApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function submitSuggestionOrUpvote(
  env: Env,
  params: {
    type: SuggestionType;
    submitterId: string;
    submitterName: string;
    targetName: string;
    targetUrl?: string;
    modFile?: string;
    currentVersion?: string;
    suggestedSide?: "both" | "client" | "server" | "unknown";
    suggestedOptional?: boolean;
    suggestedRpMode?: "admin" | "auto" | "optional";
    notes?: string;
    attachmentAssetId?: number;
    attachmentAssetName?: string;
    attachmentReleaseTag?: string;
  }
): Promise<
  | { ok: true; deduplicated: boolean; issueNumber: number; issueUrl: string }
  | { ok: false; status: number; error: string; issueNumber?: number }
> {
  // Deduplicate open mod-update suggestions for the same mod
  if (params.type === "mod-update" && params.modFile) {
    const existing = await listSuggestions(env, true);
    const openMatch = existing.find(
      (s) => s.type === "mod-update" && s.status === "pending" && s.modFile === params.modFile
    );
    if (openMatch) {
      // Prevent duplicate +1 by the same account (either original submitter or prior upvoter)
      const cRes = await fetch(`${repoBase(env)}/issues/${openMatch.issueNumber}/comments?per_page=100`, {
        headers: ghHeaders(env)
      });
      const existingComments = cRes.ok ? ((await cRes.json()) as RawGitHubComment[]) : [];
      const alreadyVoted =
        openMatch.submitterId === params.submitterId ||
        existingComments.some((c) => (c.body || "").includes(`portal-upvote:${params.submitterId}:`));

      if (alreadyVoted) {
        return {
          ok: false,
          status: 409,
          error: `你已經催更過此模組（#${openMatch.issueNumber}），請勿重複提交 / You already upvoted this mod update request (#${openMatch.issueNumber}).`,
          issueNumber: openMatch.issueNumber
        };
      }

      const commentBody = [
        `+1 催促更新 / Update request +1`,
        `- 提交會員 / Member: **${params.submitterName}**`,
        params.targetUrl ? `- 參考連結 / Reference URL: ${params.targetUrl}` : "",
        params.notes ? `- 備註 / Notes: ${params.notes}` : "",
        `<!-- portal-upvote:${params.submitterId}:${encodeURIComponent(params.submitterName)} -->`
      ]
        .filter(Boolean)
        .join("\n");

      const postRes = await fetch(`${repoBase(env)}/issues/${openMatch.issueNumber}/comments`, {
        method: "POST",
        headers: ghHeaders(env, { "Content-Type": "application/json" }),
        body: JSON.stringify({ body: commentBody })
      });
      if (!postRes.ok) {
        throw new Error(`Failed to add +1 comment (${postRes.status})`);
      }
      await invalidateSuggestionsCache(env);
      return {
        ok: true,
        deduplicated: true,
        issueNumber: openMatch.issueNumber,
        issueUrl: openMatch.issueUrl
      };
    }
  }

  const prefixMap: Record<SuggestionType, string> = {
    mod: "[建議模組 / Mod]",
    resourcepack: "[建議資源包 / RP]",
    "mod-update": "[催更模組 / Update]",
    feedback: "[其他建議／回報 / Feedback]"
  };
  const title = `${prefixMap[params.type]} ${params.targetName}`.slice(0, 180);
  const meta: EmbeddedSuggestionMeta = {
    type: params.type,
    submitterName: params.submitterName,
    submitterId: params.submitterId,
    targetName: params.targetName,
    targetUrl: params.targetUrl,
    modFile: params.modFile,
    currentVersion: params.currentVersion,
    suggestedSide: params.suggestedSide,
    suggestedOptional: params.suggestedOptional,
    suggestedRpMode: params.suggestedRpMode,
    notes: params.notes,
    attachmentAssetId: params.attachmentAssetId,
    attachmentAssetName: params.attachmentAssetName,
    attachmentReleaseTag: params.attachmentReleaseTag
  };
  const body = [
    `### 玩家提交詳情 / Player Submission`,
    `- **類型 / Type**: \`${params.type}\``,
    `- **提交會員 / Member**: ${params.submitterName}`,
    `- **目標項目 / Target**: ${params.targetName}`,
    params.modFile ? `- **現有模組檔 / Mod File**: \`${params.modFile}\`` : "",
    params.currentVersion ? `- **目前鎖定版本 / Current Version**: \`${params.currentVersion}\`` : "",
    params.suggestedSide ? `- **端點判定 / Side**: \`${params.suggestedSide}\`${params.suggestedOptional ? " (建議可選 / Optional)" : ""}` : "",
    params.suggestedRpMode ? `- **資源包套用建議 / RP Mode**: \`${params.suggestedRpMode}\`` : "",
    params.targetUrl ? `- **連結 / URL**: ${params.targetUrl}` : "",
    params.attachmentAssetName ? `- **暫存附件 / Uploaded File**: \`${params.attachmentAssetName}\` (${params.attachmentReleaseTag || "suggestion-uploads"})` : "",
    params.notes ? `\n#### 備註 / Notes\n${params.notes}` : "",
    `\n<!-- portal-meta:${JSON.stringify(meta)} -->`
  ]
    .filter(Boolean)
    .join("\n");

  const createRes = await fetch(`${repoBase(env)}/issues`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      title,
      body,
      labels: ["portal-suggestion", `type:${params.type}`, "status:pending"]
    })
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create GitHub issue (${createRes.status})`);
  }
  const created = (await createRes.json()) as RawGitHubIssue;
  await invalidateSuggestionsCache(env);
  return {
    ok: true,
    deduplicated: false,
    issueNumber: created.number,
    issueUrl: created.html_url
  };
}

export async function resolveSuggestionIssue(
  env: Env,
  params: {
    issueNumber: number;
    decision: Exclude<SuggestionStatus, "pending">;
    reason?: string;
    adminName: string;
  }
): Promise<SuggestionItem> {
  const getRes = await fetch(`${repoBase(env)}/issues/${params.issueNumber}`, {
    headers: ghHeaders(env)
  });
  if (!getRes.ok) {
    throw new Error(`Issue #${params.issueNumber} not found (${getRes.status})`);
  }
  const rawIssue = (await getRes.json()) as RawGitHubIssue;
  const existingLabels = (rawIssue.labels || [])
    .map((l) => l.name)
    .filter((name) => !name.startsWith("status:"));
  const nextLabels = Array.from(new Set([...existingLabels, "portal-suggestion", `status:${params.decision}`]));

  const decisionMeta = {
    decision: params.decision,
    reason: params.reason || "",
    resolvedAt: new Date().toISOString()
  };

  const statusText = {
    approved: "🟢 已通過並加入 / Approved & Added",
    updated: "🔵 已更新 / Updated",
    declined: "🔴 未通過（移入 7 日回收桶） / Declined (Moved to 7-Day Trash)"
  }[params.decision];

  const commentBody = [
    `### 管理員審批結果 / Admin Decision`,
    `- **狀態 / Status**: ${statusText}`,
    `- **審批人 / Reviewed by**: ${params.adminName}`,
    params.reason ? `- **備註／原因 / Note / Reason**: ${params.reason}` : "",
    `<!-- portal-decision:${JSON.stringify(decisionMeta)} -->`
  ]
    .filter(Boolean)
    .join("\n");

  const cPost = await fetch(`${repoBase(env)}/issues/${params.issueNumber}/comments`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({ body: commentBody })
  });
  if (!cPost.ok) {
    throw new Error(`Failed to post decision comment (${cPost.status})`);
  }

  const patchRes = await fetch(`${repoBase(env)}/issues/${params.issueNumber}`, {
    method: "PATCH",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      state: "closed",
      labels: nextLabels
    })
  });
  if (!patchRes.ok) {
    throw new Error(`Failed to close issue #${params.issueNumber} (${patchRes.status})`);
  }
  const updatedIssue = (await patchRes.json()) as RawGitHubIssue;
  await invalidateSuggestionsCache(env);

  return parseSuggestionIssue(updatedIssue, [
    { id: 0, body: commentBody, created_at: new Date().toISOString() }
  ]);
}

/**
 * Restores a trashed suggestion issue back to "pending" (open) without auto-approving or publishing.
 */
export async function reopenSuggestionIssue(
  env: Env,
  params: { issueNumber: number; adminName: string }
): Promise<SuggestionItem> {
  const getRes = await fetch(`${repoBase(env)}/issues/${params.issueNumber}`, {
    headers: ghHeaders(env)
  });
  if (!getRes.ok) {
    throw new GitHubApiError(`Issue #${params.issueNumber} not found (${getRes.status})`, getRes.status);
  }
  const rawIssue = (await getRes.json()) as RawGitHubIssue;
  const existingLabels = (rawIssue.labels || [])
    .map((l) => l.name)
    .filter((name) => !name.startsWith("status:"));
  const nextLabels = Array.from(new Set([...existingLabels, "portal-suggestion", "status:pending"]));

  const commentBody = [
    `### 從回收桶還原 / Restored from 7-Day Trash`,
    `- **狀態 / Status**: 🟡 已還原回待審核（未自動發佈） / Restored to Pending (Not auto-published)`,
    `- **操作人 / Restored by**: ${params.adminName}`
  ].join("\n");

  const cPost = await fetch(`${repoBase(env)}/issues/${params.issueNumber}/comments`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({ body: commentBody })
  });
  if (!cPost.ok) {
    throw new GitHubApiError(`Failed to post restore comment (${cPost.status})`, cPost.status);
  }

  const patchRes = await fetch(`${repoBase(env)}/issues/${params.issueNumber}`, {
    method: "PATCH",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      state: "open",
      labels: nextLabels
    })
  });
  if (!patchRes.ok) {
    throw new GitHubApiError(`Failed to reopen issue #${params.issueNumber} (${patchRes.status})`, patchRes.status);
  }
  const reopened = (await patchRes.json()) as RawGitHubIssue;
  await invalidateSuggestionsCache(env);

  return parseSuggestionIssue(reopened, []);
}

export async function uploadAssetToRelease(
  env: Env,
  options: {
    fileName: string;
    body: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array;
    contentLength?: number;
    releaseTag?: string;
    releaseName?: string;
    releaseBody?: string;
    uniquePrefix?: string;
  }
): Promise<{
  downloadUrl: string;
  assetName: string;
  assetId?: number;
  releaseTag: string;
  releaseUrl: string;
}> {
  const tag = options.releaseTag || env.RELEASE_TAG || "resourcepacks";
  const safeBase = options.fileName
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_")
    .replace(/^_+/, "");
  const lower = safeBase.toLowerCase();
  const isJar = lower.endsWith(".jar");
  const normalizedBase = isJar || lower.endsWith(".zip") ? safeBase : `${safeBase}.zip`;
  const assetName = options.uniquePrefix ? `${options.uniquePrefix}${normalizedBase}` : normalizedBase;
  const contentType = isJar ? "application/java-archive" : "application/zip";

  // 1. Find or create target release
  let release: {
    id: number;
    html_url: string;
    upload_url: string;
    assets?: Array<{ id: number; name: string }>;
  };

  const getRel = await fetch(`${repoBase(env)}/releases/tags/${encodeURIComponent(tag)}`, {
    headers: ghHeaders(env)
  });

  if (getRel.ok) {
    release = (await getRel.json()) as typeof release;
  } else if (getRel.status === 404) {
    const createRel = await fetch(`${repoBase(env)}/releases`, {
      method: "POST",
      headers: ghHeaders(env, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: env.GITHUB_BRANCH || "main",
        name:
          options.releaseName ||
          (tag === "suggestion-uploads" ? "Player Suggestion Uploads (Staging)" : "Server Resource Packs"),
        body:
          options.releaseBody ||
          (tag === "suggestion-uploads"
            ? "Temporary staging files attached to player suggestions via JustinTse257MTR Portal."
            : "Hosted custom files & resource packs uploaded via JustinTse257MTR Portal."),
        draft: false,
        prerelease: tag === "suggestion-uploads"
      })
    });
    if (!createRel.ok) {
      throw new GitHubApiError(`Failed to create GitHub release (${createRel.status})`, createRel.status);
    }
    release = (await createRel.json()) as typeof release;
  } else {
    throw new GitHubApiError(`Failed to check GitHub release (${getRel.status})`, getRel.status);
  }

  // 2. Remove existing asset with the same name so re-upload succeeds cleanly
  const existingAsset = (release.assets || []).find((a) => a.name === assetName);
  if (existingAsset) {
    await fetch(`${repoBase(env)}/releases/assets/${existingAsset.id}`, {
      method: "DELETE",
      headers: ghHeaders(env)
    });
  }

  // 3. Stream binary asset directly to uploads.github.com (prevents Worker 128 MB RAM OOM)
  const uploadBase = release.upload_url.replace(/\{[^}]+\}$/, "");
  const uploadHeaders: Record<string, string> = { "Content-Type": contentType };
  if (typeof options.contentLength === "number" && Number.isFinite(options.contentLength) && options.contentLength > 0) {
    uploadHeaders["Content-Length"] = String(Math.floor(options.contentLength));
  }
  const fetchInit: RequestInit & { duplex?: "half" } = {
    method: "POST",
    headers: ghHeaders(env, uploadHeaders),
    body: options.body as BodyInit
  };
  // Node / Fetch streaming bodies require duplex: "half"
  if (typeof ReadableStream !== "undefined" && options.body instanceof ReadableStream) {
    fetchInit.duplex = "half";
  }

  const upRes = await fetch(`${uploadBase}?name=${encodeURIComponent(assetName)}`, fetchInit);
  if (!upRes.ok) {
    throw new GitHubApiError(`Failed to upload asset to GitHub Release (${upRes.status})`, upRes.status);
  }
  const uploaded = (await upRes.json()) as { id?: number; browser_download_url: string; name: string };
  return {
    downloadUrl: uploaded.browser_download_url,
    assetName: uploaded.name,
    assetId: typeof uploaded.id === "number" ? uploaded.id : undefined,
    releaseTag: tag,
    releaseUrl: release.html_url
  };
}

export async function uploadResourcePackToRelease(
  env: Env,
  fileName: string,
  fileBytes: ArrayBuffer | ReadableStream<Uint8Array>,
  contentLength?: number
): Promise<{ downloadUrl: string; assetName: string; assetId?: number; releaseTag: string; releaseUrl: string }> {
  return uploadAssetToRelease(env, {
    fileName,
    body: fileBytes,
    contentLength,
    releaseTag: env.RELEASE_TAG || "resourcepacks"
  });
}

/**
 * Deletes a GitHub Release asset by ID. Gracefully treats 404 (already deleted) as success.
 */
export async function deleteReleaseAsset(
  env: Env,
  assetId: number
): Promise<{ deleted: boolean; alreadyMissing: boolean }> {
  const res = await fetch(`${repoBase(env)}/releases/assets/${assetId}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
  if (res.status === 404) {
    return { deleted: false, alreadyMissing: true };
  }
  if (!res.ok) {
    throw new GitHubApiError(`Failed to delete GitHub Release asset #${assetId} (${res.status})`, res.status);
  }
  return { deleted: true, alreadyMissing: false };
}

export function buildAternosTodos(operations: BatchOperation[]): AternosTodoItem[] {
  const todos: AternosTodoItem[] = [];
  for (const op of operations) {
    if (op.op === "modrinth_add") {
      const s = op.side || "both";
      if ((op.meta_folder || "mods") === "mods" && (s === "both" || s === "server")) {
        todos.push({
          action: "add",
          name: op.name || op.url,
          detail: op.url
        });
      }
    } else if (op.op === "modrinth_update") {
      const s = op.side || "both";
      if (s === "both" || s === "server") {
        todos.push({
          action: "update",
          name: op.name || op.path || op.url,
          detail: op.newVersion ? `${op.currentVersion || ""} → ${op.newVersion}` : op.url
        });
      }
    } else if (op.op === "curseforge_add" || op.op === "url_add_mod") {
      const s = op.side || "both";
      if (s === "both" || s === "server") {
        todos.push({
          action: "add",
          name: op.name || op.url,
          detail: op.url
        });
      }
    } else if (op.op === "remove") {
      const isMod = op.kind === "mod" || Boolean(op.path?.startsWith("mods/"));
      const s = op.side || "both";
      if (isMod && (s === "both" || s === "server")) {
        todos.push({
          action: "remove",
          name: op.name || op.path || "mod",
          detail: op.path || op.name || ""
        });
      }
    }
  }
  return todos;
}

export async function triggerBatchSyncWorkflow(
  env: Env,
  operations: BatchOperation[],
  actorName?: string,
  publishId?: string
): Promise<{ workflowUrl: string; aternosTodos: AternosTodoItem[] }> {
  const branch = env.GITHUB_BRANCH || "main";
  const payload: { actor?: string; publish_id?: string; operations: BatchOperation[] } = {
    ...(actorName ? { actor: actorName } : {}),
    ...(publishId ? { publish_id: publishId } : {}),
    operations
  };
  const res = await fetch(`${repoBase(env)}/actions/workflows/packwiz.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      ref: branch,
      inputs: {
        action: "batch_sync",
        batch_payload: JSON.stringify(payload)
      }
    })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new GitHubApiError(`GitHub Actions dispatch failed (${res.status}): ${errText.slice(0, 200)}`, res.status);
  }
  await invalidatePackCache(env);
  return {
    workflowUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/packwiz.yml`,
    aternosTodos: buildAternosTodos(operations)
  };
}

export async function triggerExternalAssetImportWorkflow(
  env: Env,
  params: {
    assetUrl: string;
    assetType: "mod" | "resourcepack";
    targetFilename?: string;
    suggestionId?: number;
    requestedBy: string;
    rpMode?: "auto" | "optional";
    side?: "both" | "client" | "server";
    optional?: boolean;
    optionDefault?: boolean;
    optionDescription?: string;
  }
): Promise<{ workflowUrl: string }> {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(`${repoBase(env)}/actions/workflows/import-external-asset.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      ref: branch,
      inputs: {
        asset_url: params.assetUrl,
        asset_type: params.assetType,
        target_filename: params.targetFilename || "",
        suggestion_id: params.suggestionId ? String(params.suggestionId) : "",
        requested_by: params.requestedBy,
        rp_mode: params.rpMode || "auto",
        mod_side: params.side || "both",
        mod_optional: params.optional ? "true" : "false",
        option_default: params.optionDefault === false ? "false" : "true",
        option_description: (params.optionDescription || "").trim().slice(0, 200)
      }
    })
  });

  if (res.status === 403 || res.status === 401) {
    throw new GitHubApiError(
      "觸發 GitHub Actions 失敗（HTTP 403 權限不足）：請前往 GitHub Token 設定為 GITHUB_TOKEN 補開「Actions: Read and write」權限後重試。 / GitHub Actions dispatch failed (HTTP 403 Forbidden): please grant \"Actions: Read and write\" permission to GITHUB_TOKEN.",
      403
    );
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new GitHubApiError(
      `背景拉取工作流觸發失敗（HTTP ${res.status}）：${errText.slice(0, 200)} / Workflow dispatch failed (${res.status}).`,
      res.status
    );
  }

  await invalidatePackCache(env);
  return {
    workflowUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/import-external-asset.yml`
  };
}

interface RawGitHubCommit {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author?: { name?: string; date?: string };
    committer?: { name?: string; date?: string };
  };
  author?: { login?: string } | null;
}

export async function getPackChangelog(
  env: Env,
  page = 1,
  perPage = 20
): Promise<import("../shared/types").GitChangelogPageResponse> {
  const safePage = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  const safePerPage = Math.min(50, Math.max(1, Math.floor(Number.isFinite(perPage) ? perPage : 20)));
  const cacheKey = `cache:changelog:v1:p${safePage}:n${safePerPage}`;

  const cached = await env.PORTAL_KV.get(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as import("../shared/types").GitChangelogPageResponse;
      return { ...parsed, mode: "git", cached: true };
    } catch {
      // ignore broken cache
    }
  }

  const branch = env.GITHUB_BRANCH || "main";
  // index.toml tracks every change to mods/, config/paxi/resourcepacks/, and resourcepacks/
  const url = `${repoBase(env)}/commits?sha=${encodeURIComponent(branch)}&path=index.toml&page=${safePage}&per_page=${safePerPage + 1}`;
  const res = await fetch(url, { headers: ghHeaders(env) });
  if (!res.ok) {
    throw new Error(`GitHub commits fetch failed (${res.status})`);
  }
  const rawCommits = (await res.json()) as RawGitHubCommit[];
  const list = Array.isArray(rawCommits) ? rawCommits : [];
  const hasMore = list.length > safePerPage;
  const pageSlice = list.slice(0, safePerPage);

  const items: import("../shared/types").ChangelogItem[] = pageSlice.map((c) => {
    const firstLine = String(c.commit?.message || "").split("\n")[0].trim() || "(no commit message)";
    const author = c.commit?.author?.name || c.author?.login || "Unknown";
    const date = c.commit?.author?.date || c.commit?.committer?.date || new Date().toISOString();
    return {
      sha: c.sha,
      shortSha: c.sha.slice(0, 7),
      message: firstLine,
      author,
      date,
      url: c.html_url
    };
  });

  const response: import("../shared/types").GitChangelogPageResponse = {
    mode: "git",
    items,
    page: safePage,
    perPage: safePerPage,
    hasMore,
    cached: false
  };
  await putKvWithTtl(env.PORTAL_KV, cacheKey, JSON.stringify(response), 120);
  return response;
}
