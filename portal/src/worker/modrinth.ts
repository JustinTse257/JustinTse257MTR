import type {
  CustomFileLookupProject,
  CustomFileLookupResult,
  CustomFileLookupVersionSummary,
  ModrinthSearchHit,
  ModrinthSearchPageResponse,
  ModrinthVersionOption,
  ModUpdateCheckItem,
  PackModItem
} from "../shared/types";

const MODRINTH_API = "https://api.modrinth.com/v2";
const USER_AGENT = "JustinTse257MTR-Portal/1.0 (https://github.com/JustinTse257/JustinTse257MTR)";
const FABRIC_API_PROJECT_ID = "P7dR8mSH";

export const MTR3_LOCKED_SLUGS = new Set([
  "minecraft-transit-railway",
  "jcm",
  "the-tube",
  "station-decoration",
  "mtr-ante",
  "mtr-nte",
  "fangsu-mtr-addon"
]);

export function detectMtr4Risk(input: {
  slug?: string;
  title?: string;
  versionNumber?: string;
  versionName?: string;
  filename?: string;
  changelog?: string;
}): { risk: boolean; reason?: string } {
  const slug = (input.slug || "").toLowerCase();
  const ver = input.versionNumber || "";
  const fname = input.filename || "";
  const combined = `${input.title || ""} ${ver} ${input.versionName || ""} ${fname} ${input.changelog || ""}`;

  // Explicit MTR 4 markers
  if (/\bMTR\s*4\b|\[MTR4\]|MTR4\+|for\s+MTR\s*4|4\.0\.\d+/i.test(combined)) {
    // Exclude explicitly MTR 3 tagged files like [MTR3]fangsu
    if (!/\[MTR3\]|MTR3\+/i.test(`${ver} ${fname}`)) {
      return { risk: true, reason: "偵測到 MTR 4 關鍵字或 4.0.x 版本號 / MTR 4 keyword or 4.0.x version detected" };
    }
  }

  // Known MTR3 addons whose major version jumps to MTR4
  if (slug === "jcm" && /^v?2\./i.test(ver)) {
    return { risk: true, reason: "JCM 2.x 僅支援 MTR 4（MTR 3.2.2 最終版為 1.2.2） / JCM 2.x is for MTR 4 only" };
  }
  if (slug === "the-tube" && /(?:^|[-+])2\.[2-9]\./i.test(`${ver} ${fname}`)) {
    return { risk: true, reason: "The Tube 2.2+ 僅支援 MTR 4（MTR 3.2.2 最終版為 2.1.2） / The Tube 2.2+ is for MTR 4 only" };
  }
  if (slug === "station-decoration" && (/4\.0\./i.test(`${ver} ${fname}`) || /^1\.3\.([5-9]|\d{2})/i.test(ver))) {
    return { risk: true, reason: "Station Decoration 1.3.5+ / 4.0.x 僅支援 MTR 4 / Station Decoration 1.3.5+ is for MTR 4 only" };
  }
  if (slug === "minecraft-transit-railway" && /(?:^|[-+])4\./i.test(ver)) {
    return { risk: true, reason: "MTR 4.x 與本服 MTR 3.2.2 鎖定不相容 / MTR 4.x is incompatible with MTR 3.2.2" };
  }

  return { risk: false };
}

interface RawModrinthSearchResponse {
  hits: Array<{
    project_id: string;
    slug: string;
    title: string;
    description: string;
    icon_url: string;
    project_type: string;
    downloads: number;
    author: string;
    server_side?: string;
    client_side?: string;
  }>;
  offset?: number;
  limit?: number;
  total_hits?: number;
}

interface RawModrinthProject {
  id: string;
  slug: string;
  title: string;
  project_type?: string;
  server_side?: string;
  client_side?: string;
}

function normalizeEnvSupport(v?: string): "required" | "optional" | "unsupported" | "unknown" {
  if (v === "required" || v === "optional" || v === "unsupported") return v;
  return "unknown";
}

