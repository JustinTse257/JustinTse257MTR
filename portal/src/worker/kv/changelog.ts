import { kvPutWithRetry } from "./shared";

// ─── Public Plain-Language Changelog (PORTAL_KV) ─────────────────────────────

const PUBLIC_CHANGELOG_KEY = "changelog:public:v1";
const MAX_PUBLIC_CHANGELOGS = 200;

function extractCleanItemName(op: import("../../shared/types").BatchOperation): string {
  if ("name" in op && op.name && op.name.trim()) {
    return op.name.trim();
  }
  if ("path" in op && op.path) {
    const base = op.path.split("/").pop() || op.path;
    return base.replace(/\.pw\.toml$/i, "").replace(/\.(jar|zip)$/i, "");
  }
  if ("from" in op && op.from) {
    const base = op.from.split("/").pop() || op.from;
    return base.replace(/\.pw\.toml$/i, "").replace(/\.zip$/i, "");
  }
  if ("url" in op && op.url) {
    try {
      const u = new URL(op.url);
      const seg = u.pathname.split("/").filter(Boolean).pop();
      if (seg) return decodeURIComponent(seg).replace(/\.(jar|zip)$/i, "");
    } catch {
      // ignore
    }
  }
  return "項目";
}

export function buildPlainChangelogSummary(ops: import("../../shared/types").BatchOperation[]): {
  changesZh: string[];
  changesEn: string[];
  summaryZh: string;
  summaryEn: string;
} | null {
  const changesZh: string[] = [];
  const changesEn: string[] = [];

  for (const op of ops) {
    const name = extractCleanItemName(op);

    switch (op.op) {
      case "modrinth_add": {
        if (op.meta_folder === "config/paxi/resourcepacks") {
          changesZh.push(`新增資源包（自動套用）：${name}`);
          changesEn.push(`Added auto-apply resource pack: ${name}`);
        } else if (op.meta_folder === "resourcepacks") {
          changesZh.push(`新增資源包（可選）：${name}`);
          changesEn.push(`Added optional resource pack: ${name}`);
        } else {
          changesZh.push(`新增 ${name}${op.optional ? "（可選）" : ""}`);
          changesEn.push(`Added ${name}${op.optional ? " (Optional)" : ""}`);
        }
        break;
      }
      case "curseforge_add":
      case "url_add_mod": {
        changesZh.push(`新增 ${name}${op.optional ? "（可選）" : ""}`);
        changesEn.push(`Added ${name}${op.optional ? " (Optional)" : ""}`);
        break;
      }
      case "url_add_rp_auto": {
        changesZh.push(`新增資源包（自動套用）：${name}`);
        changesEn.push(`Added auto-apply resource pack: ${name}`);
        break;
      }
      case "url_add_rp_optional": {
        changesZh.push(`新增資源包（可選）：${name}`);
        changesEn.push(`Added optional resource pack: ${name}`);
        break;
      }
      case "modrinth_update": {
        const ver = op.newVersion?.trim();
        changesZh.push(ver ? `更新 ${name} 至 ${ver}` : `更新 ${name}`);
        changesEn.push(ver ? `Updated ${name} to ${ver}` : `Updated ${name}`);
        break;
      }
      case "set_optional": {
        if (op.optional) {
          changesZh.push(`設為可選模組：${name}`);
          changesEn.push(`Marked as optional mod: ${name}`);
        } else {
          changesZh.push(`改為必裝模組：${name}`);
          changesEn.push(`Marked as required mod: ${name}`);
        }
        break;
      }
      case "move_rp": {
        if (op.to_mode === "auto") {
          changesZh.push(`移至進遊戲自動套用：${name}`);
          changesEn.push(`Moved to auto-apply: ${name}`);
        } else {
          changesZh.push(`移至預先下載（可選）：${name}`);
          changesEn.push(`Moved to pre-downloaded (optional): ${name}`);
        }
        break;
      }
      case "remove": {
        changesZh.push(`移除 ${name}`);
        changesEn.push(`Removed ${name}`);
        break;
      }
    }
  }

  if (changesZh.length === 0) return null;

  return {
    changesZh,
    changesEn,
    summaryZh: changesZh.join("、"),
    summaryEn: changesEn.join(", ")
  };
}

