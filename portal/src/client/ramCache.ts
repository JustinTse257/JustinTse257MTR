import type {
  AdminUserRecord,
  ChangelogItem,
  DismissedCustomScanRecord,
  PackDraftItem,
  PublicChangelogEntry,
  ServerStatusResponse,
  TrashedSuggestionRecord
} from "../shared/types";

export type TrashedSuggestionView = TrashedSuggestionRecord & {
  expired: boolean;
  remainingDays: number;
};

export interface ChangelogCacheSlice<T> {
  items: T[];
  page: number;
  hasMore: boolean;
}

export interface AdminUsersCacheSlice {
  users: AdminUserRecord[];
  pendingCount: number;
}

interface RamCacheState {
  epoch: number;
  serverStatus: ServerStatusResponse | null;
  changelogSummary: ChangelogCacheSlice<PublicChangelogEntry> | null;
  changelogGit: ChangelogCacheSlice<ChangelogItem> | null;
  adminUsers: AdminUsersCacheSlice | null;
  adminDrafts: PackDraftItem[] | null;
  adminDismissedScans: DismissedCustomScanRecord[] | null;
  adminTrash: TrashedSuggestionView[] | null;
}

/**
 * Pure in-memory (RAM-only) tab-switch cache.
 * Strictly NEVER writes to localStorage, sessionStorage, IndexedDB, or Cache Storage.
 * Automatically resets on F5 reload, logout, or View As perspective switches.
 */
const state: RamCacheState = {
  epoch: 0,
  serverStatus: null,
  changelogSummary: null,
  changelogGit: null,
  adminUsers: null,
  adminDrafts: null,
  adminDismissedScans: null,
  adminTrash: null
};

export function getRamCacheEpoch(): number {
  return state.epoch;
}

export function clearAllRamCache(): void {
  state.epoch += 1;
  state.serverStatus = null;
  state.changelogSummary = null;
  state.changelogGit = null;
  state.adminUsers = null;
  state.adminDrafts = null;
  state.adminDismissedScans = null;
  state.adminTrash = null;
}

export function getCachedServerStatus(): ServerStatusResponse | null {
  return state.serverStatus;
}

export function setCachedServerStatus(value: ServerStatusResponse, expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.serverStatus = value;
}

export function getCachedChangelogSummary(): ChangelogCacheSlice<PublicChangelogEntry> | null {
  return state.changelogSummary;
}

export function setCachedChangelogSummary(
  value: ChangelogCacheSlice<PublicChangelogEntry>,
  expectedEpoch?: number
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.changelogSummary = value;
}

export function getCachedChangelogGit(): ChangelogCacheSlice<ChangelogItem> | null {
  return state.changelogGit;
}

export function setCachedChangelogGit(value: ChangelogCacheSlice<ChangelogItem>, expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.changelogGit = value;
}

export function getCachedAdminUsers(): AdminUsersCacheSlice | null {
  return state.adminUsers;
}

export function setCachedAdminUsers(value: AdminUsersCacheSlice, expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.adminUsers = value;
}

export function getCachedAdminDrafts(): PackDraftItem[] | null {
  return state.adminDrafts;
}

export function setCachedAdminDrafts(value: PackDraftItem[], expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.adminDrafts = value;
}

export function getCachedAdminDismissedScans(): DismissedCustomScanRecord[] | null {
  return state.adminDismissedScans;
}

export function setCachedAdminDismissedScans(value: DismissedCustomScanRecord[], expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.adminDismissedScans = value;
}

export function getCachedAdminTrash(): TrashedSuggestionView[] | null {
  return state.adminTrash;
}

export function setCachedAdminTrash(value: TrashedSuggestionView[], expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== state.epoch) return;
  state.adminTrash = value;
}