interface RawModrinthDependency {
  version_id?: string | null;
  project_id?: string | null;
  file_name?: string | null;
  dependency_type?: string;
}

interface RawModrinthVersion {
  id: string;
  project_id: string;
  version_number: string;
  name: string;
  version_type: string;
  date_published: string;
  loaders: string[];
  game_versions: string[];
  changelog?: string;
  dependencies?: RawModrinthDependency[];
  files?: Array<{
    filename: string;
    url: string;
    primary: boolean;
  }>;
}

export async function searchModrinth(params: {
  query: string;
  type: "mod" | "resourcepack";
  only1194?: boolean;
  limit?: number;
  offset?: number;
}): Promise<ModrinthSearchPageResponse> {
  const facets: string[][] = [];
  if (params.type === "mod") {
    facets.push(["project_type:mod"]);
    facets.push(["versions:1.19.4"]);
    facets.push(["categories:fabric"]);
  } else {
    facets.push(["project_type:resourcepack"]);
    if (params.only1194 !== false) {
      facets.push(["versions:1.19.4"]);
    }
  }

  const rawLimit = Number.isFinite(params.limit) ? Math.floor(params.limit!) : 15;
  const limit = Math.min(Math.max(rawLimit, 1), 25);
  const rawOffset = Number.isFinite(params.offset) ? Math.floor(params.offset!) : 0;
  const offset = Math.max(0, rawOffset);

  const url = `${MODRINTH_API}/search?query=${encodeURIComponent(params.query)}&limit=${limit}&offset=${offset}&facets=${encodeURIComponent(
    JSON.stringify(facets)
  )}`;

  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) {
    throw new Error(`Modrinth search failed (${res.status})`);
  }
  const data = (await res.json()) as RawModrinthSearchResponse;
  const rawHits = Array.isArray(data.hits) ? data.hits : [];
  const totalHits = typeof data.total_hits === "number" ? data.total_hits : offset + rawHits.length;

  const hits = await Promise.all(
    rawHits.map(async (h) => {
      const base: ModrinthSearchHit = {
        projectId: h.project_id,
        slug: h.slug,
        title: h.title,
        description: h.description || "",
        iconUrl: h.icon_url || "",
        projectType: params.type,
        downloads: h.downloads || 0,
        author: h.author || "",
        pageUrl: `https://modrinth.com/${params.type}/${h.slug}`,
        serverSide: normalizeEnvSupport(h.server_side),
        clientSide: normalizeEnvSupport(h.client_side),
        mtr4Risk: false
      };

      // Enrich results with matching 1.19.4 version info
      try {
        const versions = await fetchModrinthVersions(
          h.project_id,
          params.type,
          params.type === "mod" ? true : params.only1194 !== false,
          h.slug
        );
        const preferred = versions.find((v) => !v.mtr4Risk) || versions[0];
        if (preferred) {
          base.latestVersionNumber = preferred.versionNumber;
          base.latestVersionId = preferred.id;
          base.latestVersionUrl = preferred.pageUrl;
          const riskCheck = detectMtr4Risk({
            slug: h.slug,
            title: h.title,
            versionNumber: preferred.versionNumber,
            versionName: preferred.name,
            filename: preferred.filename
          });
          if (riskCheck.risk || preferred.mtr4Risk) {
            base.mtr4Risk = true;
            base.mtr4WarningReason = riskCheck.reason || preferred.mtr4WarningReason;
          }
        } else {
          const titleRisk = detectMtr4Risk({ slug: h.slug, title: h.title, changelog: h.description });
          if (titleRisk.risk) {
            base.mtr4Risk = true;
            base.mtr4WarningReason = titleRisk.reason;
          }
        }
      } catch {
        // Non-fatal: still return search hit
      }
      return base;
    })
  );

  return {
    hits,
    total_hits: totalHits,
    offset,
    limit,
    hasMore: offset + hits.length < totalHits
  };
}

