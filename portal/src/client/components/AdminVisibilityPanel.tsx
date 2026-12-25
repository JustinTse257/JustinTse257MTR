import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AdminVisibilityItem,
  Lang,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "../../shared/types";
import {
  ADMIN_MANAGEABLE_ROLES,
  ALL_VISIBILITY_ROLES,
  DEFAULT_VISIBILITY_MESSAGES
} from "../../shared/visibilityDefaults";
import { api } from "../api";
import { CheckIcon, ChevronDownIcon, LockIcon, RefreshIcon, ShieldIcon } from "./Icons";

interface AdminVisibilityPanelProps {
  lang: Lang;
  isOwner: boolean;
  users: PublicUser[];
  isOffline?: boolean;
  onlineSyncVersion?: number;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onVisibilityChanged: () => void;
}

const SECTION_META: Record<
  VisibilitySectionKey,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  site_maintenance: {
    zh: "全站維護模式",
    en: "Site-Wide Maintenance",
    descZh: "保留登入／註冊入口，其餘所有受控頁面與 API 同步遮蓋",
    descEn: "Keeps sign-in / registration available while masking all controlled pages & APIs"
  },
  server_connection: {
    zh: "首頁伺服器連線位址卡",
    en: "Server Connection Card",
    descZh: "控制首頁伺服器 IP／備用位址卡片與 /api/server-info 回傳",
    descEn: "Controls the Server Connection card on Home and /api/server-info"
  },
  install_sync: {
    zh: "首頁一鍵同步指令卡",
    en: "One-Line Sync Instructions",
    descZh: "控制首頁 macOS / Windows 一鍵安裝指令區塊",
    descEn: "Controls the macOS / Windows one-line sync command section on Home"
  },
  mods: {
    zh: "模組清單頁",
    en: "Mods Inventory",
    descZh: "控制模組清單分頁與 /api/pack 模組資料回傳",
    descEn: "Controls the Mods inventory tab and /api/pack mods payload"
  },
  resourcepacks: {
    zh: "資源包清單頁",
    en: "Resource Packs Inventory",
    descZh: "控制資源包清單分頁與 /api/pack 資源包資料回傳",
    descEn: "Controls the Resource Packs tab and /api/pack resourcePacks payload"
  },
  suggestions: {
    zh: "建議板頁",
    en: "Suggestions Board",
    descZh: "控制建議板導覽列入口、頁面與 /api/suggestions 讀寫",
    descEn: "Controls the Suggestions navigation tab, page, and /api/suggestions endpoints"
  }
};

const ROLE_LABELS: Record<VisibilityRole, { zh: string; en: string; shortZh: string; shortEn: string }> = {
  admin: { zh: "管理員 (Admin)", en: "Admin", shortZh: "Admin", shortEn: "Admin" },
  approved: { zh: "已批核會員", en: "Approved Member", shortZh: "已批核", shortEn: "Approved" },
  pending: { zh: "待批核會員", en: "Pending Member", shortZh: "待批核", shortEn: "Pending" },
  guest: { zh: "訪客 (未登入)", en: "Guest (Signed Out)", shortZh: "訪客", shortEn: "Guest" }
};

function countRoleOverrides(roleMessages: VisibilityRoleMessages | undefined, roles: readonly VisibilityRole[]): number {
  if (!roleMessages) return 0;
  let count = 0;
  for (const role of roles) {
    const ov = roleMessages[role];
    if (ov && (ov.messageZh?.trim() || ov.messageEn?.trim())) {
      count += 1;
    }
  }
  return count;
}

