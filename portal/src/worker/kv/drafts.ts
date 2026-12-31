import { kvPutWithRetry } from "./shared";

// ─── Undecided / Draft Mods & Resource Packs (Isolated in PORTAL_KV) ────────

const PACK_DRAFTS_KEY = "admin:pack_drafts:v1";
const MAX_PACK_DRAFTS = 200;

async function readPackDraftsRaw(kv: KVNamespace): Promise<import("../../shared/types").PackDraftItem[]> {
  const raw = await kv.get(PACK_DRAFTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import("../../shared/types").PackDraftItem[]) : [];
  } catch {
    return [];
  }
}

export async function listPackDrafts(
  kv: KVNamespace,
  options?: { includeOwnerOnly?: boolean }
): Promise<import("../../shared/types").PackDraftItem[]> {
  const all = await readPackDraftsRaw(kv);
  const filtered = options?.includeOwnerOnly ? all : all.filter((d) => d.ownerOnly !== true);
  return filtered.sort((a, b) => (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || ""));
}

export async function getPackDraftById(
  kv: KVNamespace,
  id: string
): Promise<import("../../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  return all.find((d) => d.id === id) || null;
}

export async function createPackDraft(
  kv: KVNamespace,
  input: Omit<import("../../shared/types").PackDraftItem, "id" | "createdAt" | "updatedAt">
): Promise<import("../../shared/types").PackDraftItem> {
  const created = await createPackDraftsBatch(kv, [input]);
  return created[0];
}

/**
 * Creates multiple pack drafts in a single KV PUT against `admin:pack_drafts:v1`.
 */
export async function createPackDraftsBatch(
  kv: KVNamespace,
  inputs: Array<Omit<import("../../shared/types").PackDraftItem, "id" | "createdAt" | "updatedAt">>
): Promise<import("../../shared/types").PackDraftItem[]> {
  if (!Array.isArray(inputs) || inputs.length === 0) return [];
  const now = new Date().toISOString();
  const created: import("../../shared/types").PackDraftItem[] = inputs.map((input) => ({
    ...input,
    id: crypto.randomUUID(),
    ownerOnly: Boolean(input.ownerOnly),
    createdAt: now,
    updatedAt: now
  }));
  let all = await readPackDraftsRaw(kv);
  all = [...created, ...all];
  if (all.length > MAX_PACK_DRAFTS) {
    all = all.slice(0, MAX_PACK_DRAFTS);
  }
  await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(all));
  return created;
}

export async function updatePackDraft(
  kv: KVNamespace,
  id: string,
  patch: Partial<
    Pick<
      import("../../shared/types").PackDraftItem,
      | "name"
      | "url"
      | "sourceType"
      | "side"
      | "rpMode"
      | "optionDefault"
      | "optionDescription"
      | "descriptionZh"
      | "descriptionEn"
      | "notes"
      | "ownerOnly"
      | "visibility"
      | "teaserMessageZh"
      | "teaserMessageEn"
      | "pollExpiresAt"
      | "pollExpireAction"
      | "pollCleanupAction"
      | "pollStatus"
      | "pollArchivedAt"
      | "queuedForPublish"
    >
  >
): Promise<import("../../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const cur = all[idx];
  const nextOwnerOnly = patch.ownerOnly !== undefined ? Boolean(patch.ownerOnly) : cur.ownerOnly;
  const nextVisibility: import("../../shared/types").DraftVisibility = nextOwnerOnly
    ? "private"
    : patch.visibility !== undefined
      ? patch.visibility
      : cur.visibility || "private";

  const candidateWithoutTimestamp: import("../../shared/types").PackDraftItem = {
    ...cur,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.url !== undefined ? { url: patch.url } : {}),
    ...(patch.sourceType !== undefined ? { sourceType: patch.sourceType } : {}),
    ...(patch.side !== undefined ? { side: patch.side } : {}),
    ...(patch.rpMode !== undefined ? { rpMode: patch.rpMode } : {}),
    ...(patch.optionDefault !== undefined ? { optionDefault: patch.optionDefault } : {}),
    ...(patch.optionDescription !== undefined ? { optionDescription: patch.optionDescription } : {}),
    ...(patch.descriptionZh !== undefined ? { descriptionZh: patch.descriptionZh } : {}),
    ...(patch.descriptionEn !== undefined ? { descriptionEn: patch.descriptionEn } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    ownerOnly: nextOwnerOnly,
    visibility: nextVisibility,
    ...(patch.teaserMessageZh !== undefined ? { teaserMessageZh: patch.teaserMessageZh || undefined } : {}),
    ...(patch.teaserMessageEn !== undefined ? { teaserMessageEn: patch.teaserMessageEn || undefined } : {}),
    ...(patch.pollExpiresAt !== undefined ? { pollExpiresAt: patch.pollExpiresAt || undefined } : {}),
    ...(patch.pollExpireAction !== undefined ? { pollExpireAction: patch.pollExpireAction } : {}),
    ...(patch.pollCleanupAction !== undefined ? { pollCleanupAction: patch.pollCleanupAction } : {}),
    ...(patch.pollStatus !== undefined ? { pollStatus: patch.pollStatus } : {}),
    ...(patch.pollArchivedAt !== undefined ? { pollArchivedAt: patch.pollArchivedAt } : {}),
    ...(patch.queuedForPublish !== undefined ? { queuedForPublish: Boolean(patch.queuedForPublish) } : {})
  };
  if (JSON.stringify(cur) === JSON.stringify(candidateWithoutTimestamp)) {
    return cur;
  }
  const updated: import("../../shared/types").PackDraftItem = {
    ...candidateWithoutTimestamp,
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(all));
  return updated;
}

