import React, { useEffect, useRef, useState } from "react";
import type { AdminUserRecord, Lang, PublicUser, UserStatus } from "../../shared/types";
import { api } from "../api";
import { loadImageFromFile } from "../avatarCrop";
import { getDict } from "../i18n";
import { AVATAR_PALETTE, Avatar, normalizeHexColor } from "./Avatar";
import { AvatarCropModal } from "./AvatarCropModal";
import { ImageIcon, LogOutIcon, RefreshIcon } from "./Icons";
import { ModalDialog } from "./ModalDialog";

export function generateStrongPassword(length = 12): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*?";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return pool[buf[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(8, length)) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export interface ProfileSettingsModalProps {
  open: boolean;
  mode: "self" | "owner-edit";
  lang: Lang;
  user: (PublicUser & { adminNote?: string }) | AdminUserRecord | null;
  isOffline?: boolean;
  clearingCache?: boolean;
  onClose: () => void;
  onUpdated: (updated: PublicUser & { adminNote?: string }) => void;
  onLogout?: () => void;
  onToggleDevMode?: (next: boolean) => void;
  onClearOfflineCache?: () => void;
  onToast: (msg: string, kind?: "ok" | "err") => void;
  focusPasswordSection?: boolean;
  focusMcIdSection?: boolean;
}

