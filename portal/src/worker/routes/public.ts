import type {
  PinnedNoticeBanner,
  PortalConfig,
  ServerConnectionResponse,
  ServerStatusNode,
  ServerStatusResponse
} from "../../shared/types";
import { getPackChangelog, getPackInventory } from "../github";
import {
  checkRateLimit,
  getLauncherVerifiedStatus,
  getServerConnection,
  getSiteContent,
  listActiveTeaserDrafts,
  listPublicChangelogs,
  putKvWithTtl
} from "../kv";
import { fetchModrinthVersions, searchModrinth } from "../modrinth";
import { CURRENT_PORTAL_VERSION } from "../../shared/portalChangelog";
import {
  buildOrderedDisplayEntries,
  evaluateAllVisibility,
  evaluateSectionVisibility,
  getEffectiveSectionVisibility,
  getPackDisplaySettings,
  getSuggestionBoardSettings,
  getVisibilityRules,
  resolveInstallTerminalMergeForUser
} from "../visibility";
import {
  type WorkerRouteContext,
  buildSlidingRefreshHeaders,
  isStaff,
  json,
  resolveEffectivePreviewUser,
  resolveSessionState,
  resolveSessionUser
} from "../routeContext";

const SERVER_STATUS_CACHE_KEY = "cache:server_status:v1";
const SERVER_STATUS_FRESH_MS = 45_000;
const SERVER_STATUS_KV_TTL_SECONDS = 60;

export interface McStatusApiPayload {
  online?: boolean;
  players?: { online?: number; max?: number };
  version?: { name_clean?: string; name_raw?: string };
  motd?: { clean?: string; raw?: string };
  srv_record?: unknown;
}

/**
 * Parses mcstatus.io response and filters out Aternos offline standby proxies
 * that report `online: true` with `players.max === 0`, "offline" version tags,
 * or "This server is offline" / "Server not found" MOTD placeholders.
 */
export function parseMcStatusPayload(data: McStatusApiPayload | null | undefined, elapsedMs = 0): ServerStatusNode {
  if (!data?.online) {
    return { configured: true, online: false, playersOnline: 0, playersMax: 0 };
  }
  const verText = `${data.version?.name_clean || ""} ${data.version?.name_raw || ""}`.toLowerCase();
  const motdText = `${data.motd?.clean || ""} ${data.motd?.raw || ""}`.toLowerCase();
  const rawMax = typeof data.players?.max === "number" && Number.isFinite(data.players.max)
    ? Math.max(0, Math.floor(data.players.max))
    : undefined;
  const isOfflineProxy =
    /\boffline\b|offline/i.test(verText) ||
    motdText.includes("this server is offline") ||
    motdText.includes("server not found") ||
    rawMax === 0;

  if (isOfflineProxy) {
    return { configured: true, online: false, playersOnline: 0, playersMax: 0 };
  }

  const playersOnline =
    typeof data.players?.online === "number" && Number.isFinite(data.players.online)
      ? Math.max(0, Math.floor(data.players.online))
      : 0;
  const playersMax = rawMax ?? 0;
  const rawVer =
    typeof data.version?.name_clean === "string"
      ? data.version.name_clean
      : typeof data.version?.name_raw === "string"
        ? data.version.name_raw
        : "";
  const version = rawVer ? rawVer.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60) : undefined;

  return {
    configured: true,
    online: true,
    playersOnline,
    playersMax,
    ...(version ? { version } : {}),
    latencyMs: Math.max(0, elapsedMs)
  };
}

