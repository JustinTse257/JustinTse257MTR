import { getBuiltinModDescription } from "../shared/modDescriptions";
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
import { putKvWithTtl } from "./kv";
import { fetchModrinthProjectDescriptions, MTR3_LOCKED_SLUGS } from "./modrinth";
import type { Env } from "./types";

const GH_API = "https://api.github.com";
const USER_AGENT = "JustinTse257MTR-Portal/1.0";
const PACK_CACHE_KEY = "cache:pack_inventory:v2";
const MODRINTH_DESC_CACHE_PREFIX = "cache:modrinth_desc:v1:";
const MODRINTH_DESC_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const SUGGESTIONS_CACHE_KEY = "cache:suggestions:v1";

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
  modrinthProjectId?: string;
  modrinthVersionId?: string;
} {
  const pick = (key: string): string | undefined => {
    const m = content.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m"));
    return m ? m[1] : undefined;
  };
  const sideRaw = pick("side");
  const side = sideRaw === "client" || sideRaw === "server" || sideRaw === "both" ? sideRaw : "both";
  return {
    name: pick("name"),
    filename: pick("filename"),
    side,
    downloadUrl: pick("url"),
    modrinthProjectId: pick("mod-id"),
    modrinthVersionId: pick("version")
  };
}

function extractVersionFromFilename(filename: string, slug: string): string {
  const stem = filename.replace(/\.jar$/i, "").replace(/\.zip$/i, "");
  // Strip common prefixes to keep version label readable
  const cleaned = stem.replace(new RegExp(`^${slug.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}[-_]?`, "i"), "");
  return cleaned || stem;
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

export async function getPackInventory(env: Env, forceRefresh = false): Promise<PackInventory> {
  if (!forceRefresh) {
    const cached = await env.PORTAL_KV.get(PACK_CACHE_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as PackInventory;
        return { ...parsed, cached: true };
      } catch {
        // ignore broken cache
      }
    }
  }

  const branch = env.GITHUB_BRANCH || "main";
  const treeRes = await fetch(`${repoBase(env)}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
    headers: ghHeaders(env)
  });
  if (!treeRes.ok) {
    throw new Error(`GitHub tree API failed (${treeRes.status})`);
  }
  const treeData = (await treeRes.json()) as {
    tree: Array<{ path: string; type: string }>;
  };

  const blobs = (treeData.tree || []).filter((e) => e.type === "blob").map((e) => e.path);
  const modPaths = blobs.filter((p) => p.startsWith("mods/") && p.endsWith(".pw.toml")).sort();
  const rpAutoPaths = blobs
    .filter((p) => p.startsWith("config/paxi/resourcepacks/") && !p.endsWith("/.gitkeep") && !p.endsWith(".gitkeep"))
    .sort();
  const rpOptPaths = blobs
    .filter((p) => p.startsWith("resourcepacks/") && !p.endsWith("/.gitkeep") && !p.endsWith(".gitkeep"))
    .sort();

  const mods: PackModItem[] = await Promise.all(
    modPaths.map(async (p) => {
      const slug = p.replace(/^mods\//, "").replace(/\.pw\.toml$/, "");
      const raw = await fetchRawFile(env, p);
      const parsed = parsePwToml(raw);
      const filename = parsed.filename || `${slug}.jar`;
      const sourceUrl = parsed.modrinthProjectId
        ? parsed.modrinthVersionId
          ? `https://modrinth.com/mod/${parsed.modrinthProjectId}/version/${parsed.modrinthVersionId}`
          : `https://modrinth.com/mod/${parsed.modrinthProjectId}`
        : parsed.downloadUrl || `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/blob/${branch}/${p}`;
      const builtin = getBuiltinModDescription(slug);
      return {
        path: p,
        slug,
        name: parsed.name || slug,
        filename,
        side: parsed.side || "both",
        downloadUrl: parsed.downloadUrl || "",
        sourceUrl,
        modrinthProjectId: parsed.modrinthProjectId,
        modrinthVersionId: parsed.modrinthVersionId,
        versionLabel: extractVersionFromFilename(filename, slug),
        mtr3Locked: MTR3_LOCKED_SLUGS.has(slug),
        summaryZh: builtin?.zh,
        summaryEn: builtin?.en
      };
    })
  );

  // Fallback for newly added Modrinth mods not in BUILTIN_MOD_DESCRIPTIONS: read KV cache or fetch from Modrinth API
  const modsNeedingDesc = mods.filter((m) => !m.summaryEn && !m.summaryZh && m.modrinthProjectId);
  if (modsNeedingDesc.length > 0) {
    const missingProjectIds: string[] = [];
    await Promise.all(
      modsNeedingDesc.map(async (m) => {
        const cachedDesc = await env.PORTAL_KV.get(`${MODRINTH_DESC_CACHE_PREFIX}${m.modrinthProjectId}`);
        if (cachedDesc) {
          m.summaryEn = cachedDesc;
          m.summaryZh = cachedDesc;
        } else if (m.modrinthProjectId) {
          missingProjectIds.push(m.modrinthProjectId);
        }
      })
    );
    if (missingProjectIds.length > 0) {
      const fetched = await fetchModrinthProjectDescriptions(missingProjectIds);
      const cacheOps: Promise<unknown>[] = [];
      for (const m of modsNeedingDesc) {
        if (!m.summaryEn && m.modrinthProjectId) {
          const desc = fetched.get(m.modrinthProjectId);
          if (desc) {
            m.summaryEn = desc;
            m.summaryZh = desc;
            cacheOps.push(
              putKvWithTtl(
                env.PORTAL_KV,
                `${MODRINTH_DESC_CACHE_PREFIX}${m.modrinthProjectId}`,
                desc,
                MODRINTH_DESC_TTL_SECONDS
              )
            );
          }
        }
      }
      if (cacheOps.length > 0) {
        await Promise.all(cacheOps);
      }
    }
  }

  const buildRpItem = async (p: string, mode: "auto" | "optional"): Promise<PackResourcePackItem> => {
    const baseName = p.split("/").pop() || p;
    if (p.endsWith(".pw.toml")) {
      const raw = await fetchRawFile(env, p);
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
        modrinthProjectId: parsed.modrinthProjectId,
        modrinthVersionId: parsed.modrinthVersionId
      };
    }
    const rawUrl = `https://justintse257.github.io/${env.GITHUB_REPO}/${p}`;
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
    ...(await Promise.all(rpAutoPaths.map((p) => buildRpItem(p, "auto")))),
    ...(await Promise.all(rpOptPaths.map((p) => buildRpItem(p, "optional"))))
  ];

  const inventory: PackInventory = {
    fetchedAt: new Date().toISOString(),
    cached: false,
    mods,
    resourcePacks
  };

  await putKvWithTtl(env.PORTAL_KV, PACK_CACHE_KEY, JSON.stringify(inventory), 60);
  return inventory;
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
  notes?: string;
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
    notes: meta.notes,
    declineReason: status === "declined" ? declineReason : undefined,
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
    notes?: string;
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
    "mod-update": "[催更模組 / Update]"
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
    notes: params.notes
  };
  const body = [
    `### 玩家提交詳情 / Player Submission`,
    `- **類型 / Type**: \`${params.type}\``,
    `- **提交會員 / Member**: ${params.submitterName}`,
    `- **目標項目 / Target**: ${params.targetName}`,
    params.modFile ? `- **現有模組檔 / Mod File**: \`${params.modFile}\`` : "",
    params.currentVersion ? `- **目前鎖定版本 / Current Version**: \`${params.currentVersion}\`` : "",
    params.targetUrl ? `- **連結 / URL**: ${params.targetUrl}` : "",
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
    declined: "🔴 未通過 / Declined"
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

export async function uploadResourcePackToRelease(
  env: Env,
  fileName: string,
  fileBytes: ArrayBuffer
): Promise<{ downloadUrl: string; assetName: string; releaseUrl: string }> {
  const tag = env.RELEASE_TAG || "resourcepacks";
  const safeBase = fileName
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_")
    .replace(/^_+/, "");
  const assetName = safeBase.toLowerCase().endsWith(".zip") ? safeBase : `${safeBase}.zip`;

  // 1. Find or create fixed release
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
        name: "Server Resource Packs",
        body: "Hosted resource packs uploaded via JustinTse257MTR Portal.",
        draft: false,
        prerelease: false
      })
    });
    if (!createRel.ok) {
      throw new Error(`Failed to create GitHub release (${createRel.status})`);
    }
    release = (await createRel.json()) as typeof release;
  } else {
    throw new Error(`Failed to check GitHub release (${getRel.status})`);
  }

  // 2. Remove existing asset with the same name so re-upload succeeds cleanly
  const existingAsset = (release.assets || []).find((a) => a.name === assetName);
  if (existingAsset) {
    await fetch(`${repoBase(env)}/releases/assets/${existingAsset.id}`, {
      method: "DELETE",
      headers: ghHeaders(env)
    });
  }

  // 3. Upload binary asset to uploads.github.com
  const uploadBase = release.upload_url.replace(/\{[^}]+\}$/, "");
  const upRes = await fetch(`${uploadBase}?name=${encodeURIComponent(assetName)}`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/zip" }),
    body: fileBytes
  });
  if (!upRes.ok) {
    throw new Error(`Failed to upload asset to GitHub Release (${upRes.status})`);
  }
  const uploaded = (await upRes.json()) as { browser_download_url: string; name: string };
  return {
    downloadUrl: uploaded.browser_download_url,
    assetName: uploaded.name,
    releaseUrl: release.html_url
  };
}