export function ProfileSettingsModal({
  open,
  mode,
  lang,
  user,
  isOffline = false,
  clearingCache = false,
  onClose,
  onUpdated,
  onLogout,
  onToggleDevMode,
  onClearOfflineCache,
  onToast,
  focusPasswordSection = false,
  focusMcIdSection = false
}: ProfileSettingsModalProps) {
  const t = getDict(lang);

  const [name, setName] = useState("");
  const [minecraftId, setMinecraftId] = useState("");
  const [email, setEmail] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [color, setColor] = useState(AVATAR_PALETTE[0]);
  const [hexInput, setHexInput] = useState(AVATAR_PALETTE[0]);
  const [avatarPreview, setAvatarPreview] = useState<string | null | undefined>(undefined);

  // Owner-edit specific state
  const [editRole, setEditRole] = useState<"member" | "admin">("member");
  const [editStatus, setEditStatus] = useState<UserStatus>("approved");
  const [ownerNewPwd, setOwnerNewPwd] = useState("");
  const [ownerMustChangePwd, setOwnerMustChangePwd] = useState(false);

  // Self password change state
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState("");

  // Crop modal state
  const [cropImage, setCropImage] = useState<HTMLImageElement | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const curPwdRef = useRef<HTMLInputElement | null>(null);
  const mcIdRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    const initColor = normalizeHexColor(user.avatarColor) || AVATAR_PALETTE[0];
    setName(user.displayName);
    setMinecraftId(user.minecraftId || "");
    setEmail(user.email || "");
    setAdminNote(user.adminNote || "");
    setColor(initColor);
    setHexInput(initColor);
    setAvatarPreview(undefined);
    setEditRole(user.role === "admin" ? "admin" : "member");
    setEditStatus(user.status);
    setOwnerNewPwd("");
    setOwnerMustChangePwd(Boolean(user.mustChangePassword));
    setCurPwd("");
    setNewPwd("");
    setConfirmPwd("");
    setError("");
    setPwdError("");
    setCropImage(null);
    setCropOpen(false);
  }, [open, user, mode]);

  useEffect(() => {
    if (open && focusPasswordSection && mode === "self") {
      const timer = window.setTimeout(() => {
        curPwdRef.current?.focus();
      }, 120);
      return () => window.clearTimeout(timer);
    }
    if (open && focusMcIdSection && mode === "self") {
      const timer = window.setTimeout(() => {
        mcIdRef.current?.focus();
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [open, focusPasswordSection, focusMcIdSection, mode]);

  const effectiveAvatarSrc = avatarPreview === undefined ? user?.avatarDataUrl : avatarPreview || undefined;

  const handleSelectColor = (hex: string) => {
    const norm = normalizeHexColor(hex);
    if (!norm) return;
    setColor(norm);
    setHexInput(norm);
  };

  const handleHexInputChange = (val: string) => {
    setHexInput(val);
    const norm = normalizeHexColor(val);
    if (norm) {
      setColor(norm);
    }
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    try {
      const img = await loadImageFromFile(file);
      setCropImage(img);
      setCropOpen(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Image load failed";
      setError(msg);
      onToast(msg, "err");
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const validHex = normalizeHexColor(hexInput);
    if (!validHex) {
      setError(lang === "zh" ? "請輸入有效的 #RRGGBB 色碼" : "Please enter a valid #RRGGBB hex color.");
      return;
    }
    const cleanMcId = minecraftId.trim();
    if (cleanMcId && !/^[A-Za-z0-9_]{3,16}$/.test(cleanMcId)) {
      setError(
        lang === "zh"
          ? "Minecraft 遊戲 ID 須為 3–16 位英文字母、數字或底線 (_)"
          : "Minecraft username must be 3–16 letters, numbers, or underscores (_)."
      );
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(lang === "zh" ? "請輸入有效的電郵地址" : "Please enter a valid email address.");
      return;
    }
    if (mode === "owner-edit" && ownerNewPwd && ownerNewPwd.length < 6) {
      setError(lang === "zh" ? "新密碼須至少 6 個字元" : "New password must be at least 6 characters.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (mode === "self") {
        const res = await api.updateProfile({
          displayName: name.trim(),
          avatarColor: validHex,
          minecraftId: cleanMcId || null,
          email: cleanEmail || null,
          ...(avatarPreview !== undefined ? { avatarDataUrl: avatarPreview } : {})
        });
        onUpdated(res.user);
        onToast(t.profileSavedToast, "ok");
        onClose();
      } else {
        const res = await api.adminEditUser(user.id, {
          displayName: name.trim(),
          avatarColor: validHex,
          minecraftId: cleanMcId || null,
          email: cleanEmail || null,
          adminNote: adminNote.trim() || null,
          ...(avatarPreview !== undefined ? { avatarDataUrl: avatarPreview } : {}),
          role: editStatus === "approved" ? editRole : "member",
          status: editStatus,
          ...(ownerNewPwd ? { newPassword: ownerNewPwd } : {}),
          mustChangePassword: ownerMustChangePwd
        });
        onUpdated(res.user);
        onToast(
          lang === "zh" ? `已儲存會員「${res.user.displayName}」設定` : `Saved settings for "${res.user.displayName}"`,
          "ok"
        );
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  const handleSelfChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPwd) {
      setPwdError(lang === "zh" ? "請輸入目前密碼" : "Current password is required.");
      return;
    }
    if (newPwd.length < 6) {
      setPwdError(lang === "zh" ? "新密碼須至少 6 個字元" : "New password must be at least 6 characters.");
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError(lang === "zh" ? "兩次輸入的新密碼不一致" : "New passwords do not match.");
      return;
    }
    setPwdSaving(true);
    setPwdError("");
    try {
      const res = await api.changePassword({
        currentPassword: curPwd,
        newPassword: newPwd
      });
      onUpdated(res.user);
      setCurPwd("");
      setNewPwd("");
      setConfirmPwd("");
      onToast(lang === "zh" ? "密碼已更新！" : "Password updated!", "ok");
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : "Password change failed");
    } finally {
      setPwdSaving(false);
    }
  };

  if (!user) return null;

  const modalTitle =
    mode === "owner-edit"
      ? lang === "zh"
        ? `編輯會員帳號 · ${user.displayName}`
        : `Edit Member · ${user.displayName}`
      : t.profileTitle;

  return (
    <>
      <ModalDialog open={open} onClose={onClose} title={modalTitle} closeLabel={t.close}>
        <div className="stack-md">
          {mode === "self" && user.mustChangePassword && (
            <div className="alert alert-warn" role="alert">
              <strong>
                {lang === "zh"
                  ? "管理員已要求你更改密碼。請先於下方「修改登入密碼」區塊設定新密碼。"
                  : "An admin requires you to change your password. Please set a new password below."}
              </strong>
            </div>
          )}

          <form className="stack-md" onSubmit={handleSaveProfile}>
            <div className="profile-header-meta">
              <p className="muted-note">
                {mode === "owner-edit"
                  ? lang === "zh"
                    ? "主管理員可直接修改此會員的名稱、頭像、角色、狀態或重設密碼。"
                    : "Owner can directly edit this member's display name, avatar, role, status, or reset password."
                  : t.profileSubtitle}
              </p>
              {user.role === "owner" && <span className="badge badge-danger">{t.roleOwnerBadge}</span>}
              {user.role === "admin" && <span className="badge badge-both">{t.roleAdminBadge}</span>}
              {user.status === "pending" && (
                <span className="badge badge-warn-subtle">{lang === "zh" ? "待批核" : "Pending"}</span>
              )}
              {user.status === "disabled" && (
                <span className="badge badge-danger">{lang === "zh" ? "已停用" : "Disabled"}</span>
              )}
            </div>

            <div className="profile-avatar-editor">
              <Avatar name={name || user.displayName} color={color} src={effectiveAvatarSrc} size={72} />
              <div className="profile-avatar-controls">
                <span className="profile-avatar-caption">{t.profileAvatarLabel}</span>
                <div className="row-gap wrap-row">
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    onChange={handlePickPhoto}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    disabled={isOffline}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImageIcon size={14} />
                    <span>{lang === "zh" ? "上傳並裁切相片" : "Upload & Crop"}</span>
                  </button>
                  {effectiveAvatarSrc && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-nowrap"
                      disabled={isOffline}
                      onClick={() => setAvatarPreview(null)}
                    >
                      <RefreshIcon size={13} />
                      <span>
                        {mode === "owner-edit"
                          ? lang === "zh"
                            ? "一鍵重設為預設頭像"
                            : "Reset to Default"
                          : t.profileResetAvatarBtn}
                      </span>
                    </button>
                  )}
                </div>
                <span className="muted-xs">
                  {lang === "zh"
                    ? "支援拖拉移位、1×–3× 縮放與 90° 旋轉，自動壓縮至 ≤ 32KB。"
                    : "Drag, zoom 1×–3×, rotate 90°; compressed to ≤ 32KB."}
                </span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="profile-display-name">{t.profileDisplayNameLabel}</label>
              <input
                id="profile-display-name"
                type="text"
                className="input"
                minLength={2}
                maxLength={20}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isOffline}
                required
              />
            </div>

            <div className="field-grid-2">
              <div className="field">
                <label htmlFor="profile-mc-id">
                  {lang === "zh" ? "Minecraft 遊戲 ID（選填）" : "Minecraft Username (Optional)"}
                </label>
                <input
                  ref={mcIdRef}
                  id="profile-mc-id"
                  type="text"
                  className="input mono"
                  maxLength={16}
                  spellCheck={false}
                  value={minecraftId}
                  onChange={(e) => setMinecraftId(e.target.value)}
                  disabled={isOffline}
                  placeholder={lang === "zh" ? "例如：Steve_257（供白名單核對）" : "e.g. Steve_257 (for whitelist)"}
                />
              </div>

              <div className="field">
                <label htmlFor="profile-email">
                  {lang === "zh" ? "電郵地址（選填，可用於登入）" : "Email Address (Optional, for sign-in)"}
                </label>
                <input
                  id="profile-email"
                  type="email"
                  className="input"
                  maxLength={120}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isOffline}
                  placeholder="name@example.com"
                />
              </div>
            </div>

            {!effectiveAvatarSrc && (
              <div className="field">
                <span>{t.profileColorLabel}</span>
                <div className="color-swatches" role="radiogroup" aria-label={t.profileColorLabel}>
                  {AVATAR_PALETTE.map((hex) => {
                    const selected = color.toUpperCase() === hex.toUpperCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={hex}
                        title={hex}
                        className={`color-swatch ${selected ? "selected" : ""}`}
                        style={{ backgroundColor: hex }}
                        disabled={isOffline}
                        onClick={() => handleSelectColor(hex)}
                      />
                    );
                  })}
                </div>
                <div className="avatar-custom-color-row">
                  <label className="avatar-color-picker-label" htmlFor="profile-custom-color">
                    <span>{lang === "zh" ? "自訂色盤" : "Custom"}</span>
                    <input
                      id="profile-custom-color"
                      type="color"
                      className="avatar-color-picker"
                      value={color}
                      disabled={isOffline}
                      onChange={(e) => handleSelectColor(e.target.value)}
                    />
                  </label>
                  <input
                    type="text"
                    className="input input-sm mono avatar-hex-input"
                    value={hexInput}
                    disabled={isOffline}
                    onChange={(e) => handleHexInputChange(e.target.value)}
                    placeholder="#1D4ED8"
                    maxLength={7}
                    aria-label={lang === "zh" ? "自訂色碼 #RRGGBB" : "Custom hex color #RRGGBB"}
                  />
                </div>
              </div>
            )}

            {mode === "owner-edit" && (
              <>
                <div className="field">
                  <label htmlFor="owner-edit-admin-note">
                    {lang === "zh" ? "管理員備註／稱呼（僅管理員可見）" : "Admin Note / Nickname (Admins only)"}
                  </label>
                  <input
                    id="owner-edit-admin-note"
                    type="text"
                    className="input"
                    maxLength={200}
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    disabled={isOffline}
                    placeholder={lang === "zh" ? "例如：WhatsApp 群組稱呼或白名單備註" : "e.g. group nickname or whitelist note"}
                  />
                </div>

                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="owner-edit-status">{lang === "zh" ? "帳號狀態" : "Account Status"}</label>
                    <select
                      id="owner-edit-status"
                      className="input"
                      value={editStatus}
                      onChange={(e) => {
                        const next = e.target.value as UserStatus;
                        setEditStatus(next);
                        if (next !== "approved") setEditRole("member");
                      }}
                    >
                      <option value="approved">{lang === "zh" ? "已批核 (approved)" : "Approved"}</option>
                      <option value="pending">{lang === "zh" ? "待審核 (pending)" : "Pending"}</option>
                      <option value="disabled">{lang === "zh" ? "已停用 (disabled)" : "Disabled"}</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="owner-edit-role">{lang === "zh" ? "帳號角色" : "Account Role"}</label>
                    <select
                      id="owner-edit-role"
                      className="input"
                      value={editStatus === "approved" ? editRole : "member"}
                      disabled={editStatus !== "approved"}
                      onChange={(e) => setEditRole(e.target.value as "member" | "admin")}
                    >
                      <option value="member">{lang === "zh" ? "一般會員 (member)" : "Member"}</option>
                      <option value="admin">{lang === "zh" ? "管理員 (admin)" : "Admin"}</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <div className="row-between">
                    <label htmlFor="owner-edit-pwd">
                      {lang === "zh" ? "重設密碼（選填，留空則不修改）" : "Reset Password (optional)"}
                    </label>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => setOwnerNewPwd(generateStrongPassword(12))}
                    >
                      {lang === "zh" ? "隨機產生高強度密碼" : "Generate Strong Password"}
                    </button>
                  </div>
                  <input
                    id="owner-edit-pwd"
                    type="text"
                    className="input mono"
                    autoComplete="new-password"
                    value={ownerNewPwd}
                    onChange={(e) => setOwnerNewPwd(e.target.value)}
                    placeholder={lang === "zh" ? "至少 6 字元，留空不變" : "Min 6 chars, leave blank to keep"}
                  />
                  <label className="checkbox-inline" style={{ marginTop: "0.35rem" }}>
                    <input
                      type="checkbox"
                      checked={ownerMustChangePwd}
                      onChange={(e) => setOwnerMustChangePwd(e.target.checked)}
                    />
                    <span>
                      {lang === "zh"
                        ? "要求下次／首次登入更改密碼"
                        : "Require password change on next login"}
                    </span>
                  </label>
                </div>
              </>
            )}

            {mode === "self" && user.role === "owner" && onToggleDevMode && (
              <div className="devmode-card">
                <label className="devmode-toggle-row">
                  <div className="min-w-0">
                    <strong>{t.devModeLabel}</strong>
                    <p className="muted-sm">{t.devModeHint}</p>
                  </div>
                  <input
                    type="checkbox"
                    className="switch-input"
                    checked={Boolean(user.devMode)}
                    onChange={(e) => onToggleDevMode(e.target.checked)}
                  />
                </label>
                {user.devMode && onClearOfflineCache && (
                  <div className="devmode-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary btn-nowrap"
                      disabled={clearingCache}
                      onClick={onClearOfflineCache}
                    >
                      <RefreshIcon size={13} />
                      <span>{t.clearOfflineCacheBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="alert alert-danger" role="alert">
                {error}
              </div>
            )}

            <div className="profile-modal-actions">
              <div className="row-gap wrap-row">
                <button type="submit" className="btn btn-primary btn-nowrap" disabled={saving || isOffline}>
                  {saving ? t.profileSaving : t.profileSaveBtn}
                </button>
                <button type="button" className="btn btn-ghost btn-nowrap" onClick={onClose}>
                  {t.cancel}
                </button>
              </div>
              {mode === "self" && onLogout && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger btn-nowrap"
                  onClick={onLogout}
                >
                  <LogOutIcon size={14} />
                  <span>{t.logoutBtn}</span>
                </button>
              )}
            </div>
          </form>

          {mode === "self" && user.role !== "owner" && (
            <form className="stack-sm profile-password-section" onSubmit={handleSelfChangePassword}>
              <h3 className="profile-sub-title">
                {lang === "zh" ? "修改登入密碼" : "Change Password"}
              </h3>
              <div className="field">
                <label htmlFor="self-cur-pwd">{lang === "zh" ? "目前密碼" : "Current Password"}</label>
                <input
                  ref={curPwdRef}
                  id="self-cur-pwd"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  value={curPwd}
                  disabled={isOffline}
                  onChange={(e) => setCurPwd(e.target.value)}
                  required
                />
              </div>
              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="self-new-pwd">
                    {lang === "zh" ? "新密碼（至少 6 字元）" : "New Password (min 6)"}
                  </label>
                  <input
                    id="self-new-pwd"
                    type="password"
                    className="input"
                    autoComplete="new-password"
                    minLength={6}
                    value={newPwd}
                    disabled={isOffline}
                    onChange={(e) => setNewPwd(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="self-confirm-pwd">
                    {lang === "zh" ? "確認新密碼" : "Confirm New Password"}
                  </label>
                  <input
                    id="self-confirm-pwd"
                    type="password"
                    className="input"
                    autoComplete="new-password"
                    minLength={6}
                    value={confirmPwd}
                    disabled={isOffline}
                    onChange={(e) => setConfirmPwd(e.target.value)}
                    required
                  />
                </div>
              </div>
              {pwdError && (
                <div className="alert alert-danger" role="alert">
                  {pwdError}
                </div>
              )}
              <div className="row-gap">
                <button type="submit" className="btn btn-secondary btn-sm" disabled={pwdSaving || isOffline}>
                  {pwdSaving ? "..." : lang === "zh" ? "更新密碼" : "Update Password"}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>

      <AvatarCropModal
        open={cropOpen}
        lang={lang}
        image={cropImage}
        onCancel={() => {
          setCropOpen(false);
          setCropImage(null);
        }}
        onApply={(dataUrl) => {
          setAvatarPreview(dataUrl);
          setCropOpen(false);
          setCropImage(null);
        }}
        onError={(msg) => {
          setError(msg);
          onToast(msg, "err");
        }}
      />
    </>
  );
}
