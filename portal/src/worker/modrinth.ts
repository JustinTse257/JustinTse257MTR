import type { ModrinthSearchHit, ModrinthVersionOption, ModUpdateCheckItem, PackModItem } from "../shared/types";

const MODRINTH_API = "https://api.modrinth.com/v2";
const USER_AGENT = "JustinTse257MTR-Portal/1.0 (https://github.com/JustinTse257/JustinTse257MTR)";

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
  }>;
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
  files: Array<{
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
}): Promise<ModrinthSearchHit[]> {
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

  const limit = Math.min(Math.max(params.limit ?? 12, 1), 20);
  const url = `${MODRINTH_API}/search?query=${encodeURIComponent(params.query)}&limit=${limit}&facets=${encodeURIComponent(
    JSON.stringify(facets)
  )}`;

  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) {
    throw new Error(`Modrinth search failed (${res.status})`);
  }
  const data = (await res.json()) as RawModrinthSearchResponse;

  const hits = await Promise.all(
    data.hits.map(async (h) => {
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
        mtr4Risk: false
      };

      // Enrich top results with matching 1.19.4 version info
      try {
        const versions = await fetchModrinthVersions(h.project_id, params.type, params.type === "mod" ? true : params.only1194 !== false);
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

  return hits;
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

  return versions.slice(0, 30).map((v) => {
    const primary = v.files.find((f) => f.primary) || v.files[0];
    const filename = primary?.filename || "";
    const risk = detectMtr4Risk({
      slug: slugHint || projectIdOrSlug,
      versionNumber: v.version_number,
      versionName: v.name,
      filename,
      changelog: (v.changelog || "").slice(0, 400)
    });
    return {
      id: v.id,
      versionNumber: v.version_number,
      name: v.name,
      versionType: v.version_type,
      datePublished: v.date_published,
      filename,
      pageUrl: `https://modrinth.com/${type}/${encodeURIComponent(slugHint || projectIdOrSlug)}/version/${v.id}`,
      downloadUrl: primary?.url || "",
      loaders: v.loaders || [],
      gameVersions: v.game_versions || [],
      mtr4Risk: risk.risk,
      mtr4WarningReason: risk.reason
    };
  });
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

export async function fetchModrinthProjectDescriptions(projectIds: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(projectIds.filter(Boolean)));
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  try {
    const url = `${MODRINTH_API}/projects?ids=${encodeURIComponent(JSON.stringify(unique))}`;
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) return out;
    const projects = (await res.json()) as Array<{ id?: string; description?: string }>;
    if (Array.isArray(projects)) {
      for (const proj of projects) {
        if (proj?.id && typeof proj.description === "string" && proj.description.trim()) {
          out.set(proj.id, proj.description.trim());
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return out;
}