const ARCHIVED_POLLS_KEY = "admin:archived_polls:v1";
const MAX_ARCHIVED_POLLS = 100;

async function readArchivedPollsRaw(kv: KVNamespace): Promise<import("../../shared/types").PackDraftItem[]> {
  const raw = await kv.get(ARCHIVED_POLLS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import("../../shared/types").PackDraftItem[]) : [];
  } catch {
    return [];
  }
}

export async function archiveDraftPollsBatch(
  kv: KVNamespace,
  drafts: import("../../shared/types").PackDraftItem[]
): Promise<number> {
  const eligible = drafts.filter((d) => d.visibility === "feedback" && !d.ownerOnly);
  if (eligible.length === 0) return 0;
  const archived = await readArchivedPollsRaw(kv);
  const now = new Date().toISOString();
  for (const draft of eligible) {
    const existingIdx = archived.findIndex((p) => p.id === draft.id);
    const record: import("../../shared/types").PackDraftItem = {
      ...draft,
      url: "",
      attachmentAssetId: undefined,
      attachmentAssetName: undefined,
      attachmentReleaseTag: undefined,
      pollStatus: "archived",
      pollArchivedAt: now,
      updatedAt: now
    };
    if (existingIdx >= 0) archived[existingIdx] = record;
    else archived.unshift(record);
  }
  await kvPutWithRetry(kv, ARCHIVED_POLLS_KEY, JSON.stringify(archived.slice(0, MAX_ARCHIVED_POLLS)));
  return eligible.length;
}

export async function archiveDraftPoll(
  kv: KVNamespace,
  draft: import("../../shared/types").PackDraftItem
): Promise<void> {
  await archiveDraftPollsBatch(kv, [draft]);
}

export async function deletePackDraft(
  kv: KVNamespace,
  id: string
): Promise<import("../../shared/types").PackDraftItem | null> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const [removed] = all.splice(idx, 1);
  await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(all));
  return removed;
}

export function resolveEffectivePollStatus(
  draft: import("../../shared/types").PackDraftItem,
  nowMs = Date.now()
): "open" | "locked" | "archived" | "hidden" {
  if (draft.pollStatus === "archived") return "archived";
  if (draft.pollExpiresAt) {
    const expMs = Date.parse(draft.pollExpiresAt);
    if (!Number.isNaN(expMs) && nowMs >= expMs) {
      return draft.pollExpireAction === "hide" ? "hidden" : "locked";
    }
  }
  if (draft.pollStatus === "locked") return "locked";
  return "open";
}