export async function appendPublicChangelog(
  kv: KVNamespace,
  ops: import("../../shared/types").BatchOperation[],
  options?: {
    hiddenUntilUnlocked?: boolean;
    lockedSections?: import("../../shared/types").VisibilitySectionKey[];
    publishId?: string;
  }
): Promise<import("../../shared/types").PublicChangelogEntry | null> {
  const built = buildPlainChangelogSummary(ops);
  if (!built) return null;

  const hiddenUntilUnlocked = Boolean(options?.hiddenUntilUnlocked);
  const lockedSections =
    hiddenUntilUnlocked && Array.isArray(options?.lockedSections) && options.lockedSections.length > 0
      ? Array.from(new Set(options.lockedSections))
      : undefined;

  const entry: import("../../shared/types").PublicChangelogEntry = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    summaryZh: built.summaryZh,
    summaryEn: built.summaryEn,
    changesZh: built.changesZh,
    changesEn: built.changesEn,
    ...(hiddenUntilUnlocked ? { hiddenUntilUnlocked: true } : {}),
    ...(lockedSections ? { lockedSections } : {}),
    ...(options?.publishId ? { publishId: options.publishId } : {})
  };

  let existing: import("../../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        existing = parsed as import("../../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    existing = [];
  }

  // Idempotency guard: if publishId already recorded, do not duplicate
  if (options?.publishId && existing.some((e) => e.publishId === options.publishId)) {
    return existing.find((e) => e.publishId === options.publishId) || entry;
  }

  existing.unshift(entry);
  if (existing.length > MAX_PUBLIC_CHANGELOGS) {
    existing = existing.slice(0, MAX_PUBLIC_CHANGELOGS);
  }
  await kvPutWithRetry(kv, PUBLIC_CHANGELOG_KEY, JSON.stringify(existing));
  return entry;
}

export async function listPublicChangelogs(
  kv: KVNamespace,
  page = 1,
  perPage = 20,
  options?: { includeHidden?: boolean }
): Promise<import("../../shared/types").PublicChangelogPageResponse> {
  const safePage = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  const safePerPage = Math.min(50, Math.max(1, Math.floor(Number.isFinite(perPage) ? perPage : 20)));

  let all: import("../../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    all = [];
  }

  const visible = options?.includeHidden ? all : all.filter((e) => e.hiddenUntilUnlocked !== true);
  const start = (safePage - 1) * safePerPage;
  const items = visible.slice(start, start + safePerPage);
  return {
    mode: "summary",
    items,
    total: visible.length,
    page: safePage,
    perPage: safePerPage,
    hasMore: start + items.length < visible.length
  };
}

/**
 * One-way irreversible unlock: when any visibility lock section transitions from enabled -> disabled,
 * remove those opened sections from hidden changelog entries. Once all locking sections for an entry
 * are cleared (or if legacy entry had no lockedSections list), permanently set hiddenUntilUnlocked = false
 * so re-enabling visibility masks later will NEVER re-hide previously unlocked entries.
 */
export async function unlockPublicChangelogsForSections(
  kv: KVNamespace,
  openedSections: import("../../shared/types").VisibilitySectionKey[]
): Promise<number> {
  if (!Array.isArray(openedSections) || openedSections.length === 0) return 0;
  const openedSet = new Set(openedSections);

  let all: import("../../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    return 0;
  }

  let modified = false;
  let unlockedCount = 0;

  const next = all.map((entry) => {
    if (entry.hiddenUntilUnlocked !== true) return entry;
    const prevLocked = Array.isArray(entry.lockedSections) ? entry.lockedSections : [];
    const remaining = prevLocked.filter((sec) => !openedSet.has(sec));
    if (remaining.length === 0) {
      modified = true;
      unlockedCount += 1;
      const { hiddenUntilUnlocked: _h, lockedSections: _l, ...rest } = entry;
      return { ...rest, hiddenUntilUnlocked: false };
    }
    if (remaining.length !== prevLocked.length) {
      modified = true;
      return { ...entry, lockedSections: remaining };
    }
    return entry;
  });

  if (modified) {
    await kvPutWithRetry(kv, PUBLIC_CHANGELOG_KEY, JSON.stringify(next));
  }
  return unlockedCount;
}

export async function deletePublicChangelogEntry(
  kv: KVNamespace,
  entryId: string
): Promise<import("../../shared/types").PublicChangelogEntry | null> {
  const cleanId = String(entryId || "").trim();
  if (!cleanId) return null;

  let all: import("../../shared/types").PublicChangelogEntry[] = [];
  try {
    const raw = await kv.get(PUBLIC_CHANGELOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        all = parsed as import("../../shared/types").PublicChangelogEntry[];
      }
    }
  } catch {
    return null;
  }

  const idx = all.findIndex((e) => e.id === cleanId);
  if (idx === -1) return null;
  const [removed] = all.splice(idx, 1);
  await kvPutWithRetry(kv, PUBLIC_CHANGELOG_KEY, JSON.stringify(all));
  return removed;
}