export function buildAternosTodos(operations: BatchOperation[]): AternosTodoItem[] {
  const todos: AternosTodoItem[] = [];
  for (const op of operations) {
    if (op.op === "modrinth_add") {
      if ((op.meta_folder || "mods") === "mods" && (op.side || "both") === "both") {
        todos.push({
          action: "add",
          name: op.name || op.url,
          detail: op.url
        });
      }
    } else if (op.op === "modrinth_update") {
      if ((op.side || "both") === "both") {
        todos.push({
          action: "update",
          name: op.name || op.path || op.url,
          detail: op.newVersion ? `${op.currentVersion || ""} → ${op.newVersion}` : op.url
        });
      }
    } else if (op.op === "curseforge_add" || op.op === "url_add_mod") {
      if ((op.side || "both") === "both") {
        todos.push({
          action: "add",
          name: op.name || op.url,
          detail: op.url
        });
      }
    } else if (op.op === "remove") {
      const isMod = op.kind === "mod" || Boolean(op.path?.startsWith("mods/"));
      if (isMod && (op.side || "both") === "both") {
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
  operations: BatchOperation[]
): Promise<{ workflowUrl: string; aternosTodos: AternosTodoItem[] }> {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(`${repoBase(env)}/actions/workflows/packwiz.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      ref: branch,
      inputs: {
        action: "batch_sync",
        batch_payload: JSON.stringify({ operations })
      }
    })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`GitHub Actions dispatch failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  await invalidatePackCache(env);
  return {
    workflowUrl: `https://github.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/packwiz.yml`,
    aternosTodos: buildAternosTodos(operations)
  };
}