async function queryMcStatus(address: string): Promise<ServerStatusNode> {
  const clean = address.trim();
  if (!clean) {
    return { configured: false, online: false, playersOnline: 0, playersMax: 0 };
  }
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
  const startedAt = Date.now();
  try {
    const res = await fetch(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(clean)}`, {
      headers: { Accept: "application/json", "User-Agent": "JustinTse257MTR-Portal/1.8" },
      ...(controller ? { signal: controller.signal } : {})
    });
    const elapsed = Math.max(0, Date.now() - startedAt);
    if (!res.ok) {
      return { configured: true, online: false, playersOnline: 0, playersMax: 0 };
    }
    const data = (await res.json()) as McStatusApiPayload;
    return parseMcStatusPayload(data, elapsed);
  } catch {
    return { configured: true, online: false, playersOnline: 0, playersMax: 0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handlePublicRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, url, path, method } = routeCtx;

  // 0b. Lightweight Public Health Endpoint (zero secrets exposed)
  if (path === "/api/health" && method === "GET") {
    return json({
      ok: true,
      version: CURRENT_PORTAL_VERSION,
      mcVersion: "1.19.4",
      mtrVersion: "3.2.2-hotfix-1"
    });
  }

  // 1. Public Portal Config & Bootstrap (zero secrets exposed; enforces visibility masking & owner-only View As)
  if ((path === "/api/config" || path === "/api/bootstrap") && method === "GET") {
    const [session, rules, displaySettings, suggestionBoard, launcherVerifiedStatus, siteContent] = await Promise.all([
      resolveSessionState(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getPackDisplaySettings(env.PORTAL_KV),
      getSuggestionBoardSettings(env.PORTAL_KV),
      getLauncherVerifiedStatus(env.PORTAL_KV),
      getSiteContent(env.PORTAL_KV)
    ]);
    const realUser = session.user;
    const { effectiveUser, previewActive } = await resolveEffectivePreviewUser(request, env, realUser);
    const visibility = evaluateAllVisibility(rules, effectiveUser);
    const macVisible = visibility.install_sync_macos.visible;
    const winVisible = visibility.install_sync_windows.visible;
    const linuxVisible = visibility.install_sync_linux.visible;

    const owner = env.GITHUB_OWNER || "JustinTse257";
    const repo = env.GITHUB_REPO || "JustinTse257MTR";
    const rawCommitSha = (env.COMMIT_SHA || env.CF_PAGES_COMMIT_SHA || "").trim();
    const config: PortalConfig = {
      siteNameZh: "JustinTse257MTR 伺服器",
      siteNameEn: "JustinTse257MTR Server",
      mcVersion: "1.19.4",
      fabricLoaderMin: "0.18.4",
      mtrVersion: "3.2.2-hotfix-1",
      macInstallCmd: macVisible
        ? "curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-mac.sh | bash"
        : "",
      winInstallCmd: winVisible
        ? "irm https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-win.ps1 | iex"
        : "",
      linuxInstallCmd: linuxVisible
        ? "curl -fsSL https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/install-linux.sh | bash"
        : "",
      inviteRequired: Boolean(env.INVITE_CODE && env.INVITE_CODE.trim().length > 0),
      repoUrl: `https://github.com/${owner}/${repo}`,
      aternosModsUrl: "https://aternos.org/content/",
      visibility,
      installTerminalMerge: resolveInstallTerminalMergeForUser(displaySettings, effectiveUser),
      suggestionBoard,
      launcherVerifiedStatus,
      siteContent,
      portalVersion: CURRENT_PORTAL_VERSION,
      ...(rawCommitSha ? { commitSha: rawCommitSha.slice(0, 7) } : {})
    };
    if (path === "/api/bootstrap") {
      const slidingHeaders = await buildSlidingRefreshHeaders(request, env, session);
      return json(
        {
          authenticated: Boolean(realUser),
          user: realUser,
          config,
          visibility,
          ...(previewActive ? { previewActive, effectiveUser } : {})
        },
        200,
        slidingHeaders
      );
    }
    return json(config);
  }

  // 1b. Public Live Server Status via mcstatus.io (45-60s cached, NEVER leaks IP/hostname)
  if (path === "/api/server-status" && method === "GET") {
    const [realUser, rules] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV)
    ]);
    const { effectiveUser } = await resolveEffectivePreviewUser(request, env, realUser);
    const maintVis = evaluateSectionVisibility(rules.site_maintenance, effectiveUser);
    if (!maintVis.visible) {
      const hiddenPayload: ServerStatusResponse = {
        visible: false,
        displayMode: maintVis.displayMode,
        ...(maintVis.displayMode === "notice"
          ? { messageZh: maintVis.messageZh, messageEn: maintVis.messageEn }
          : {})
      };
      return json(hiddenPayload);
    }

    const rawCached = await env.PORTAL_KV.get(SERVER_STATUS_CACHE_KEY);
    if (rawCached) {
      try {
        const cached = JSON.parse(rawCached) as {
          checkedAtMs: number;
          checkedAt: string;
          primary: ServerStatusNode;
          backup: ServerStatusNode;
        };
        if (cached && typeof cached.checkedAtMs === "number" && Date.now() - cached.checkedAtMs < SERVER_STATUS_FRESH_MS) {
          return json({
            visible: true,
            checkedAt: cached.checkedAt,
            cached: true,
            primary: cached.primary,
            backup: cached.backup
          } satisfies ServerStatusResponse);
        }
      } catch {
        // ignore corrupted cache
      }
    }

    const conn = await getServerConnection(env.PORTAL_KV);
    const [primary, backup] = await Promise.all([
      queryMcStatus(conn.address),
      queryMcStatus(conn.backupAddress)
    ]);
    const checkedAtMs = Date.now();
    const checkedAt = new Date(checkedAtMs).toISOString();

    await putKvWithTtl(
      env.PORTAL_KV,
      SERVER_STATUS_CACHE_KEY,
      JSON.stringify({ checkedAtMs, checkedAt, primary, backup }),
      SERVER_STATUS_KV_TTL_SECONDS
    );

    return json({
      visible: true,
      checkedAt,
      cached: false,
      primary,
      backup
    } satisfies ServerStatusResponse);
  }

  // 3. Public Pack Inventory (enforces site_maintenance, mods/resourcepacks & per-item visibility, teaser drafts, sorting & adjacent lock merging)
  if (path === "/api/pack" && method === "GET") {
    const force = url.searchParams.get("refresh") === "1";
    const [realUser, rules, displaySettings] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getPackDisplaySettings(env.PORTAL_KV)
    ]);
    const { effectiveUser } = await resolveEffectivePreviewUser(request, env, realUser);
    const maintVis = evaluateSectionVisibility(rules.site_maintenance, effectiveUser);
    if (!maintVis.visible) {
      return json({
        ...maintVis,
        visibility: { mods: maintVis, resourcepacks: maintVis },
        fetchedAt: new Date().toISOString(),
        cached: false,
        mods: [],
        resourcePacks: []
      });
    }

    const modsVis = evaluateSectionVisibility(rules.mods, effectiveUser);
    const rpVis = evaluateSectionVisibility(rules.resourcepacks, effectiveUser);
    if (!modsVis.visible && !rpVis.visible) {
      return json({
        ...modsVis,
        visibility: { mods: modsVis, resourcepacks: rpVis },
        fetchedAt: new Date().toISOString(),
        cached: false,
        mods: [],
        resourcePacks: []
      });
    }

    const allowForce = force && isStaff(realUser);
    const [inventory, modTeasers, rpTeasers] = await Promise.all([
      getPackInventory(env, allowForce),
      modsVis.visible ? listActiveTeaserDrafts(env.PORTAL_KV, "mod") : Promise.resolve([]),
      rpVis.visible ? listActiveTeaserDrafts(env.PORTAL_KV, "resourcepack") : Promise.resolve([])
    ]);

    // Teaser slots are shown to non-owners (and owners when previewing another role)
    const isViewingAsOwner = effectiveUser?.role === "owner";
    const modBuilt = modsVis.visible
      ? buildOrderedDisplayEntries({
          items: inventory.mods,
          settings: displaySettings,
          user: effectiveUser,
          kind: "mod",
          teasers: isViewingAsOwner ? [] : modTeasers
        })
      : { visibleItems: [], displayEntries: [] };
    const rpBuilt = rpVis.visible
      ? buildOrderedDisplayEntries({
          items: inventory.resourcePacks,
          settings: displaySettings,
          user: effectiveUser,
          kind: "resourcepack",
          teasers: isViewingAsOwner ? [] : rpTeasers
        })
      : { visibleItems: [], displayEntries: [] };

    const pinnedNotices: { mods?: PinnedNoticeBanner; resourcepacks?: PinnedNoticeBanner } = {};
    if (modsVis.visible && displaySettings.pinnedNoticeMods?.enabled) {
      pinnedNotices.mods = displaySettings.pinnedNoticeMods;
    }
    if (rpVis.visible && displaySettings.pinnedNoticeRps?.enabled) {
      pinnedNotices.resourcepacks = displaySettings.pinnedNoticeRps;
    }

    return json({
      visible: true,
      visibility: { mods: modsVis, resourcepacks: rpVis },
      sortMode: displaySettings.sortMode,
      mergeAdjacentLocked: displaySettings.mergeAdjacentLocked,
      categories: displaySettings.categories,
      ...(pinnedNotices.mods || pinnedNotices.resourcepacks ? { pinnedNotices } : {}),
      displayEntries: {
        mods: modBuilt.displayEntries,
        resourcePacks: rpBuilt.displayEntries
      },
      fetchedAt: inventory.fetchedAt,
      cached: inventory.cached,
      mods: modBuilt.visibleItems,
      resourcePacks: rpBuilt.visibleItems
    });
  }

  // 3b. Visibility-driven Server Connection Info (zero real address/note/helperUrl if masked)
  if (path === "/api/server-info" && method === "GET") {
    const [realUser, rules] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV)
    ]);
    const { effectiveUser: user } = await resolveEffectivePreviewUser(request, env, realUser);
    const vis = getEffectiveSectionVisibility(rules, "server_connection", user);
    if (!vis.visible) {
      return json(vis);
    }

    const conn = await getServerConnection(env.PORTAL_KV);
    const full: ServerConnectionResponse = {
      authorized: true,
      hasAddress: Boolean(conn.address),
      address: conn.address,
      backupAddress: conn.backupAddress,
      noteZh: conn.noteZh,
      noteEn: conn.noteEn,
      helperUrl: conn.helperUrl,
      updatedAt: conn.updatedAt,
      updatedBy: conn.updatedBy
    };
    return json(full);
  }

  // 4. Modrinth Search & Versions (public read-only helper with offset pagination)
  if (path === "/api/modrinth/search" && method === "GET") {
    const query = (url.searchParams.get("q") || "").trim();
    const type = url.searchParams.get("type") === "resourcepack" ? "resourcepack" : "mod";
    const only1194 = url.searchParams.get("only1194") !== "0";
    const limit = Number(url.searchParams.get("limit") || "15");
    const offset = Number(url.searchParams.get("offset") || "0");
    if (!query) {
      return json({ hits: [], total_hits: 0, offset: 0, limit: 15, hasMore: false });
    }
    const clientIp = request.headers.get("CF-Connecting-IP") || "local";
    const rl = await checkRateLimit(env.PORTAL_KV, `mr_search:${clientIp}`, 60, 60, 0);
    if (!rl.allowed) {
      return json(
        { error: `搜尋過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many searches, retry in ${rl.retryAfter}s.` },
        429
      );
    }
    const page = await searchModrinth({ query, type, only1194, limit, offset });
    return json(page);
  }

  const modrinthProjectVerMatch = path.match(/^\/api\/modrinth\/project\/([^/]+)\/versions$/);
  const modrinthLegacyVerMatch = path.match(/^\/api\/modrinth\/versions\/([^/]+)$/);
  const modrinthVerMatch = modrinthProjectVerMatch || modrinthLegacyVerMatch;
  if (modrinthVerMatch && method === "GET") {
    const idOrSlug = decodeURIComponent(modrinthVerMatch[1]).trim();
    if (!idOrSlug || idOrSlug.includes("..")) {
      return json({ error: "無效的 Modrinth 專案代號 / Invalid Modrinth project ID or slug." }, 400);
    }
    const type = url.searchParams.get("type") === "resourcepack" ? "resourcepack" : "mod";
    const only1194 = url.searchParams.get("only1194") !== "0";
    const slug = url.searchParams.get("slug") || undefined;
    const versions = await fetchModrinthVersions(idOrSlug, type, type === "mod" ? true : only1194, slug);
    return json({ projectId: idOrSlug, slug: slug || idOrSlug, type, versions });
  }

  // 5b. Public Changelog (plain-language KV summaries by default; raw Git commits restricted to owner devMode)
  if (path === "/api/changelog" && method === "GET") {
    const page = Number(url.searchParams.get("page") || "1");
    const perPage = Number(url.searchParams.get("per_page") || "20");
    const mode = url.searchParams.get("mode") || "summary";
    const [realUser, rules] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV)
    ]);
    const { effectiveUser: user } = await resolveEffectivePreviewUser(request, env, realUser);
    const maintVis = evaluateSectionVisibility(rules.site_maintenance, user);
    const modsVis = evaluateSectionVisibility(rules.mods, user);
    const rpVis = evaluateSectionVisibility(rules.resourcepacks, user);
    if (!maintVis.visible || (!modsVis.visible && !rpVis.visible)) {
      const mask = !maintVis.visible ? maintVis : modsVis;
      return json({
        ...mask,
        mode: "summary",
        items: [],
        total: 0,
        page: 1,
        perPage: 20,
        hasMore: false
      });
    }
    if (mode === "git") {
      if (!user || user.role !== "owner" || !user.devMode) {
        return json(
          { error: "僅限主管理員開啟開發者模式檢視 Git 提交紀錄 / Git commit history requires owner Developer Mode." },
          403
        );
      }
      const gitData = await getPackChangelog(env, page, perPage);
      return json(gitData);
    }
    const includeHidden = url.searchParams.get("include_hidden") === "1" && isStaff(user);
    const data = await listPublicChangelogs(env.PORTAL_KV, page, perPage, { includeHidden });
    return json(data);
  }

  return null;
}
