import type {
  PackDisplaySettings,
  PublicUser,
  VisibilityRole,
  VisibilityRoleMessages
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH
} from "../../shared/visibilityDefaults";
import {
  type VisibilityRoleMessagePatch,
  resolveUserVisibilityRole,
  sanitizeRoleList,
  sanitizeRoleMessageOverride,
  sanitizeRoleMessages,
  stripAdminRoleMessage
} from "./helpers";

// ─── v1.7.1: Per-role merged install-terminal lock card ─────────────────────

export interface InstallTerminalMergePatch {
  mergeInstallTerminalLocks?: boolean;
  mergeInstallTerminalRoles?: string[];
  mergedInstallTerminalMessageZh?: string;
  mergedInstallTerminalMessageEn?: string;
  mergedInstallTerminalHideMessage?: boolean;
  mergedInstallTerminalShowAuthButtons?: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessagePatch | null;
}

export type InstallTerminalMergeStored = Pick<
  PackDisplaySettings,
  | "mergeInstallTerminalLocks"
  | "mergeInstallTerminalRoles"
  | "mergedInstallTerminalMessageZh"
  | "mergedInstallTerminalMessageEn"
  | "mergedInstallTerminalHideMessage"
  | "mergedInstallTerminalShowAuthButtons"
  | "mergedInstallTerminalRoleMessages"
>;

/**
 * Applies a merge-settings patch on top of the current settings.
 * Legacy settings (merge enabled but no roles stored) are treated as "merge for every role".
 * Non-owner admins can never touch the `admin` role selection or `admin` role message override.
 */
export function applyInstallTerminalMergePatch(
  current: PackDisplaySettings,
  patch: InstallTerminalMergePatch,
  isActorOwner: boolean
): InstallTerminalMergeStored {
  const currentRoles = Array.isArray(current.mergeInstallTerminalRoles)
    ? sanitizeRoleList(current.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];

  let nextRoles = currentRoles;
  if (patch.mergeInstallTerminalRoles !== undefined) {
    const sanitized = sanitizeRoleList(patch.mergeInstallTerminalRoles, []);
    if (isActorOwner) {
      nextRoles = sanitized;
    } else {
      const nonAdmin = sanitized.filter((r) => r !== "admin");
      nextRoles = currentRoles.includes("admin") ? ["admin", ...nonAdmin] : nonAdmin;
    }
  }

  let nextRoleMessages: VisibilityRoleMessages | undefined = sanitizeRoleMessages(
    current.mergedInstallTerminalRoleMessages
  );
  if (patch.mergedInstallTerminalRoleMessages === null) {
    if (isActorOwner) {
      nextRoleMessages = undefined;
    } else {
      const keepAdmin = sanitizeRoleMessageOverride(nextRoleMessages?.admin);
      nextRoleMessages = keepAdmin ? { admin: keepAdmin } : undefined;
    }
  } else if (
    patch.mergedInstallTerminalRoleMessages &&
    typeof patch.mergedInstallTerminalRoleMessages === "object"
  ) {
    const editable = isActorOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;
    const merged: VisibilityRoleMessages = {};
    const prevAdmin = sanitizeRoleMessageOverride(nextRoleMessages?.admin);
    if (!isActorOwner && prevAdmin) merged.admin = prevAdmin;
    for (const role of editable) {
      if (Object.prototype.hasOwnProperty.call(patch.mergedInstallTerminalRoleMessages, role)) {
        const rawVal = patch.mergedInstallTerminalRoleMessages[role];
        const cleaned = rawVal === null ? undefined : sanitizeRoleMessageOverride(rawVal);
        if (cleaned) merged[role] = cleaned;
      } else {
        const prev = sanitizeRoleMessageOverride(nextRoleMessages?.[role]);
        if (prev) merged[role] = prev;
      }
    }
    nextRoleMessages = Object.keys(merged).length > 0 ? merged : undefined;
  }

  return {
    mergeInstallTerminalLocks:
      patch.mergeInstallTerminalLocks !== undefined
        ? Boolean(patch.mergeInstallTerminalLocks)
        : Boolean(current.mergeInstallTerminalLocks),
    mergeInstallTerminalRoles: nextRoles,
    mergedInstallTerminalMessageZh:
      patch.mergedInstallTerminalMessageZh !== undefined
        ? String(patch.mergedInstallTerminalMessageZh).trim().slice(0, 240) || DEFAULT_MERGED_INSTALL_TERMINAL_ZH
        : current.mergedInstallTerminalMessageZh || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
    mergedInstallTerminalMessageEn:
      patch.mergedInstallTerminalMessageEn !== undefined
        ? String(patch.mergedInstallTerminalMessageEn).trim().slice(0, 240) || DEFAULT_MERGED_INSTALL_TERMINAL_EN
        : current.mergedInstallTerminalMessageEn || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
    mergedInstallTerminalHideMessage:
      patch.mergedInstallTerminalHideMessage !== undefined
        ? Boolean(patch.mergedInstallTerminalHideMessage)
        : Boolean(current.mergedInstallTerminalHideMessage),
    mergedInstallTerminalShowAuthButtons:
      patch.mergedInstallTerminalShowAuthButtons !== undefined
        ? Boolean(patch.mergedInstallTerminalShowAuthButtons)
        : Boolean(current.mergedInstallTerminalShowAuthButtons),
    ...(nextRoleMessages ? { mergedInstallTerminalRoleMessages: nextRoleMessages } : {})
  };
}