function toPublicDraftPoll(
  draft: import("../../shared/types").PackDraftItem,
  viewerId: string | null,
  effectiveStatus: "open" | "locked" | "archived"
): import("../../shared/types").PublicDraftPoll {
  const upvoters = Array.isArray(draft.pollUpvoters) ? draft.pollUpvoters : [];
  const downvoters = Array.isArray(draft.pollDownvoters) ? draft.pollDownvoters : [];
  const comments = Array.isArray(draft.pollComments) ? draft.pollComments : [];
  let myVote: "up" | "down" | null = null;
  if (viewerId) {
    if (upvoters.includes(viewerId)) myVote = "up";
    else if (downvoters.includes(viewerId)) myVote = "down";
  }
  return {
    id: draft.id,
    kind: draft.kind,
    name: draft.name,
    side: draft.side,
    rpMode: draft.rpMode,
    descriptionZh: draft.descriptionZh,
    descriptionEn: draft.descriptionEn,
    notes: draft.notes,
    upvotes: upvoters.length,
    downvotes: downvoters.length,
    myVote,
    comments: comments.map((c) => ({
      id: c.id,
      userName: c.userName,
      userRole: c.userRole,
      text: c.text,
      createdAt: c.createdAt
    })),
    expiresAt: draft.pollExpiresAt,
    expireAction: draft.pollExpireAction === "hide" ? "hide" : "lock",
    effectiveStatus,
    archivedAt: draft.pollArchivedAt,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt
  };
}

export async function listPublicDraftPolls(
  kv: KVNamespace,
  viewerId: string | null,
  nowMs = Date.now()
): Promise<import("../../shared/types").PublicDraftPoll[]> {
  const [drafts, archived] = await Promise.all([readPackDraftsRaw(kv), readArchivedPollsRaw(kv)]);
  const out: import("../../shared/types").PublicDraftPoll[] = [];
  const seen = new Set<string>();

  for (const d of drafts) {
    if (d.ownerOnly || d.visibility !== "feedback") continue;
    const st = resolveEffectivePollStatus(d, nowMs);
    if (st === "hidden") continue;
    seen.add(d.id);
    out.push(toPublicDraftPoll(d, viewerId, st));
  }

  for (const a of archived) {
    if (seen.has(a.id) || a.ownerOnly) continue;
    out.push(toPublicDraftPoll(a, viewerId, "archived"));
  }

  return out;
}

export async function listActiveTeaserDrafts(
  kv: KVNamespace,
  kind: "mod" | "resourcepack",
  nowMs = Date.now()
): Promise<Array<{ id: string; messageZh?: string; messageEn?: string }>> {
  const drafts = await readPackDraftsRaw(kv);
  const out: Array<{ id: string; messageZh?: string; messageEn?: string }> = [];
  for (const d of drafts) {
    if (d.ownerOnly || d.kind !== kind || d.visibility !== "teaser") continue;
    if (d.pollExpiresAt) {
      const expMs = Date.parse(d.pollExpiresAt);
      if (!Number.isNaN(expMs) && nowMs >= expMs && d.pollExpireAction === "hide") {
        continue;
      }
    }
    out.push({
      id: d.id,
      messageZh: d.teaserMessageZh,
      messageEn: d.teaserMessageEn
    });
  }
  return out;
}

export async function voteOnDraftPoll(
  kv: KVNamespace,
  draftId: string,
  userId: string,
  vote: "up" | "down" | "clear",
  nowMs = Date.now()
): Promise<
  | { ok: true; poll: import("../../shared/types").PublicDraftPoll }
  | { ok: false; status: number; error: string }