export async function fetchModrinthVersions(
  projectIdOrSlug: string,
  type: "mod" | "resourcepack",
  only1194 = true,
  slugHint?: string
): Promise<ModrinthVersionOption[]> {
  const qs = new URLSearchParams();
  if (type === "mod") {
    qs.set("loaders", JSON.stringify(["fabric"]));
    qs.set("game_versions", JSON.stringify(["1.19.4"]));
  } else if (only1194) {
    qs.set("game_versions", JSON.stringify(["1.19.4"]));
  }

  const queryStr = qs.toString();
  const url = `${MODRINTH_API}/project/${encodeURIComponent(projectIdOrSlug)}/version${queryStr ? `?${queryStr}` : ""}`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) {
    throw new Error(`Modrinth versions fetch failed (${res.status})`);
  }
  const versions = (await res.json()) as RawModrinthVersion[];

  const mapped = (Array.isArray(versions) ? versions : []).slice(0, 40).map((v) => {
    const files = Array.isArray(v.files) ? v.files : [];
    const primary = files.find((f) => f.primary) || files[0];
    const filename = primary?.filename || "";
    const risk = detectMtr4Risk({
      slug: slugHint || projectIdOrSlug,
      versionNumber: v.version_number,
      versionName: v.name,
      filename,
      changelog: (v.changelog || "").slice(0, 400)
    });
    const pageUrl = `https://modrinth.com/${type}/${encodeURIComponent(slugHint || projectIdOrSlug)}/version/${v.id}`;
    return {
      id: v.id,
      version_number: v.version_number,
      versionNumber: v.version_number,
      name: v.name || v.version_number,
      versionType: v.version_type || "release",
      date_published: v.date_published || "",
      datePublished: v.date_published || "",
      filename,
      url: pageUrl,
      pageUrl,
      downloadUrl: primary?.url || "",
      loaders: v.loaders || [],
      gameVersions: v.game_versions || [],
      isMtr4Risk: risk.risk,
      mtr4Risk: risk.risk,
      mtr4WarningReason: risk.reason
    };
  });

  mapped.sort((a, b) => (b.date_published || "").localeCompare(a.date_published || ""));
  return mapped.slice(0, 30);
}

/**
 * Extracts a comparable numeric version tuple from a mod/pack version string or filename.
 * Strips MC version tokens (e.g. 1.19.4), loader names, and MTR3/MTR4 prefixes.
 */
export function parseComparableVersion(raw?: string): number[] | null {
  if (!raw) return null;
  let s = raw.replace(/\.(jar|zip)$/i, "").trim();
  // Remove bracket tags like [MTR3] and build timestamps like -build20261211075745
  s = s.replace(/\[[^\]]+\]/g, " ");
  s = s.replace(/[-_.]?(?:build|snapshot)\d*[A-Za-z0-9._-]*/gi, " ");
  // Remove MC 1.19.x / 1.20.x version markers so they aren't confused with the mod's own version
  s = s.replace(/(?:^|[^0-9])(?:mc)?1\.(?:16|17|18|19|20|21)(?:\.\d+)?(?=$|[^0-9])/gi, " ");
  // Remove loader tokens & MTR3 prefix
  s = s.replace(/\b(?:fabric|forge|neoforge|quilt|mtr3|mtr4|mc)\b/gi, " ");

  // Match the first semver-like version (major.minor or major.minor.patch, optional hotfix/fix/unofficial/r revision)
  const m = s.match(/(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-_.+]?(?:hotfix|fix|unofficial|enhancement|rev|r)[-_.]?(\d+))?/i);
  if (!m) return null;
  const nums = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (m[4] !== undefined) nums.push(Number(m[4]));
  if (m[5] !== undefined) nums.push(Number(m[5]));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

