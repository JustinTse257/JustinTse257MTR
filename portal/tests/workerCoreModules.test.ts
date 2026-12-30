import { describe, expect, it } from "vitest";
import * as kvModule from "../src/worker/kv";
import * as visibilityModule from "../src/worker/visibility";

const fsModId = "node:fs";
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
};

const LOCAL_IMPORT_OR_REEXPORT_RE = /(?:from|export\s+\*\s+from)\s+["'](\.[^"']+)["']/g;

function listTsFiles(dirUrl: URL): string[] {
  return readdirSync(dirUrl)
    .filter((f) => f.endsWith(".ts"))
    .sort();
}

function resolveLocalDep(
  entryName: string,
  subDirName: string,
  fromFile: string,
  specifier: string,
  fileSet: Set<string>
): string | null {
  let base: string | null = null;
  if (fromFile === entryName) {
    const prefix = `./${subDirName}/`;
    if (!specifier.startsWith(prefix)) return null;
    base = specifier.slice(prefix.length);
  } else {
    if (specifier === `../${subDirName}`) return entryName;
    if (!specifier.startsWith("./")) return null;
    base = specifier.slice("./".length);
  }
  for (const candidate of [base, `${base}.ts`]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function analyzeModuleGraph(entryName: string, subDirName: string, entryUrl: URL, subDirUrl: URL) {
  const moduleFiles = listTsFiles(subDirUrl);
  const fileSet = new Set<string>([entryName, ...moduleFiles]);
  const sources = new Map<string, string>([
    [entryName, readFileSync(entryUrl, "utf8")],
    ...moduleFiles.map((f) => [f, readFileSync(new URL(f, subDirUrl), "utf8")] as const)
  ]);

  const adjacency = new Map<string, string[]>();
  for (const [file, src] of sources.entries()) {
    const deps: string[] = [];
    for (const match of src.matchAll(LOCAL_IMPORT_OR_REEXPORT_RE)) {
      const resolved = resolveLocalDep(entryName, subDirName, file, match[1], fileSet);
      if (resolved) deps.push(resolved);
    }
    adjacency.set(file, [...new Set(deps)]);
  }

  // Reachability from barrel entry
  const visited = new Set<string>();
  const stack = [entryName];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of adjacency.get(cur) || []) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  const orphans = moduleFiles.filter((f) => !visited.has(f));

  // 3-color DFS cycle detection
  const color = new Map<string, number>();
  const cycles: string[] = [];
  function dfs(node: string, trail: string[]): void {
    color.set(node, 1);
    for (const next of adjacency.get(node) || []) {
      const state = color.get(next) || 0;
      if (state === 1) {
        const idx = trail.indexOf(next);
        cycles.push([...trail.slice(idx), next].join(" -> "));
      } else if (state === 0) {
        dfs(next, [...trail, next]);
      }
    }
    color.set(node, 2);
  }
  for (const node of fileSet) {
    if ((color.get(node) || 0) === 0) {
      dfs(node, [node]);
    }
  }

  return { moduleFiles, sources, orphans, cycles };
}

describe("portal worker core modules (kv & visibility)", () => {
  it("modularizes worker/kv.ts with zero orphan files, zero circular dependencies, and complete barrel exports", () => {
    const entryUrl = new URL("../src/worker/kv.ts", import.meta.url);
    const subDirUrl = new URL("../src/worker/kv/", import.meta.url);
    const { moduleFiles, sources, orphans, cycles } = analyzeModuleGraph("kv.ts", "kv", entryUrl, subDirUrl);

    expect(moduleFiles.length).toBeGreaterThanOrEqual(8);
    expect(orphans).toEqual([]);
    expect(cycles).toEqual([]);

    for (const file of moduleFiles) {
      expect(sources.get(file), `${file} must not import ../kv`).not.toMatch(/from\s+["']\.\.\/kv["']/);
    }

    const expectedKvExports = [
      "MIN_KV_TTL_SECONDS",
      "MAX_AVATAR_DATA_URL_BYTES",
      "clampKvTtl",
      "putKvWithTtl",
      "checkRateLimit",
      "normalizeDisplayName",
      "normalizeEmail",
      "toPublicUser",
      "toAdminUser",
      "toPublicAdmin",
      "validateDisplayName",
      "validateMinecraftId",
      "validateEmail",
      "validateAdminNote",
      "validateAvatarColor",
      "validateAvatarDataUrl",
      "getAdminProfile",
      "getUserIds",
      "getUserById",
      "getUserByDisplayName",
      "getUserByEmail",
      "getUserByLoginIdentifier",
      "listAllUsers",
      "createMemberUser",
      "updateMemberProfile",
      "updateAdminProfile",
      "buildUserAvatarLookup",
      "updateMemberStatus",
      "updateMemberRole",
      "resetMemberPassword",
      "changeMemberPassword",
      "ownerUpdateMemberUser",
      "deleteMemberUser",
      "AUTH_RELAY_TTL_MS",
      "createAuthRelayCode",
      "consumeAuthRelayCode",
      "appendAuditLog",
      "listAuditLogs",
      "getCustomDescriptions",
      "setCustomDescription",
      "getDismissedCustomScans",
      "listDismissedCustomScans",
      "dismissCustomScan",
      "restoreCustomScan",
      "buildPlainChangelogSummary",
      "appendPublicChangelog",
      "listPublicChangelogs",
      "unlockPublicChangelogsForSections",
      "deletePublicChangelogEntry",
      "DEFAULT_SERVER_NOTE_ZH",
      "DEFAULT_SERVER_NOTE_EN",
      "getServerConnection",
      "updateServerConnection",
      "LAUNCHER_VERIFIED_STATUS_KEY",
      "isValidLauncherVerifiedStatus",
      "getLauncherVerifiedStatus",
      "updateLauncherVerifiedStatus",
      "SITE_CONTENT_KEY",
      "normalizeSiteContent",
      "getSiteContent",
      "saveSiteContent",
      "TRASH_RETENTION_DAYS",
      "TRASH_RETENTION_MS",
      "listTrashedSuggestions",
      "getTrashedSuggestion",
      "upsertTrashedSuggestion",
      "removeTrashedSuggestion",
      "checkDailySuggestionUploadLimit",
      "MAX_FEEDBACK_ATTACHMENTS_PER_ITEM",
      "MAX_FEEDBACK_WEBP_BYTES",
      "MAX_FEEDBACK_OTHER_BYTES",
      "VALID_FEEDBACK_SUBTYPES",
      "VALID_ADMIN_REQUEST_TARGETS",
      "validateFeedbackAttachment",
      "saveFeedbackAttachment",
      "getFeedbackAttachmentMeta",
      "getFeedbackAttachmentBinary",
      "listFeedbackItems",
      "createFeedbackItem",
      "resolveFeedbackItem",
      "feedbackToSuggestionItem",
      "deleteFeedbackAttachment",
      "listPackDrafts",
      "getPackDraftById",
      "createPackDraft",
      "updatePackDraft",
      "archiveDraftPoll",
      "deletePackDraft",
      "resolveEffectivePollStatus",
      "listPublicDraftPolls",
      "listActiveTeaserDrafts",
      "voteOnDraftPoll",
      "commentOnDraftPoll",
      "cleanupDraftsAfterBatchPublish",
      "MAX_PENDING_QUEUE_ITEMS",
      "getPendingQueue",
      "savePendingQueue",
      "clearPendingQueue",
      "savePendingPublishRecord",
      "consumePendingPublishRecord"
    ];
    for (const key of expectedKvExports) {
      expect(key in kvModule, `Missing kv export: ${key}`).toBe(true);
    }
  });

  it("modularizes worker/visibility.ts with zero orphan files, zero circular dependencies, and complete barrel exports", () => {
    const entryUrl = new URL("../src/worker/visibility.ts", import.meta.url);
    const subDirUrl = new URL("../src/worker/visibility/", import.meta.url);
    const { moduleFiles, sources, orphans, cycles } = analyzeModuleGraph(
      "visibility.ts",
      "visibility",
      entryUrl,
      subDirUrl
    );

    expect(moduleFiles.length).toBeGreaterThanOrEqual(6);
    expect(orphans).toEqual([]);
    expect(cycles).toEqual([]);

    for (const file of moduleFiles) {
      expect(sources.get(file), `${file} must not import ../visibility`).not.toMatch(
        /from\s+["']\.\.\/visibility["']/
      );
    }

    const expectedVisibilityExports = [
      "ADMIN_MANAGEABLE_ROLES",
      "ALL_VISIBILITY_ROLES",
      "DEFAULT_MERGED_INSTALL_TERMINAL_EN",
      "DEFAULT_MERGED_INSTALL_TERMINAL_ZH",
      "DEFAULT_PACK_CATEGORIES",
      "DEFAULT_SERVER_CONN_ROLE_MESSAGES",
      "DEFAULT_SUGGESTION_BLOCKED_EN",
      "DEFAULT_SUGGESTION_BLOCKED_ZH",
      "DEFAULT_SUGGESTION_BOARD_SETTINGS",
      "DEFAULT_VISIBILITY_MESSAGES",
      "VISIBILITY_SECTIONS",
      "VISIBILITY_STORAGE_KEY",
      "isVisibilitySectionKey",
      "createDefaultVisibilityRule",
      "createDefaultVisibilityRules",
      "getVisibilityRules",
      "saveVisibilityRules",
      "resolveUserVisibilityRole",
      "resolveMaskedMessageForRole",
      "evaluateSectionVisibility",
      "getEffectiveSectionVisibility",
      "evaluateAllVisibility",
      "buildAdminVisibilityView",
      "updateVisibilityRule",
      "PACK_DISPLAY_STORAGE_KEY",
      "DEFAULT_ITEM_NOTICE_ZH",
      "DEFAULT_ITEM_NOTICE_EN",
      "DEFAULT_MERGED_LOCKED_TEMPLATE_ZH",
      "DEFAULT_MERGED_LOCKED_TEMPLATE_EN",
      "formatMergedLockedText",
      "cloneDefaultPackCategories",
      "sanitizePackCategories",
      "sanitizeItemCategories",
      "createDefaultPackDisplaySettings",
      "applyInstallTerminalMergePatch",
      "buildAdminInstallTerminalMergeView",
      "resolveInstallTerminalMergeForUser",
      "createDefaultPackItemRule",
      "getPackDisplaySettings",
      "savePackDisplaySettings",
      "evaluatePackItemVisibility",
      "buildOrderedDisplayEntries",
      "buildAdminPackItemEntries",
      "updatePackItemVisibilityRule",
      "batchUpdateVisibilityRules",
      "sanitizePinnedNoticeBanner",
      "sanitizeItemHighlightBadge",
      "resolveActiveItemHighlight",
      "SUGGESTION_BOARD_SETTINGS_KEY",
      "createDefaultSuggestionBoardSettings",
      "sanitizeSuggestionBoardSettings",
      "getSuggestionBoardSettings",
      "saveSuggestionBoardSettings",
      "canUserSubmitSuggestion",
      "shouldAnonymizeSuggestionForUser",
      "arePackDisplayGlobalSettingsEqual",
      "areSuggestionBoardSettingsEqual"
    ];
    for (const key of expectedVisibilityExports) {
      expect(key in visibilityModule, `Missing visibility export: ${key}`).toBe(true);
    }
  });
});
