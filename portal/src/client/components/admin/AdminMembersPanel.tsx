import React, { useMemo, useState } from "react";
import type { AdminUserRecord, Lang, PublicUser } from "../../../shared/types";
import { api } from "../../api";
import { getDict } from "../../i18n";
import { getRamCacheEpoch, setCachedAdminUsers } from "../../ramCache";
import { Avatar } from "../Avatar";
import {
  CheckIcon,
  CopyIcon,
  KeyIcon,
  RefreshIcon,
  ShieldIcon,
  TrashIcon
} from "../Icons";
import { ModalDialog } from "../ModalDialog";
import { generateStrongPassword, ProfileSettingsModal } from "../ProfileSettingsModal";
import type { CreatedCredentialsState } from "./adminTypes";

export interface UseAdminMembersArgs {
  lang: Lang;
  onPendingCountChange: (count: number) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminMembers({ lang, onPendingCountChange, onToast }: UseAdminMembersArgs) {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [onlyMissingMcId, setOnlyMissingMcId] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [usersLoading, setUsersLoading] = useState(false);

  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPwd, setResetPwd] = useState("");
  const [resetMustChangePwd, setResetMustChangePwd] = useState(false);
  const [ownerEditUser, setOwnerEditUser] = useState<AdminUserRecord | null>(null);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createDisplayName, setCreateDisplayName] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createInitialRole, setCreateInitialRole] = useState<"pending" | "approved" | "admin">("approved");
  const [createMustChangePwd, setCreateMustChangePwd] = useState(false);
  const [createUserBusy, setCreateUserBusy] = useState(false);
  const [createUserError, setCreateUserError] = useState("");
  const [createdCredentials, setCreatedCredentials] = useState<CreatedCredentialsState | null>(null);

  const loadUsers = async () => {
    const reqEpoch = getRamCacheEpoch();
    setUsersLoading(true);
    try {
      const res = await api.adminListUsers();
      if (getRamCacheEpoch() !== reqEpoch) return;
      setCachedAdminUsers({ users: res.users, pendingCount: res.pendingCount }, reqEpoch);
      setUsers(res.users);
      setPendingCount(res.pendingCount);
      onPendingCountChange(res.pendingCount);
    } catch (err) {
      if (getRamCacheEpoch() === reqEpoch) {
        onToast(err instanceof Error ? err.message : "Failed to load members", "err");
      }
    } finally {
      setUsersLoading(false);
    }
  };

  const handleApproveUser = async (u: PublicUser) => {
    try {
      await api.adminApproveUser(u.id);
      onToast(lang === "zh" ? `已批核會員「${u.displayName}」` : `Approved ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Approve failed", "err");
    }
  };

  const handleToggleUserRole = async (u: PublicUser) => {
    const nextRole = u.role === "admin" ? "member" : "admin";
    try {
      await api.adminSetUserRole(u.id, nextRole);
      onToast(
        lang === "zh"
          ? nextRole === "admin"
            ? `已將「${u.displayName}」設為管理員`
            : `已取消「${u.displayName}」嘅管理員權限`
          : nextRole === "admin"
            ? `Promoted ${u.displayName} to Admin`
            : `Revoked Admin role from ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Role update failed", "err");
    }
  };

  const handleToggleUserStatus = async (u: PublicUser) => {
    const next = u.status === "disabled" ? "approved" : "disabled";
    try {
      await api.adminSetUserStatus(u.id, next);
      onToast(
        lang === "zh"
          ? `已${next === "disabled" ? "停用" : "重新啟用"}「${u.displayName}」`
          : `${next === "disabled" ? "Disabled" : "Re-enabled"} ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Status update failed", "err");
    }
  };

  const handleDeleteUser = async (u: PublicUser) => {
    try {
      await api.adminDeleteUser(u.id);
      onToast(lang === "zh" ? `已刪除帳號「${u.displayName}」` : `Deleted ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Delete failed", "err");
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.adminResetPassword(resetTarget.id, resetPwd, resetMustChangePwd);
      onToast(
        lang === "zh" ? `已重設「${resetTarget.displayName}」密碼` : `Password reset for ${resetTarget.displayName}`,
        "ok"
      );
      setResetTarget(null);
      setResetPwd("");
      setResetMustChangePwd(false);
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Reset failed", "err");
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = createDisplayName.trim();
    if (!cleanName || createPassword.length < 6) {
      setCreateUserError(
        lang === "zh" ? "請填寫顯示名稱（2–20 字元）及至少 6 位密碼" : "Display name and min 6-char password required."
      );
      return;
    }
    setCreateUserBusy(true);
    setCreateUserError("");
    try {
      const res = await api.adminCreateUser({
        displayName: cleanName,
        password: createPassword,
        initialRole: createInitialRole,
        mustChangePassword: createMustChangePwd
      });
      const roleLabel =
        createInitialRole === "admin"
          ? lang === "zh"
            ? "管理員 (admin)"
            : "Admin"
          : createInitialRole === "pending"
            ? lang === "zh"
              ? "待審核會員 (pending)"
              : "Pending Member"
            : lang === "zh"
              ? "已批核會員 (approved)"
              : "Approved Member";
      setCreatedCredentials({
        displayName: res.user.displayName,
        password: createPassword,
        roleLabel
      });
      setCreateDisplayName("");
      setCreatePassword("");
      setCreateInitialRole("approved");
      setCreateMustChangePwd(false);
      onToast(
        lang === "zh" ? `已建立帳號「${res.user.displayName}」` : `Created account "${res.user.displayName}"`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      setCreateUserError(err instanceof Error ? err.message : "Create account failed");
    } finally {
      setCreateUserBusy(false);
    }
  };

  const pendingUsers = useMemo(() => users.filter((u) => u.status === "pending"), [users]);
  const otherUsers = useMemo(() => users.filter((u) => u.status !== "pending"), [users]);
  const filteredOtherUsers = useMemo(
    () => (onlyMissingMcId ? otherUsers.filter((u) => !u.minecraftId?.trim()) : otherUsers),
    [otherUsers, onlyMissingMcId]
  );
  const missingMcIdCount = useMemo(
    () => otherUsers.filter((u) => !u.minecraftId?.trim()).length,
    [otherUsers]
  );

  return {
    users,
    onlyMissingMcId,
    setOnlyMissingMcId,
    pendingCount,
    usersLoading,
    pendingUsers,
    otherUsers,
    filteredOtherUsers,
    missingMcIdCount,
    resetTarget,
    setResetTarget,
    resetPwd,
    setResetPwd,
    resetMustChangePwd,
    setResetMustChangePwd,
    ownerEditUser,
    setOwnerEditUser,
    createUserOpen,
    setCreateUserOpen,
    createDisplayName,
    setCreateDisplayName,
    createPassword,
    setCreatePassword,
    createInitialRole,
    setCreateInitialRole,
    createMustChangePwd,
    setCreateMustChangePwd,
    createUserBusy,
    createUserError,
    setCreateUserError,
    createdCredentials,
    setCreatedCredentials,
    loadUsers,
    handleApproveUser,
    handleToggleUserRole,
    handleToggleUserStatus,
    handleDeleteUser,
    handleResetPasswordSubmit,
    handleCreateUserSubmit
  };
}

export type AdminMembersState = ReturnType<typeof useAdminMembers>;

interface AdminMembersPanelProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  state: AdminMembersState;
  onCopy: (text: string, label?: string) => void;
}

export function AdminMembersPanel({
  lang,
  isOwner,
  isOffline,
  state,
  onCopy
}: AdminMembersPanelProps) {
  const t = getDict(lang);
  const {
    onlyMissingMcId,
    setOnlyMissingMcId,
    usersLoading,
    pendingUsers,
    otherUsers,
    filteredOtherUsers,
    missingMcIdCount,
    setResetTarget,
    setResetPwd,
    setResetMustChangePwd,
    setOwnerEditUser,
    setCreateUserOpen,
    setCreateDisplayName,
    setCreatePassword,
    setCreateInitialRole,
    setCreateMustChangePwd,
    setCreateUserError,
    setCreatedCredentials,
    loadUsers,
    handleApproveUser,
    handleToggleUserRole,
    handleToggleUserStatus,
    handleDeleteUser
  } = state;

  return (
    <section className="card stack-md">
      <div className="section-toolbar">
        <h2 className="section-title">
          {t.pendingMembersTitle} ({pendingUsers.length})
        </h2>
        <div className="row-gap wrap-row">
          {isOwner && (
            <button
              type="button"
              className="btn btn-sm btn-primary btn-nowrap"
              disabled={isOffline}
              onClick={() => {
                setCreateDisplayName("");
                setCreatePassword("");
                setCreateInitialRole("approved");
                setCreateMustChangePwd(false);
                setCreateUserError("");
                setCreatedCredentials(null);
                setCreateUserOpen(true);
              }}
            >
              <span>+ {lang === "zh" ? "直接建立帳號" : "Create Account"}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-nowrap"
            onClick={loadUsers}
            disabled={usersLoading}
          >
            <RefreshIcon size={13} />
            <span>{t.refresh}</span>
          </button>
        </div>
      </div>
      {pendingUsers.length === 0 ? (
        <p className="muted-note">{lang === "zh" ? "暫無待批核帳號。" : "No pending registrations."}</p>
      ) : (
        <div className="member-list">
          {pendingUsers.map((u) => (
            <div key={u.id} className="member-row member-row-pending">
              <div className="member-id">
                <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                <div className="min-w-0">
                  <div className="row-gap wrap-row">
                    <strong>{u.displayName}</strong>
                    {u.minecraftId && (
                      <span className="mcid-pill">
                        <span>MC: {u.minecraftId}</span>
                        <button
                          type="button"
                          className="btn-icon-xs"
                          onClick={() => onCopy(u.minecraftId!, "Minecraft ID")}
                          aria-label={lang === "zh" ? `複製 ${u.minecraftId}` : `Copy ${u.minecraftId}`}
                        >
                          <CopyIcon size={11} />
                        </button>
                      </span>
                    )}
                    {u.email && <span className="muted-xs mono">{u.email}</span>}
                  </div>
                  {u.adminNote && (
                    <div className="member-admin-note">
                      <strong>{lang === "zh" ? "管理備註：" : "Admin note: "}</strong>
                      <span>{u.adminNote}</span>
                    </div>
                  )}
                  <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                </div>
              </div>
              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-sm btn-success btn-nowrap"
                  disabled={isOffline}
                  onClick={() => handleApproveUser(u)}
                >
                  <CheckIcon size={13} />
                  <span>{t.approveBtn}</span>
                </button>
                {isOwner && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary btn-nowrap"
                      disabled={isOffline}
                      onClick={() => setOwnerEditUser(u)}
                    >
                      <span>{lang === "zh" ? "編輯" : "Edit"}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger btn-nowrap"
                      disabled={isOffline}
                      onClick={() => handleDeleteUser(u)}
                    >
                      <TrashIcon size={13} />
                      <span>{t.rejectDeleteBtn}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <hr className="divider" />
      <div className="section-toolbar">
        <h3 className="section-title-sm">
          {t.activeMembersTitle} ({filteredOtherUsers.length}
          {onlyMissingMcId ? ` / ${otherUsers.length}` : ""})
        </h3>
        <label className="check-inline muted-sm">
          <input
            type="checkbox"
            checked={onlyMissingMcId}
            onChange={(e) => setOnlyMissingMcId(e.target.checked)}
          />
          <span>
            {lang === "zh"
              ? `只顯示未填 MC ID (${missingMcIdCount})`
              : `Missing MC ID only (${missingMcIdCount})`}
          </span>
        </label>
      </div>
      {filteredOtherUsers.length === 0 ? (
        <p className="muted-note">
          {onlyMissingMcId
            ? lang === "zh"
              ? "全部已開通會員均已填寫 Minecraft 遊戲 ID。"
              : "All active members have set a Minecraft ID."
            : lang === "zh"
              ? "暫無已開通會員。"
              : "No active members yet."}
        </p>
      ) : (
        <div className="member-list">
          {filteredOtherUsers.map((u) => (
            <div key={u.id} className="member-row">
              <div className="member-id">
                <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                <div className="min-w-0">
                  <div className="row-gap wrap-row">
                    <strong>{u.displayName}</strong>
                    <span className={`badge ${u.status === "disabled" ? "badge-danger" : "badge-both"}`}>
                      {u.status === "disabled"
                        ? lang === "zh"
                          ? "已停用"
                          : "Disabled"
                        : lang === "zh"
                          ? "已啟用"
                          : "Active"}
                    </span>
                    {u.role === "admin" && (
                      <span className="badge badge-paxi">{t.roleAdminBadge}</span>
                    )}
                    {u.mustChangePassword && (
                      <span className="badge badge-warn-subtle">
                        {lang === "zh" ? "須改密碼" : "Must Change Pwd"}
                      </span>
                    )}
                    {u.minecraftId ? (
                      <span className="mcid-pill">
                        <span>MC: {u.minecraftId}</span>
                        <button
                          type="button"
                          className="btn-icon-xs"
                          onClick={() => onCopy(u.minecraftId!, "Minecraft ID")}
                          aria-label={lang === "zh" ? `複製 ${u.minecraftId}` : `Copy ${u.minecraftId}`}
                        >
                          <CopyIcon size={11} />
                        </button>
                      </span>
                    ) : (
                      <span className="badge badge-neutral">
                        {lang === "zh" ? "未填 MC ID" : "No MC ID"}
                      </span>
                    )}
                  </div>
                  {u.email && <div className="muted-xs mono">{u.email}</div>}
                  {u.adminNote && (
                    <div className="member-admin-note">
                      <strong>{lang === "zh" ? "管理備註：" : "Admin note: "}</strong>
                      <span>{u.adminNote}</span>
                    </div>
                  )}
                  <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                </div>
              </div>
              {isOwner && (
                <div className="row-gap wrap-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={isOffline}
                    onClick={() => setOwnerEditUser(u)}
                  >
                    <span>{lang === "zh" ? "編輯" : "Edit"}</span>
                  </button>
                  {u.status === "approved" && (
                    <button
                      type="button"
                      className={`btn btn-sm btn-nowrap ${u.role === "admin" ? "btn-ghost" : "btn-secondary"}`}
                      disabled={isOffline}
                      onClick={() => handleToggleUserRole(u)}
                    >
                      <ShieldIcon size={13} />
                      <span>{u.role === "admin" ? t.demoteAdminBtn : t.promoteAdminBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost btn-nowrap"
                    disabled={isOffline}
                    onClick={() => {
                      setResetTarget(u);
                      setResetPwd("");
                      setResetMustChangePwd(false);
                    }}
                  >
                    <KeyIcon size={13} />
                    <span>{t.resetPwdBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={isOffline}
                    onClick={() => handleToggleUserStatus(u)}
                  >
                    {u.status === "disabled" ? t.enableBtn : t.disableBtn}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger btn-nowrap"
                    disabled={isOffline}
                    onClick={() => handleDeleteUser(u)}
                    aria-label={t.rejectDeleteBtn}
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

interface AdminMembersModalsProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  state: AdminMembersState;
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function AdminMembersModals({
  lang,
  isOwner,
  isOffline,
  state,
  onRefreshAll,
  onToast
}: AdminMembersModalsProps) {
  const t = getDict(lang);
  const {
    resetTarget,
    setResetTarget,
    resetPwd,
    setResetPwd,
    resetMustChangePwd,
    setResetMustChangePwd,
    ownerEditUser,
    setOwnerEditUser,
    createUserOpen,
    setCreateUserOpen,
    createDisplayName,
    setCreateDisplayName,
    createPassword,
    setCreatePassword,
    createInitialRole,
    setCreateInitialRole,
    createMustChangePwd,
    setCreateMustChangePwd,
    createUserBusy,
    createUserError,
    createdCredentials,
    setCreatedCredentials,
    loadUsers,
    handleResetPasswordSubmit,
    handleCreateUserSubmit
  } = state;

  return (
    <>
      {/* Reset Member Password Modal (Owner-only) */}
      <ModalDialog
        open={Boolean(resetTarget)}
        title={`${t.resetPwdBtn}: ${resetTarget?.displayName || ""}`}
        onClose={() => {
          setResetTarget(null);
          setResetPwd("");
          setResetMustChangePwd(false);
        }}
        closeLabel={t.close}
      >
        {resetTarget && (
          <form className="stack-md" onSubmit={handleResetPasswordSubmit}>
            <div className="field">
              <div className="row-between">
                <label htmlFor="reset-pwd-input">{t.passwordLabel}</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setResetPwd(generateStrongPassword(12))}
                >
                  {lang === "zh" ? "隨機產生高強度密碼" : "Generate Strong Password"}
                </button>
              </div>
              <input
                id="reset-pwd-input"
                type="text"
                autoComplete="new-password"
                minLength={6}
                className="input mono"
                value={resetPwd}
                onChange={(e) => setResetPwd(e.target.value)}
                required
              />
            </div>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={resetMustChangePwd}
                onChange={(e) => setResetMustChangePwd(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "要求下次登入更改密碼 (mustChangePassword)"
                  : "Require password change on next login (mustChangePassword)"}
              </span>
            </label>
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={isOffline}>
                {t.resetPwdBtn}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => {
                  setResetTarget(null);
                  setResetPwd("");
                  setResetMustChangePwd(false);
                }}
              >
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Owner-only: Direct Create Account Modal + One-Time Copy Credentials */}
      <ModalDialog
        open={isOwner && createUserOpen}
        title={lang === "zh" ? "直接建立帳號（主管理員專屬）" : "Create Account (Owner Only)"}
        onClose={() => {
          setCreateUserOpen(false);
          setCreatedCredentials(null);
          setCreatePassword("");
        }}
        closeLabel={t.close}
      >
        {createdCredentials ? (
          <div className="stack-md">
            <div className="alert alert-warn">
              <strong>
                {lang === "zh"
                  ? "帳號已建立！以下密碼僅顯示此一次，關閉視窗後系統不再明文顯示。"
                  : "Account created! The plaintext password is shown once only and will not be displayed again after closing."}
              </strong>
            </div>
            <div className="copy-box">
              <p className="mono" style={{ whiteSpace: "pre-wrap", margin: 0 }}>
                {lang === "zh"
                  ? `帳號名稱：${createdCredentials.displayName}\n初始密碼：${createdCredentials.password}\n初始角色：${createdCredentials.roleLabel}`
                  : `Display Name: ${createdCredentials.displayName}\nPassword: ${createdCredentials.password}\nRole: ${createdCredentials.roleLabel}`}
              </p>
            </div>
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-primary btn-nowrap"
                onClick={async () => {
                  const text =
                    lang === "zh"
                      ? `JustinTse257MTR 網站登入資料\n帳號名稱：${createdCredentials.displayName}\n初始密碼：${createdCredentials.password}`
                      : `JustinTse257MTR Portal Login\nDisplay Name: ${createdCredentials.displayName}\nPassword: ${createdCredentials.password}`;
                  try {
                    await navigator.clipboard.writeText(text);
                    onToast(lang === "zh" ? "已一鍵複製帳密！" : "Copied credentials!", "ok");
                  } catch {
                    onToast(lang === "zh" ? "無法存取剪貼簿" : "Clipboard unavailable", "err");
                  }
                }}
              >
                <CopyIcon size={14} />
                <span>{lang === "zh" ? "一鍵複製帳密" : "Copy Credentials"}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => {
                  setCreatedCredentials(null);
                  setCreateUserOpen(false);
                }}
              >
                {t.close}
              </button>
            </div>
          </div>
        ) : (
          <form className="stack-md" onSubmit={handleCreateUserSubmit}>
            <div className="field">
              <label htmlFor="create-user-name">{t.displayNameLabel}</label>
              <input
                id="create-user-name"
                type="text"
                className="input"
                minLength={2}
                maxLength={20}
                value={createDisplayName}
                onChange={(e) => setCreateDisplayName(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <div className="row-between">
                <label htmlFor="create-user-pwd">{lang === "zh" ? "初始密碼" : "Initial Password"}</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setCreatePassword(generateStrongPassword(12))}
                >
                  {lang === "zh" ? "隨機產生高強度密碼" : "Generate Strong Password"}
                </button>
              </div>
              <input
                id="create-user-pwd"
                type="text"
                className="input mono"
                autoComplete="new-password"
                minLength={6}
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="create-user-role">{lang === "zh" ? "初始角色／狀態" : "Initial Role / Status"}</label>
              <select
                id="create-user-role"
                className="input"
                value={createInitialRole}
                onChange={(e) => setCreateInitialRole(e.target.value as "pending" | "approved" | "admin")}
              >
                <option value="approved">{lang === "zh" ? "已批核會員 (approved · 預設)" : "Approved Member (default)"}</option>
                <option value="pending">{lang === "zh" ? "待審核會員 (pending)" : "Pending Member"}</option>
                <option value="admin">{lang === "zh" ? "普通管理員 (admin)" : "Admin"}</option>
              </select>
            </div>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={createMustChangePwd}
                onChange={(e) => setCreateMustChangePwd(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "要求首次登入更改密碼 (mustChangePassword)"
                  : "Require password change on first login (mustChangePassword)"}
              </span>
            </label>

            {createUserError && (
              <div className="alert alert-danger" role="alert">
                {createUserError}
              </div>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={createUserBusy || isOffline}>
                {createUserBusy ? "..." : lang === "zh" ? "建立帳號" : "Create Account"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-nowrap"
                onClick={() => setCreateUserOpen(false)}
              >
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Owner-only: Direct Edit Member Modal (reuses ProfileSettingsModal with mode="owner-edit", hides Sign Out) */}
      <ProfileSettingsModal
        open={isOwner && Boolean(ownerEditUser)}
        mode="owner-edit"
        lang={lang}
        user={ownerEditUser}
        isOffline={isOffline}
        onClose={() => setOwnerEditUser(null)}
        onUpdated={() => {
          loadUsers();
          onRefreshAll();
        }}
        onToast={onToast}
      />
    </>
  );
}