export function compareVersionTuples(a: number[], b: number[]): -1 | 0 | 1 {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Extracts an embedded build date (YYYY-MM-DD) from filenames like build20261211... or 2026-12-11.
 */
export function extractEmbeddedBuildDate(filename?: string): string | undefined {
  if (!filename) return undefined;
  const isoMatch = filename.match(/(20[2-3]\d)-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const dt = new Date(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  const compactMatch = filename.match(/(?:build|date|v|[-_])(20[2-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/i);
  if (compactMatch) {
    const dt = new Date(`${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  return undefined;
}

export function compareLocalVsModrinth(input: {
  localVersion?: string;
  localFilename?: string;
  localDate?: string;
  modrinthVersion?: string;
  modrinthDate?: string;
}): "local_newer" | "modrinth_newer" | "same" | "unknown" {
  const localTuple = parseComparableVersion(input.localVersion) || parseComparableVersion(input.localFilename);
  const mrTuple = parseComparableVersion(input.modrinthVersion);

  const localDateStr = extractEmbeddedBuildDate(input.localFilename) || input.localDate;
  const localTime = localDateStr ? Date.parse(localDateStr) : Number.NaN;
  const mrTime = input.modrinthDate ? Date.parse(input.modrinthDate) : Number.NaN;
  const hasBothDates = Number.isFinite(localTime) && Number.isFinite(mrTime);
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  if (localTuple && mrTuple) {
    const cmp = compareVersionTuples(localTuple, mrTuple);
    if (cmp > 0) return "local_newer";
    if (cmp < 0) return "modrinth_newer";
    // Same numeric version: check if embedded build date or file date is clearly newer
    if (hasBothDates) {
      if (localTime - mrTime > ONE_DAY_MS) return "local_newer";
      if (mrTime - localTime > ONE_DAY_MS) return "modrinth_newer";
    }
    return "same";
  }

  if (hasBothDates) {
    if (localTime - mrTime > ONE_DAY_MS) return "local_newer";
    if (mrTime - localTime > ONE_DAY_MS) return "modrinth_newer";
  }

  return "unknown";
}

function deriveSearchQueryFromName(name?: string, filename?: string): string {
  const raw = (name && name.trim()) || (filename || "").replace(/\.(jar|zip)$/i, "");
  let s = raw
    .replace(/^\[[^\]]+\]\s*/, "")
    .replace(/(?:[-_+.]?(?:mc)?1\.(?:16|17|18|19|20|21)(?:\.\d+)?)/gi, " ")
    .replace(/(?:[-_+.]?(?:fabric|forge|neoforge|quilt|build\d+|snapshot\S*))/gi, " ")
    .replace(/(?:[-_+.]v?\d+\.\d+(?:\.\d+)?(?:[-_.][A-Za-z0-9]+)*)/gi, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) s = raw.replace(/\.(jar|zip)$/i, "").trim();
  return s.slice(0, 80);
}

function normalizeMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function scoreNameSimilarity(query: string, slug: string, title: string): number {
  const qNorm = query.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
  const sNorm = slug.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
  const tNorm = title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
  if (!qNorm) return 0;
  if (qNorm === sNorm || qNorm === tNorm) return 1;
  if (qNorm.length >= 4 && (sNorm.includes(qNorm) || tNorm.includes(qNorm) || qNorm.includes(sNorm) || qNorm.includes(tNorm))) {
    return 0.82;
  }
  const qTokens = normalizeMatchTokens(query);
  const cTokens = new Set([...normalizeMatchTokens(slug), ...normalizeMatchTokens(title)]);
  if (qTokens.length === 0 || cTokens.size === 0) return 0;
  let hits = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) hits++;
  }
  return hits / Math.max(qTokens.length, 1);
}

function toVersionSummary(v: ModrinthVersionOption): CustomFileLookupVersionSummary {
  return {
    id: v.id,
    version_number: v.version_number,
    date_published: v.date_published,
    url: v.url,
    isMtr4Risk: v.isMtr4Risk,
    mtr4WarningReason: v.mtr4WarningReason
  };
}

export async function lookupCustomFileOnModrinth(params: {
  sha512?: string;
  filename: string;
  name?: string;
  kind?: "mod" | "resourcepack";
  currentVersion?: string;
  fileDate?: string;
}): Promise<CustomFileLookupResult> {
  const kind: "mod" | "resourcepack" =
    params.kind || (params.filename.toLowerCase().endsWith(".zip") ? "resourcepack" : "mod");
  const cleanSha512 = (params.sha512 || "").trim().toLowerCase();
  const localDate = extractEmbeddedBuildDate(params.filename) || params.fileDate;
  const localVersion = params.currentVersion?.trim() || undefined;

  // Stage 1: Exact SHA-512 fingerprint lookup via GET /v2/version_file/{sha512}
  if (/^[a-f0-9]{128}$/.test(cleanSha512)) {
    try {
      const vfRes = await fetch(
        `${MODRINTH_API}/version_file/${encodeURIComponent(cleanSha512)}?algorithm=sha512`,
        { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }
      );
      if (vfRes.ok) {
        const matchedRaw = (await vfRes.json()) as RawModrinthVersion;
        let projectMeta: RawModrinthProject | null = null;
        try {
          const pRes = await fetch(`${MODRINTH_API}/project/${encodeURIComponent(matchedRaw.project_id)}`, {
            headers: { "User-Agent": USER_AGENT, Accept: "application/json" }
          });
          if (pRes.ok) {
            projectMeta = (await pRes.json()) as RawModrinthProject;
          }
        } catch {
          // non-fatal
        }

        const resolvedType: "mod" | "resourcepack" =
          projectMeta?.project_type === "resourcepack" ? "resourcepack" : kind;
        const slug = projectMeta?.slug || matchedRaw.project_id;
        const title = projectMeta?.title || slug;
        const project: CustomFileLookupProject = {
          projectId: matchedRaw.project_id,
          slug,
          title,
          projectType: resolvedType,
          pageUrl: `https://modrinth.com/${resolvedType}/${encodeURIComponent(slug)}`,
          serverSide: normalizeEnvSupport(projectMeta?.server_side),
          clientSide: normalizeEnvSupport(projectMeta?.client_side)
        };

        const matchedPrimary = (matchedRaw.files || []).find((f) => f.primary) || (matchedRaw.files || [])[0];
        const matchedRisk = detectMtr4Risk({
          slug,
          title,
          versionNumber: matchedRaw.version_number,
          versionName: matchedRaw.name,
          filename: matchedPrimary?.filename || params.filename
        });
        const matchedSummary: CustomFileLookupVersionSummary = {
          id: matchedRaw.id,
          version_number: matchedRaw.version_number,
          date_published: matchedRaw.date_published || "",
          url: `https://modrinth.com/${resolvedType}/${encodeURIComponent(slug)}/version/${matchedRaw.id}`,
          isMtr4Risk: matchedRisk.risk,
          mtr4WarningReason: matchedRisk.reason
        };

        let versions: ModrinthVersionOption[] = [];
        try {
          versions = await fetchModrinthVersions(
            matchedRaw.project_id,
            resolvedType,
            resolvedType === "mod",
            slug
          );
        } catch {
          versions = [];
        }
        const latestSafe = versions.find((v) => !v.isMtr4Risk) || versions[0];
        const latestSummary = latestSafe ? toVersionSummary(latestSafe) : matchedSummary;

        const hasNewerSafe = Boolean(
          latestSafe &&
            !latestSafe.isMtr4Risk &&
            latestSafe.id !== matchedRaw.id &&
            ((latestSafe.date_published &&
              matchedRaw.date_published &&
              latestSafe.date_published > matchedRaw.date_published) ||
              compareLocalVsModrinth({
                localVersion: matchedRaw.version_number,
                modrinthVersion: latestSafe.version_number
              }) === "modrinth_newer")
        );

        if (hasNewerSafe && latestSafe) {
          return {
            status: "newer_on_modrinth",
            matchedBy: "sha512",
            localVersion: matchedRaw.version_number,
            localDate: matchedRaw.date_published || localDate,
            project,
            matchedVersion: matchedSummary,
            latestCompatibleVersion: latestSummary,
            recommendedVersion: latestSummary,
            canSwitchToModrinth: true,
            messageZh: `SHA-512 命中 Modrinth「${title}」（目前為 ${matchedRaw.version_number}），且已有更新相容版本 ${latestSafe.version_number}，建議改用 Modrinth 來源。`,
            messageEn: `SHA-512 matched "${title}" (${matchedRaw.version_number}) on Modrinth, and a newer compatible version (${latestSafe.version_number}) is available.`
          };
        }

        return {
          status: "exact_match",
          matchedBy: "sha512",
          localVersion: matchedRaw.version_number,
          localDate: matchedRaw.date_published || localDate,
          project,
          matchedVersion: matchedSummary,
          latestCompatibleVersion: latestSummary,
          recommendedVersion: matchedSummary,
          canSwitchToModrinth: !matchedSummary.isMtr4Risk,
          messageZh: `SHA-512 指紋完全命中 Modrinth「${title}」(${matchedRaw.version_number})，可直接改用 Modrinth 來源免佔用 Release 空間。`,
          messageEn: `Exact SHA-512 match on Modrinth: "${title}" (${matchedRaw.version_number}). You can switch directly to Modrinth.`
        };
      }
    } catch {
      // Fall through to Stage 2 name search
    }
  }

  // Stage 2: Fallback name search on Modrinth + version/date comparison
  const query = deriveSearchQueryFromName(params.name, params.filename);
  if (!query) {
    return {
      status: "not_found",
      matchedBy: "none",
      localVersion,
      localDate,
      canSwitchToModrinth: false,
      messageZh: "Modrinth 未收錄此檔案，可安心照常上傳。",
      messageEn: "Not found on Modrinth — safe to upload directly."
    };
  }

  try {
    const facets: string[][] =
      kind === "mod"
        ? [["project_type:mod"], ["versions:1.19.4"], ["categories:fabric"]]
        : [["project_type:resourcepack"]];
    const searchUrl = `${MODRINTH_API}/search?query=${encodeURIComponent(query)}&limit=8&facets=${encodeURIComponent(
      JSON.stringify(facets)
    )}`;
    const sRes = await fetch(searchUrl, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (!sRes.ok) {
      throw new Error(`Modrinth search status ${sRes.status}`);
    }
    const sData = (await sRes.json()) as RawModrinthSearchResponse;
    const candidates = Array.isArray(sData.hits) ? sData.hits : [];

    let bestHit: (typeof candidates)[number] | null = null;
    let bestScore = 0;
    for (const h of candidates) {
      const score = scoreNameSimilarity(query, h.slug || "", h.title || "");
      if (score > bestScore) {
        bestScore = score;
        bestHit = h;
      }
    }

    if (!bestHit || bestScore < 0.6) {
      return {
        status: "not_found",
        matchedBy: "none",
        localVersion,
        localDate,
        canSwitchToModrinth: false,
        messageZh: "Modrinth 未找到同名 1.19.4 專案，可照常上傳。",
        messageEn: "No matching 1.19.4 project found on Modrinth — safe to upload."
      };
    }

    const project: CustomFileLookupProject = {
      projectId: bestHit.project_id,
      slug: bestHit.slug,
      title: bestHit.title,
      projectType: kind,
      pageUrl: `https://modrinth.com/${kind}/${encodeURIComponent(bestHit.slug)}`,
      serverSide: normalizeEnvSupport(bestHit.server_side),
      clientSide: normalizeEnvSupport(bestHit.client_side)
    };

    let versions = await fetchModrinthVersions(bestHit.project_id, kind, true, bestHit.slug);
    if (versions.length === 0 && kind === "resourcepack") {
      versions = await fetchModrinthVersions(bestHit.project_id, kind, false, bestHit.slug);
    }
    const latestSafe = versions.find((v) => !v.isMtr4Risk) || versions[0];
    if (!latestSafe) {
      return {
        status: "not_found",
        matchedBy: "none",
        localVersion,
        localDate,
        project,
        canSwitchToModrinth: false,
        messageZh: `Modrinth 有同名專案「${bestHit.title}」，但未有 1.19.4 相容版本，建議照常上傳。`,
        messageEn: `Found "${bestHit.title}" on Modrinth, but no compatible 1.19.4 version exists — upload as custom file.`
      };
    }

    const latestSummary = toVersionSummary(latestSafe);
    const cmp = compareLocalVsModrinth({
      localVersion,
      localFilename: params.filename,
      localDate,
      modrinthVersion: latestSafe.version_number,
      modrinthDate: latestSafe.date_published
    });

    if (cmp === "local_newer") {
      return {
        status: "local_newer",
        matchedBy: "name",
        localVersion,
        localDate,
        project,
        latestCompatibleVersion: latestSummary,
        canSwitchToModrinth: false,
        messageZh: `手上版本可能較新／Modrinth 未收錄（Modrinth 最新相容版為 ${latestSafe.version_number}），建議照常上傳，切勿降級覆蓋。`,
        messageEn: `Your local file appears newer than Modrinth's latest compatible release (${latestSafe.version_number}). Upload as-is to avoid downgrading.`
      };
    }

    if (cmp === "modrinth_newer") {
      return {
        status: "newer_on_modrinth",
        matchedBy: "name",
        localVersion,
        localDate,
        project,
        latestCompatibleVersion: latestSummary,
        recommendedVersion: latestSummary,
        canSwitchToModrinth: !latestSafe.isMtr4Risk,
        messageZh: `Modrinth 同名專案「${bestHit.title}」已有較新相容版本 ${latestSafe.version_number}，可一鍵改用 Modrinth 來源。`,
        messageEn: `Modrinth project "${bestHit.title}" has a newer compatible release (${latestSafe.version_number}). Consider switching to Modrinth.`
      };
    }

    if (cmp === "same") {
      return {
        status: "same_version_by_name",
        matchedBy: "name",
        localVersion,
        localDate,
        project,
        latestCompatibleVersion: latestSummary,
        recommendedVersion: latestSummary,
        canSwitchToModrinth: !latestSafe.isMtr4Risk,
        messageZh: `Modrinth 同名專案「${bestHit.title}」已有相同版本 ${latestSafe.version_number}，建議改用 Modrinth 來源以便日後自動檢查更新。`,
        messageEn: `Modrinth project "${bestHit.title}" already hosts version ${latestSafe.version_number}. Switching to Modrinth enables automatic update checks.`
      };
    }

    return {
      status: "name_match",
      matchedBy: "name",
      localVersion,
      localDate,
      project,
      latestCompatibleVersion: latestSummary,
      recommendedVersion: latestSummary,
      canSwitchToModrinth: !latestSafe.isMtr4Risk,
      messageZh: `於 Modrinth 搵到同名專案「${bestHit.title}」（最新相容版 ${latestSafe.version_number}），可核對後決定改用 Modrinth 或照常上傳。`,
      messageEn: `Found similarly named project "${bestHit.title}" (${latestSafe.version_number}) on Modrinth. Verify whether to switch or keep uploading.`
    };
  } catch {
    return {
      status: "not_found",
      matchedBy: "none",
      localVersion,
      localDate,
      canSwitchToModrinth: false,
      messageZh: "暫時未能完成 Modrinth 名稱比對，可照常上傳。",
      messageEn: "Could not complete Modrinth name lookup — you may proceed with upload."
    };
  }
}

export async function checkModUpdates(mods: PackModItem[]): Promise<ModUpdateCheckItem[]> {
  const modrinthMods = mods.filter((m) => m.modrinthProjectId && m.modrinthVersionId);
  const results = await Promise.all(
    modrinthMods.map(async (m): Promise<ModUpdateCheckItem> => {
      const versions = await fetchModrinthVersions(m.modrinthProjectId!, "mod", true, m.slug);
      const latest = versions[0];
      const latestSafe = versions.find((v) => !v.mtr4Risk);
      const currentIdx = versions.findIndex((v) => v.id === m.modrinthVersionId);
      const safeIdx = latestSafe ? versions.findIndex((v) => v.id === latestSafe.id) : -1;

      const hasSafeUpdate = Boolean(
        latestSafe &&
          latestSafe.id !== m.modrinthVersionId &&
          (currentIdx === -1 || (safeIdx !== -1 && safeIdx < currentIdx))
      );
      const hasAnyNewer = Boolean(latest && latest.id !== m.modrinthVersionId && (currentIdx === -1 || currentIdx > 0));

      return {
        path: m.path,
        slug: m.slug,
        name: m.name,
        side: m.side,
        modrinthProjectId: m.modrinthProjectId!,
        currentVersionId: m.modrinthVersionId!,
        currentVersionLabel: m.versionLabel,
        latestVersionId: latest?.id,
        latestVersionNumber: latest?.versionNumber,
        latestVersionUrl: latest?.pageUrl,
        latestIsMtr4Risk: Boolean(latest?.mtr4Risk),
        safeUpdateVersionId: latestSafe?.id,
        safeUpdateVersionNumber: latestSafe?.versionNumber,
        safeUpdateVersionUrl: latestSafe?.pageUrl,
        hasSafeUpdate,
        hasAnyNewer,
        mtr3Locked: m.mtr3Locked
      };
    })
  );
  return results;
}

/**
 * Fetches human-readable names of required Modrinth dependencies for a 1.19.4 version
 * (excluding Fabric API to avoid redundant noise in AI summaries).
 */
export async function fetchModrinthRequiredDependencies(
  projectIdOrSlug: string,
  versionId?: string,
  kind: "mod" | "resourcepack" = "mod"
): Promise<string[]> {
  try {
    let targetVersion: RawModrinthVersion | undefined;

    if (versionId) {
      const vRes = await fetch(`${MODRINTH_API}/version/${encodeURIComponent(versionId)}`, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" }
      });
      if (vRes.ok) {
        targetVersion = (await vRes.json()) as RawModrinthVersion;
      }
    }

    if (!targetVersion) {
      const qs = new URLSearchParams();
      if (kind === "mod") {
        qs.set("loaders", JSON.stringify(["fabric"]));
      }
      qs.set("game_versions", JSON.stringify(["1.19.4"]));
      const listRes = await fetch(
        `${MODRINTH_API}/project/${encodeURIComponent(projectIdOrSlug)}/version?${qs.toString()}`,
        { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }
      );
      if (listRes.ok) {
        const versions = (await listRes.json()) as RawModrinthVersion[];
        targetVersion =
          versions.find(
            (v) =>
              !detectMtr4Risk({
                slug: projectIdOrSlug,
                versionNumber: v.version_number,
                versionName: v.name
              }).risk
          ) || versions[0];
      }
    }

    const deps = targetVersion?.dependencies || [];
    const reqIds = Array.from(
      new Set(
        deps
          .filter(
            (d) =>
              d.dependency_type === "required" &&
              typeof d.project_id === "string" &&
              d.project_id.trim().length > 0 &&
              d.project_id !== FABRIC_API_PROJECT_ID
          )
          .map((d) => d.project_id!.trim())
      )
    );
    if (reqIds.length === 0) return [];

    const projRes = await fetch(
      `${MODRINTH_API}/projects?ids=${encodeURIComponent(JSON.stringify(reqIds))}`,
      { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }
    );
    if (!projRes.ok) return [];
    const projects = (await projRes.json()) as Array<{ id?: string; slug?: string; title?: string }>;
    const names: string[] = [];
    for (const p of projects) {
      const slug = (p.slug || "").toLowerCase();
      if (slug === "fabric-api" || p.id === FABRIC_API_PROJECT_ID) continue;
      const title = (p.title || p.slug || "").trim();
      if (title && !names.includes(title)) {
        names.push(title);
      }
    }
    return names;
  } catch {
    return [];
  }
}