export function buildVisibilitySummary(
  item: AdminVisibilityItem,
  lang: Lang,
  visibleRoles: readonly VisibilityRole[]
): string {
  const parts: string[] = [];
  if (item.enabled) {
    parts.push(lang === "zh" ? "已遮蓋" : "Masked");
    parts.push(
      item.displayMode === "hidden"
        ? lang === "zh"
          ? "直接隱藏"
          : "Hidden"
        : lang === "zh"
          ? "提示鎖定"
          : "Notice lock"
    );
    const allowed = (item.allowedRoles || []).filter((r) => visibleRoles.includes(r));
    if (allowed.length > 0) {
      const roleNames = allowed.map((r) => (lang === "zh" ? ROLE_LABELS[r].shortZh : ROLE_LABELS[r].shortEn));
      parts.push(lang === "zh" ? `放行 ${roleNames.join("、")}` : `Allow ${roleNames.join(", ")}`);
    } else {
      parts.push(lang === "zh" ? "無額外身份組放行" : "No role bypass");
    }
  } else {
    parts.push(lang === "zh" ? "未遮蓋" : "Open");
    parts.push(lang === "zh" ? "依預設權限顯示" : "Default access");
  }

  const exceptionCount = (item.allowUserIds?.length || 0) + (item.denyUserIds?.length || 0);
  if (exceptionCount > 0) {
    parts.push(lang === "zh" ? `${exceptionCount} 項成員例外` : `${exceptionCount} member exceptions`);
  }

  const overrideCount = countRoleOverrides(item.roleMessages, visibleRoles);
  if (overrideCount > 0) {
    parts.push(lang === "zh" ? `${overrideCount} 組自訂提示詞` : `${overrideCount} role overrides`);
  }

  return parts.join(" · ");
}

