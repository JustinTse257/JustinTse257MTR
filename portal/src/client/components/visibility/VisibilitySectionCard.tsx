import React from "react";
import type {
  AdminVisibilityItem,
  Lang,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilitySectionKey
} from "../../../shared/types";
import { DEFAULT_VISIBILITY_MESSAGES } from "../../../shared/visibilityDefaults";
import { CheckIcon, ChevronDownIcon, LockIcon, RefreshIcon } from "../Icons";
import { RoleMessageTabs } from "./RoleMessageTabs";
import {
  buildVisibilitySummary,
  countRoleOverrides,
  ROLE_LABELS,
  SECTION_META
} from "./visibilityConstants";

export interface VisibilitySectionCardProps {
  item: AdminVisibilityItem;
  lang: Lang;
  writeDisabled: boolean;
  availableRoles: readonly VisibilityRole[];
  assignableUsers: PublicUser[];
  userNameById: Map<string, PublicUser>;
  pickedUserId: string;
  isOpen: boolean;
  isDirty: boolean;
  savingKey: VisibilitySectionKey | null;
  setExpandedMap: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setMemberPicker: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setResetPendingMap: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  patchLocal: (section: VisibilitySectionKey, updater: (cur: AdminVisibilityItem) => AdminVisibilityItem) => void;
  toggleRole: (section: VisibilitySectionKey, role: VisibilityRole) => void;
  addUserException: (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => void;
  removeUserException: (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => void;
  updateRoleMessageField: (
    section: VisibilitySectionKey,
    role: VisibilityRole,
    field: "messageZh" | "messageEn",
    value: string
  ) => void;
  handleResetMessages: (section: VisibilitySectionKey) => void;
  handleSaveSection: (item: AdminVisibilityItem) => Promise<void>;
}

export function VisibilitySectionCard({
  item,
  lang,
  writeDisabled,
  availableRoles,
  assignableUsers,
  userNameById,
  pickedUserId,
  isOpen,
  isDirty,
  savingKey,
  setExpandedMap,
  setMemberPicker,
  setResetPendingMap,
  patchLocal,
  toggleRole,
  addUserException,
  removeUserException,
  updateRoleMessageField,
  handleResetMessages,
  handleSaveSection
}: VisibilitySectionCardProps) {
  const meta = SECTION_META[item.section];
  if (item.readOnly) {
    return (
      <article className="vis-admin-card vis-admin-card-locked">
        <div className="vis-locked-row">
          <div className="min-w-0">
            <div className="row-gap wrap-row">
              <LockIcon size={15} />
              <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
              <span className="badge badge-warn-subtle">
                {lang === "zh" ? "唯讀已鎖定" : "Locked (Read-Only)"}
              </span>
            </div>
            <p className="muted-sm" style={{ margin: "0.25rem 0 0" }}>
              {lang === "zh" ? item.messageZh : item.messageEn}
            </p>
          </div>
        </div>
      </article>
    );
  }

  const allowIds = item.allowUserIds || [];
  const denyIds = item.denyUserIds || [];
  const summaryLine = buildVisibilitySummary(item, lang, availableRoles);
  const overrideCount = countRoleOverrides(item.roleMessages, availableRoles);
  const defMsg = DEFAULT_VISIBILITY_MESSAGES[item.section];

  return (
    <details
      className={`vis-admin-card vis-accordion-card ${item.enabled ? "vis-admin-card-active" : ""} ${isDirty ? "vis-admin-card-dirty" : ""}`}
      open={isOpen}
      onToggle={(e) => {
        const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
        setExpandedMap((prev) =>
          prev[item.section] === nextOpen ? prev : { ...prev, [item.section]: nextOpen }
        );
      }}
    >
      <summary className="vis-accordion-summary">
        <ChevronDownIcon size={16} className="vis-accordion-chevron" />
        <div className="vis-accordion-summary-main min-w-0">
          <div className="row-gap wrap-row">
            <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
            <span className={`badge ${item.enabled ? "badge-danger" : "badge-neutral"}`}>
              {item.enabled ? (lang === "zh" ? "已啟用遮蓋" : "Masking On") : lang === "zh" ? "正常公開" : "Public"}
            </span>
            {isDirty && (
              <span className="badge badge-warn-subtle">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          <p className="vis-summary-line muted-sm">{summaryLine}</p>
        </div>
      </summary>

      <div className="vis-admin-body stack-sm">
        <p className="muted-xs" style={{ margin: 0 }}>
          {lang === "zh" ? meta.descZh : meta.descEn}
        </p>

        <details className="vis-sub-accordion" open>
          <summary className="vis-sub-summary">
            <ChevronDownIcon size={14} className="vis-accordion-chevron" />
            <span>{lang === "zh" ? "基本設定" : "Basic Settings"}</span>
          </summary>

          <div className="vis-sub-body stack-sm">
            <fieldset className="vis-fieldset" disabled={writeDisabled}>
              <div className="vis-enable-row vis-enable-row-stack">
                <label className="vis-switch-label">
                  <span className="muted-sm">{lang === "zh" ? "啟用權限遮蓋" : "Enable Access Mask"}</span>
                  <input
                    type="checkbox"
                    className="switch-input"
                    checked={item.enabled}
                    onChange={(e) =>
                      patchLocal(item.section, (cur) => ({ ...cur, enabled: e.target.checked }))
                    }
                    {...({ switch: "" } as Record<string, string>)}
                  />
                </label>
                {item.section === "server_connection" && (
                  <p className="vis-ip-hint">
                    {lang === "zh"
                      ? "關閉遮蓋將向訪客公開伺服器 IP"
                      : "Turning off masking exposes the server IP to guests."}
                  </p>
                )}
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor={`vis-mode-${item.section}`}>
                    {lang === "zh" ? "無權限時顯示模式" : "Masked Display Mode"}
                  </label>
                  <select
                    id={`vis-mode-${item.section}`}
                    className="input input-sm"
                    value={item.displayMode}
                    onChange={(e) =>
                      patchLocal(item.section, (cur) => ({
                        ...cur,
                        displayMode: e.target.value as VisibilityDisplayMode
                      }))
                    }
                  >
                    <option value="notice">
                      {lang === "zh"
                        ? "提示鎖定（模糊骨架＋磨砂玻璃卡）"
                        : "Notice Lock (Blurred Skeleton + Glass Card)"}
                    </option>
                    <option value="hidden">
                      {lang === "zh"
                        ? "直接隱藏（完全移除入口）"
                        : "Hidden (Remove Nav / Cards Completely)"}
                    </option>
                  </select>
                </div>

                <div className="field">
                  <span>{lang === "zh" ? "放行身份組" : "Allowed Roles"}</span>
                  <div className="vis-role-chips">
                    {availableRoles.map((role) => {
                      const checked = (item.allowedRoles || []).includes(role);
                      return (
                        <label key={role} className="toggle-pill toggle-pill-xs">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRole(item.section, role)}
                          />
                          <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              {item.displayMode === "notice" && !item.hideMessage && (
                <>
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor={`vis-zh-${item.section}`}>
                        {lang === "zh" ? "預設中文提示文字" : "Default Chinese Notice"}
                      </label>
                      <input
                        id={`vis-zh-${item.section}`}
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={item.messageZh}
                        onChange={(e) => {
                          setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                          patchLocal(item.section, (cur) => ({ ...cur, messageZh: e.target.value }));
                        }}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`vis-en-${item.section}`}>
                        {lang === "zh" ? "預設英文提示文字" : "Default English Notice"}
                      </label>
                      <input
                        id={`vis-en-${item.section}`}
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={item.messageEn}
                        onChange={(e) => {
                          setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                          patchLocal(item.section, (cur) => ({ ...cur, messageEn: e.target.value }));
                        }}
                      />
                    </div>
                  </div>
                </>
              )}
            </fieldset>
          </div>
        </details>
        <details className="vis-sub-accordion vis-advanced-accordion">
          <summary className="vis-sub-summary">
            <ChevronDownIcon size={14} className="vis-accordion-chevron" />
            <span>{lang === "zh" ? "進階設定" : "Advanced Settings"}</span>
            {(allowIds.length + denyIds.length > 0 || overrideCount > 0) && (
              <span className="badge badge-neutral">
                {lang === "zh" ? "已自訂" : "Customized"}
              </span>
            )}
          </summary>
          <div className="vis-sub-body stack-sm">
            <fieldset className="vis-fieldset" disabled={writeDisabled}>
              <div className="field vis-exception-field">
                <label htmlFor={`vis-exc-${item.section}`}>
                  {lang === "zh" ? "成員例外" : "Member Exceptions"}
                </label>
                <div className="vis-exception-bar">
                  <select
                    id={`vis-exc-${item.section}`}
                    className="input input-sm vis-exception-select"
                    value={pickedUserId}
                    onChange={(e) =>
                      setMemberPicker((prev) => ({ ...prev, [item.section]: e.target.value }))
                    }
                  >
                    <option value="">{lang === "zh" ? "選擇成員…" : "Select member…"}</option>
                    {assignableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.role === "admin" ? "Admin" : u.status})
                      </option>
                    ))}
                  </select>
                  <div className="vis-exception-actions">
                    <button
                      type="button"
                      className="btn btn-xs btn-vis-allow btn-nowrap"
                      disabled={!pickedUserId}
                      onClick={() => addUserException(item.section, "allowUserIds", pickedUserId)}
                    >
                      {lang === "zh" ? "放行" : "Allow"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-danger btn-nowrap"
                      disabled={!pickedUserId}
                      onClick={() => addUserException(item.section, "denyUserIds", pickedUserId)}
                    >
                      {lang === "zh" ? "封鎖" : "Deny"}
                    </button>
                  </div>
                </div>
                {(allowIds.length > 0 || denyIds.length > 0) && (
                  <div className="vis-user-tags">
                    {allowIds.map((uid) => {
                      const found = userNameById.get(uid);
                      const label = found ? found.displayName : uid.slice(0, 8);
                      return (
                        <span key={`allow-${uid}`} className="vis-user-tag vis-user-tag-allow">
                          <span>{label}</span>
                          <button
                            type="button"
                            className="vis-user-tag-x"
                            aria-label={
                              lang === "zh" ? `移除 ${label}（放行）` : `Remove ${label} (Allow)`
                            }
                            onClick={() => removeUserException(item.section, "allowUserIds", uid)}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                    {denyIds.map((uid) => {
                      const found = userNameById.get(uid);
                      const label = found ? found.displayName : uid.slice(0, 8);
                      return (
                        <span key={`deny-${uid}`} className="vis-user-tag vis-user-tag-deny">
                          <span>{label}</span>
                          <button
                            type="button"
                            className="vis-user-tag-x"
                            aria-label={
                              lang === "zh" ? `移除 ${label}（封鎖）` : `Remove ${label} (Deny)`
                            }
                            onClick={() => removeUserException(item.section, "denyUserIds", uid)}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              {item.displayMode === "notice" && (
                <>
                  <div className="field">
                    <span>{lang === "zh" ? "鎖定卡樣式" : "Lock Card Style"}</span>
                    <label className="checkbox-row vis-hide-msg-toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(item.hideMessage)}
                        onChange={(e) => {
                          setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
                          patchLocal(item.section, (cur) => ({
                            ...cur,
                            hideMessage: e.target.checked
                          }));
                        }}
                      />
                      <span>
                        {lang === "zh"
                          ? "隱藏提示文字，僅顯示鎖頭與模糊遮罩"
                          : "Hide notice text (show lock icon & blur mask only)"}
                      </span>
                    </label>
                    <label className="checkbox-row vis-hide-msg-toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(item.showAuthButtons)}
                        onChange={(e) =>
                          patchLocal(item.section, (cur) => ({
                            ...cur,
                            showAuthButtons: e.target.checked
                          }))
                        }
                      />
                      <span>
                        {lang === "zh"
                          ? "對未登入訪客顯示登入／註冊按鈕"
                          : "Show Sign In / Register buttons to guests"}
                      </span>
                    </label>
                  </div>
                  {!item.hideMessage && (
                    <div className="field">
                      <span>{lang === "zh" ? "按身份組覆寫提示文字" : "Per-Role Notice Overrides"}</span>

                      <div className="vis-override-head">
                        <span className="muted-xs">
                          {lang === "zh"
                            ? "留空即自動繼承預設提示文字；系統絕不向其他身份組洩漏設定。"
                            : "Leave blank to inherit the default notice. Other roles never receive these overrides."}
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost btn-nowrap"
                          onClick={() => handleResetMessages(item.section)}
                        >
                          <RefreshIcon size={12} />
                          <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
                        </button>
                      </div>

                      <RoleMessageTabs
                        lang={lang}
                        roles={availableRoles}
                        idPrefix={`vis-role-${item.section}`}
                        getOverride={(role) => item.roleMessages?.[role]}
                        onChange={(role, field, value) => updateRoleMessageField(item.section, role, field, value)}
                        inheritZh={item.messageZh || defMsg.zh}
                        inheritEn={item.messageEn || defMsg.en}
                      />
                    </div>
                  )}
                </>
              )}
            </fieldset>
          </div>
        </details>

        <div className="vis-admin-footer">
          <span className="muted-xs">
            {item.updatedAt
              ? `${lang === "zh" ? "最後儲存：" : "Last saved: "}${new Date(item.updatedAt).toLocaleString()}${
                  item.updatedBy ? ` · ${item.updatedBy}` : ""
                }`
              : lang === "zh"
                ? "預設設定"
                : "Default settings"}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary btn-nowrap"
            disabled={writeDisabled || savingKey === item.section || !isDirty}
            onClick={() => void handleSaveSection(item)}
          >
            <CheckIcon size={13} />
            <span>
              {savingKey === item.section
                ? lang === "zh"
                  ? "儲存中..."
                  : "Saving..."
                : lang === "zh"
                  ? "儲存此版塊"
                  : "Save Section"}
            </span>
          </button>
        </div>
      </div>
    </details>
  );
}