> {
  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === draftId);
  if (idx === -1) return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  const draft = all[idx];
  if (draft.ownerOnly || draft.visibility !== "feedback") {
    return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  }
  const status = resolveEffectivePollStatus(draft, nowMs);
  if (status !== "open") {
    return { ok: false, status: 403, error: "此徵集已截止鎖定或已歸檔，無法投票 / Poll is closed." };
  }

  const up = new Set<string>(Array.isArray(draft.pollUpvoters) ? draft.pollUpvoters : []);
  const down = new Set<string>(Array.isArray(draft.pollDownvoters) ? draft.pollDownvoters : []);
  const prevVote: "up" | "down" | "none" = up.has(userId) ? "up" : down.has(userId) ? "down" : "none";
  if (prevVote === vote) {
    return { ok: true, poll: toPublicDraftPoll(draft, userId, "open") };
  }
  up.delete(userId);
  down.delete(userId);
  if (vote === "up") up.add(userId);
  else if (vote === "down") down.add(userId);

  const updated: import("../../shared/types").PackDraftItem = {
    ...draft,
    pollUpvoters: Array.from(up),
    pollDownvoters: Array.from(down),
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(all));
  return { ok: true, poll: toPublicDraftPoll(updated, userId, "open") };
}

export async function commentOnDraftPoll(
  kv: KVNamespace,
  draftId: string,
  actor: import("../../shared/types").PublicUser,
  text: string,
  nowMs = Date.now()
): Promise<
  | { ok: true; poll: import("../../shared/types").PublicDraftPoll }
  | { ok: false; status: number; error: string }
> {
  const cleanText = text.trim().slice(0, 300);
  if (!cleanText) return { ok: false, status: 400, error: "請輸入留言內容 / Comment text is required." };

  const all = await readPackDraftsRaw(kv);
  const idx = all.findIndex((d) => d.id === draftId);
  if (idx === -1) return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  const draft = all[idx];
  if (draft.ownerOnly || draft.visibility !== "feedback") {
    return { ok: false, status: 404, error: "找不到此徵集貼 / Poll not found." };
  }
  const status = resolveEffectivePollStatus(draft, nowMs);
  if (status !== "open") {
    return { ok: false, status: 403, error: "此徵集已截止鎖定或已歸檔，無法留言 / Poll is closed." };
  }

  const nextComments = [
    ...(Array.isArray(draft.pollComments) ? draft.pollComments : []),
    {
      id: crypto.randomUUID(),
      userId: actor.id,
      userName: actor.displayName,
      userRole: actor.role,
      text: cleanText,
      createdAt: new Date().toISOString()
    }
  ].slice(-100);

  const updated: import("../../shared/types").PackDraftItem = {
    ...draft,
    pollComments: nextComments,
    updatedAt: new Date().toISOString()
  };
  all[idx] = updated;
  await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(all));
  return { ok: true, poll: toPublicDraftPoll(updated, actor.id, "open") };
}

/**
 * Automatically archives or deletes feedback drafts matching published batch-sync operations.
 * Batches all poll archives into a single KV PUT against `admin:archived_polls:v1`.
 */
export async function cleanupDraftsAfterBatchPublish(
  kv: KVNamespace,
  ops: import("../../shared/types").BatchOperation[]
): Promise<{ archived: number; deleted: number }> {
  const publishedUrls = new Set<string>();
  const publishedNames = new Set<string>();
  for (const op of ops) {
    if ("url" in op && op.url) publishedUrls.add(op.url.trim());
    if ("name" in op && op.name) publishedNames.add(op.name.trim().toLowerCase());
  }
  if (publishedUrls.size === 0 && publishedNames.size === 0) {
    return { archived: 0, deleted: 0 };
  }

  const all = await readPackDraftsRaw(kv);
  const keep: import("../../shared/types").PackDraftItem[] = [];
  const toArchive: import("../../shared/types").PackDraftItem[] = [];
  let deletedCount = 0;

  for (const d of all) {
    const matched =
      (Boolean(d.url?.trim()) && publishedUrls.has(d.url.trim())) ||
      (Boolean(d.queuedForPublish) && publishedNames.has(d.name.trim().toLowerCase()));
    if (!matched) {
      keep.push(d);
      continue;
    }
    if (d.visibility === "feedback" && !d.ownerOnly && d.pollCleanupAction === "archive") {
      toArchive.push(d);
    } else {
      deletedCount += 1;
    }
  }

  const archivedCount = toArchive.length > 0 ? await archiveDraftPollsBatch(kv, toArchive) : 0;

  if (keep.length !== all.length) {
    await kvPutWithRetry(kv, PACK_DRAFTS_KEY, JSON.stringify(keep));
  }
  return { archived: archivedCount, deleted: deletedCount };
}