export function AdminVisibilityPanel({
  lang,
  isOwner,
  users,
  isOffline = false,
  onlineSyncVersion = 0,
  onToast,
  onVisibilityChanged
}: AdminVisibilityPanelProps) {
  const [sections, setSections] = useState<AdminVisibilityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<VisibilitySectionKey | null>(null);
  const [memberPicker, setMemberPicker] = useState<Record<string, string>>({});
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [resetPendingMap, setResetPendingMap] = useState<Record<string, boolean>>({});

  const loadVisibility = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminListVisibility();
      setSections(res.sections || []);
      setResetPendingMap({});
    } catch (err) {
      if (typeof navigator === "undefined" || navigator.onLine) {
        onToast(err instanceof Error ? err.message : "Failed to load visibility settings", "err");
      }
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadVisibility();
  }, [loadVisibility, onlineSyncVersion]);

  // Admin can only pick regular members (never admins or owner)
  const assignableUsers = useMemo(() => {
    return users.filter((u) => (isOwner ? u.role !== "owner" : u.role === "member"));
  }, [users, isOwner]);

  const userNameById = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const availableRoles: readonly VisibilityRole[] = isOwner ? ALL_VISIBILITY_ROLES : ADMIN_MANAGEABLE_ROLES;

  const editableSections = useMemo(() => sections.filter((s) => !s.readOnly), [sections]);
  const allExpanded =
    editableSections.length > 0 && editableSections.every((s) => Boolean(expandedMap[s.section]));

  const toggleAllExpanded = () => {
    const nextState = !allExpanded;
    const nextMap: Record<string, boolean> = {};
    for (const s of editableSections) {
      nextMap[s.section] = nextState;
    }
    setExpandedMap(nextMap);
  };

  const patchLocal = (section: VisibilitySectionKey, updater: (cur: AdminVisibilityItem) => AdminVisibilityItem) => {
    setSections((prev) => prev.map((s) => (s.section === section ? updater(s) : s)));
  };

  const toggleRole = (section: VisibilitySectionKey, role: VisibilityRole) => {
    patchLocal(section, (cur) => {
      const list = new Set(cur.allowedRoles || []);
      if (list.has(role)) list.delete(role);
      else list.add(role);
      return { ...cur, allowedRoles: Array.from(list) };
    });
  };

  const addUserException = (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => {
    if (!userId) return;
    const otherKey = listKey === "allowUserIds" ? "denyUserIds" : "allowUserIds";
    patchLocal(section, (cur) => {
      const target = new Set(cur[listKey] || []);
      const other = new Set(cur[otherKey] || []);
      target.add(userId);
      other.delete(userId);
      return {
        ...cur,
        [listKey]: Array.from(target),
        [otherKey]: Array.from(other)
      };
    });
    setMemberPicker((prev) => ({ ...prev, [section]: "" }));
  };

  const removeUserException = (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => {
    patchLocal(section, (cur) => ({
      ...cur,
      [listKey]: (cur[listKey] || []).filter((id) => id !== userId)
    }));
  };

  const updateRoleMessageField = (
    section: VisibilitySectionKey,
    role: VisibilityRole,
    field: "messageZh" | "messageEn",
    value: string
  ) => {
    setResetPendingMap((prev) => ({ ...prev, [section]: false }));
    patchLocal(section, (cur) => {
      const nextRoleMessages: VisibilityRoleMessages = { ...(cur.roleMessages || {}) };
      const existing = { ...(nextRoleMessages[role] || {}) };
      existing[field] = value;
      if (!existing.messageZh?.trim() && !existing.messageEn?.trim()) {
        delete nextRoleMessages[role];
      } else {
        nextRoleMessages[role] = existing;
      }
      return {
        ...cur,
        roleMessages: Object.keys(nextRoleMessages).length > 0 ? nextRoleMessages : undefined
      };
    });
  };

  const handleResetMessages = (section: VisibilitySectionKey) => {
    const def = DEFAULT_VISIBILITY_MESSAGES[section];
    patchLocal(section, (cur) => ({
      ...cur,
      messageZh: def.zh,
      messageEn: def.en,
      roleMessages: undefined
    }));
    setResetPendingMap((prev) => ({ ...prev, [section]: true }));
    onToast(
      lang === "zh"
        ? "已重設為預設中英文提示詞並清除覆寫（請按「儲存此版塊設定」套用）"
        : "Reset to default bilingual messages and cleared overrides (click Save to apply)",
      "ok"
    );
  };

  const handleSaveSection = async (item: AdminVisibilityItem) => {
    if (item.readOnly) return;
    // Never queue permission/visibility writes offline (prevents accidental overwrite on reconnect)
    if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      onToast(
        lang === "zh"
          ? "目前離線，權限與遮蓋設定寫入已暫停（不會離線排隊）"
          : "Currently offline — visibility changes are paused and will not be queued",
        "err"
      );
      return;
    }

    setSavingKey(item.section);
    try {
      let roleMessagesPayload:
        | Partial<Record<VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>>
        | null;

      if (resetPendingMap[item.section]) {
        // Owner clears everything; delegated admin only clears non-admin roles so owner's admin override stays intact
        roleMessagesPayload = isOwner
          ? null
          : { approved: null, pending: null, guest: null };
      } else {
        const cleaned: Partial<
          Record<VisibilityRole, { messageZh?: string | null; messageEn?: string | null } | null>
        > = {};
        for (const role of availableRoles) {
          const ov = item.roleMessages?.[role];
          const zh = ov?.messageZh?.trim() || "";
          const en = ov?.messageEn?.trim() || "";
          if (zh || en) {
            cleaned[role] = {
              messageZh: zh || null,
              messageEn: en || null
            };
          } else {
            cleaned[role] = null;
          }
        }
        roleMessagesPayload = cleaned;
      }

      const res = await api.adminUpdateVisibility(item.section, {
        enabled: item.enabled,
        displayMode: item.displayMode,
        messageZh: item.messageZh,
        messageEn: item.messageEn,
        roleMessages: roleMessagesPayload,
        allowedRoles: item.allowedRoles || [],
        allowUserIds: item.allowUserIds || [],
        denyUserIds: item.denyUserIds || []
      });
      setSections(res.sections || []);
      setResetPendingMap((prev) => ({ ...prev, [item.section]: false }));
      onVisibilityChanged();
      onToast(
        lang === "zh"
          ? `已儲存「${SECTION_META[item.section].zh}」可見度設定`
          : `Saved visibility settings for ${SECTION_META[item.section].en}`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save visibility rule", "err");
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <section className="card stack-md" aria-labelledby="vis-panel-heading">
      <div className="section-toolbar">
        <h2 id="vis-panel-heading" className="section-title icon-heading">
          <ShieldIcon size={17} />
          <span>{lang === "zh" ? "頁面與區塊可見度設定" : "Page & Section Visibility"}</span>
        </h2>
        <div className="row-gap wrap-row">
          {editableSections.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-secondary btn-nowrap"
              aria-expanded={allExpanded}
              onClick={toggleAllExpanded}
            >
              <span>
                {allExpanded
                  ? lang === "zh"
                    ? "全部收合"
                    : "Collapse All"
                  : lang === "zh"
                    ? "全部展開"
                    : "Expand All"}
              </span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-nowrap"
            disabled={loading || isOffline}
            onClick={() => void loadVisibility()}
          >
            <RefreshIcon size={13} />
            <span>{lang === "zh" ? "重新整理" : "Refresh"}</span>
          </button>
        </div>
      </div>

      <p className="muted-sm" style={{ margin: 0 }}>
        {isOwner
          ? lang === "zh"
            ? "Owner 永遠豁免所有遮蓋與封鎖。點擊版塊展開詳細設定；離線時不支援排隊寫入以防覆蓋。"
            : "Owner is always exempt from all masks and blocks. Click any section to expand; writes are never queued offline."
          : lang === "zh"
            ? "可為已批核會員、待批核會員與訪客設定逐頁遮蓋與普通成員例外。後端 API 同步攔截真實資料。"
            : "Configure per-section visibility for approved members, pending accounts, guests, and regular member exceptions."}
      </p>

      {loading && sections.length === 0 ? (
        <p className="muted-note">{lang === "zh" ? "載入中..." : "Loading..."}</p>
      ) : sections.length === 0 ? (
        <p className="muted-note">
          {lang === "zh" ? "目前沒有可管理的頁面可見度項目。" : "No visibility sections available."}
        </p>
      ) : (
        <div className="vis-admin-list">
          {sections.map((item) => {
            const meta = SECTION_META[item.section];
            if (item.readOnly) {
              return (
                <article key={item.section} className="vis-admin-card vis-admin-card-locked">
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
            const pickedUserId = memberPicker[item.section] || "";
            const isOpen = Boolean(expandedMap[item.section]);
            const summaryLine = buildVisibilitySummary(item, lang, availableRoles);
            const overrideCount = countRoleOverrides(item.roleMessages, availableRoles);
            const defMsg = DEFAULT_VISIBILITY_MESSAGES[item.section];

            return (
              <details
                key={item.section}
                className={`vis-admin-card vis-accordion-card ${item.enabled ? "vis-admin-card-active" : ""}`}
                open={isOpen}
                onToggle={(e) => {
                  const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                  setExpandedMap((prev) =>
                    prev[item.section] === nextOpen ? prev : { ...prev, [item.section]: nextOpen }
                  );
                }}
              >
                {/* Never place heading elements inside <summary> per HTML/a11y guidance */}
                <summary className="vis-accordion-summary">
                  <ChevronDownIcon size={16} className="vis-accordion-chevron" />
                  <div className="vis-accordion-summary-main min-w-0">
                    <div className="row-gap wrap-row">
                      <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
                      <span className={`badge ${item.enabled ? "badge-danger" : "badge-neutral"}`}>
                        {item.enabled
                          ? lang === "zh"
                            ? "已開啟"
                            : "Enabled"
                          : lang === "zh"
                            ? "已關閉"
                            : "Off"}
                      </span>
                    </div>
                    <p className="vis-summary-line muted-sm">{summaryLine}</p>
                  </div>
                </summary>

                <div className="vis-admin-body stack-sm">
                  <p className="muted-xs" style={{ margin: 0 }}>
                    {lang === "zh" ? meta.descZh : meta.descEn}
                  </p>

                  {/* Layer 2: Basic Settings */}
                  <details className="vis-sub-accordion" open>
                    <summary className="vis-sub-summary">
                      <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                      <span>{lang === "zh" ? "基本設定" : "Basic Settings"}</span>
                    </summary>

                    <div className="vis-sub-body stack-sm">
                      <div className="vis-enable-row">
                        <label className="vis-switch-label">
                          <span className="muted-sm">{lang === "zh" ? "開啟遮蓋" : "Enable Mask"}</span>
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

                      {/* Merged compact "成員例外" section */}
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
                            <option value="">
                              {lang === "zh" ? "選擇成員…" : "Select member…"}
                            </option>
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
                                      lang === "zh"
                                        ? `移除 ${label}（放行）`
                                        : `Remove ${label} (Allow)`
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
                                      lang === "zh"
                                        ? `移除 ${label}（封鎖）`
                                        : `Remove ${label} (Deny)`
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
                          <div className="field-grid-2">
                            <div className="field">
                              <label htmlFor={`vis-zh-${item.section}`}>
                                {lang === "zh" ? "預設中文鎖定提示字" : "Default Chinese Notice"}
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
                                {lang === "zh" ? "預設英文鎖定提示字" : "Default English Notice"}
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

                          {/* Layer 3: Per-role message overrides + One-click Reset */}
                          <details className="vis-sub-accordion vis-role-msg-accordion">
                            <summary className="vis-sub-summary">
                              <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                              <span>
                                {lang === "zh"
                                  ? "進階：按身份組覆寫提示詞"
                                  : "Advanced: Per-Role Notice Overrides"}
                              </span>
                              {overrideCount > 0 && (
                                <span className="badge badge-neutral">
                                  {lang === "zh" ? `${overrideCount} 組已自訂` : `${overrideCount} custom`}
                                </span>
                              )}
                            </summary>

                            <div className="vis-sub-body stack-sm">
                              <div className="vis-override-head">
                                <span className="muted-xs">
                                  {lang === "zh"
                                    ? "留空即自動繼承上方預設提示字；系統絕不向其他身份組洩漏設定。"
                                    : "Leave blank to inherit the default notice above. Other roles never receive these overrides."}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost btn-nowrap"
                                  onClick={() => handleResetMessages(item.section)}
                                >
                                  <RefreshIcon size={12} />
                                  <span>
                                    {lang === "zh"
                                      ? "一鍵重設為預設提示詞（Reset）"
                                      : "Reset to Default Notices"}
                                  </span>
                                </button>
                              </div>

                              <div className="vis-role-msg-list">
                                {availableRoles.map((role) => {
                                  const ov = item.roleMessages?.[role];
                                  return (
                                    <div key={role} className="vis-role-msg-row">
                                      <strong className="vis-role-msg-label">
                                        {lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}
                                      </strong>
                                      <div className="field-grid-2">
                                        <div className="field">
                                          <label htmlFor={`vis-role-zh-${item.section}-${role}`} className="muted-xs">
                                            {lang === "zh" ? "中文覆寫（選填）" : "Chinese override (optional)"}
                                          </label>
                                          <input
                                            id={`vis-role-zh-${item.section}-${role}`}
                                            type="text"
                                            className="input input-sm"
                                            maxLength={240}
                                            value={ov?.messageZh ?? ""}
                                            placeholder={
                                              lang === "zh"
                                                ? `留空繼承預設：${item.messageZh || defMsg.zh}`
                                                : `Inherits: ${item.messageZh || defMsg.zh}`
                                            }
                                            onChange={(e) =>
                                              updateRoleMessageField(item.section, role, "messageZh", e.target.value)
                                            }
                                          />
                                        </div>
                                        <div className="field">
                                          <label htmlFor={`vis-role-en-${item.section}-${role}`} className="muted-xs">
                                            {lang === "zh" ? "英文覆寫（選填）" : "English override (optional)"}
                                          </label>
                                          <input
                                            id={`vis-role-en-${item.section}-${role}`}
                                            type="text"
                                            className="input input-sm"
                                            maxLength={240}
                                            value={ov?.messageEn ?? ""}
                                            placeholder={
                                              lang === "zh"
                                                ? `留空繼承預設：${item.messageEn || defMsg.en}`
                                                : `Inherits: ${item.messageEn || defMsg.en}`
                                            }
                                            onChange={(e) =>
                                              updateRoleMessageField(item.section, role, "messageEn", e.target.value)
                                            }
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </details>
                        </>
                      )}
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
                      disabled={savingKey === item.section || isOffline}
                      onClick={() => void handleSaveSection(item)}
                    >
                      <CheckIcon size={13} />
                      <span>
                        {savingKey === item.section
                          ? lang === "zh"
                            ? "儲存中..."
                            : "Saving..."
                          : isOffline
                            ? lang === "zh"
                              ? "離線中（已暫停）"
                              : "Offline (Paused)"
                            : lang === "zh"
                              ? "儲存此版塊設定"
                              : "Save Section"}
                      </span>
                    </button>
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