/** Full merge-settings payload for the admin API (owner sees every role; admins never see `admin`-role data). */
export function buildAdminInstallTerminalMergeView(
  settings: PackDisplaySettings,
  isActorOwner: boolean
): {
  mergeInstallTerminalLocks: boolean;
  mergedInstallTerminalMessageZh: string;
  mergedInstallTerminalMessageEn: string;
  mergeInstallTerminalRoles: VisibilityRole[];
  mergedInstallTerminalHideMessage: boolean;
  mergedInstallTerminalShowAuthButtons: boolean;
  mergedInstallTerminalRoleMessages?: VisibilityRoleMessages;
} {
  const roles = Array.isArray(settings.mergeInstallTerminalRoles)
    ? sanitizeRoleList(settings.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];
  const rawMsgs = sanitizeRoleMessages(settings.mergedInstallTerminalRoleMessages);
  const msgs = isActorOwner ? rawMsgs : stripAdminRoleMessage(rawMsgs);
  return {
    mergeInstallTerminalLocks: Boolean(settings.mergeInstallTerminalLocks),
    mergedInstallTerminalMessageZh: settings.mergedInstallTerminalMessageZh || DEFAULT_MERGED_INSTALL_TERMINAL_ZH,
    mergedInstallTerminalMessageEn: settings.mergedInstallTerminalMessageEn || DEFAULT_MERGED_INSTALL_TERMINAL_EN,
    mergeInstallTerminalRoles: isActorOwner ? roles : roles.filter((r) => r !== "admin"),
    mergedInstallTerminalHideMessage: Boolean(settings.mergedInstallTerminalHideMessage),
    mergedInstallTerminalShowAuthButtons: Boolean(settings.mergedInstallTerminalShowAuthButtons),
    ...(msgs ? { mergedInstallTerminalRoleMessages: msgs } : {})
  };
}

/**
 * Resolves the merged-lock settings for ONE viewer. `enabled` is true only when the master switch is on
 * and the viewer's role is selected; message is resolved per role (override → default). Zero leakage of other roles.
 */
export function resolveInstallTerminalMergeForUser(
  settings: PackDisplaySettings,
  user: PublicUser | null
): { enabled: boolean; messageZh: string; messageEn: string; hideMessage: boolean; showAuthButtons: boolean } {
  const role = resolveUserVisibilityRole(user);
  const roles = Array.isArray(settings.mergeInstallTerminalRoles)
    ? sanitizeRoleList(settings.mergeInstallTerminalRoles, [])
    : [...ALL_VISIBILITY_ROLES];
  const lookupRole: VisibilityRole = role === "owner" ? "admin" : role;
  const enabled = Boolean(settings.mergeInstallTerminalLocks) && roles.includes(lookupRole);
  const baseZh = settings.mergedInstallTerminalMessageZh?.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_ZH;
  const baseEn = settings.mergedInstallTerminalMessageEn?.trim() || DEFAULT_MERGED_INSTALL_TERMINAL_EN;
  const override = role === "owner" ? undefined : settings.mergedInstallTerminalRoleMessages?.[lookupRole];
  return {
    enabled,
    messageZh: override?.messageZh?.trim() || baseZh,
    messageEn: override?.messageEn?.trim() || baseEn,
    hideMessage: Boolean(settings.mergedInstallTerminalHideMessage),
    showAuthButtons: Boolean(settings.mergedInstallTerminalShowAuthButtons)
  };
}
