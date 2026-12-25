import React, { useEffect, useMemo, useState } from "react";
import type {
  AdminVisibilityItem,
  Lang,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole,
  VisibilitySectionKey
} from "../../shared/types";
import { api } from "../api";
import { CheckIcon, LockIcon, RefreshIcon, ShieldIcon } from "./Icons";

interface AdminVisibilityPanelProps {
  lang: Lang;
  isOwner: boolean;
  users: PublicUser[];
  isOffline?: boolean;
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

const ROLE_LABELS: Record<VisibilityRole, { zh: string; en: string }> = {
  admin: { zh: "管理員 (Admin)", en: "Admin" },
  approved: { zh: "已批核會員", en: "Approved Member" },
  pending: { zh: "待批核會員", en: "Pending Member" },
  guest: { zh: "訪客 (未登入)", en: "Guest (Signed Out)" }
};

export function AdminVisibilityPanel({
  lang,
  isOwner,
  users,
  isOffline = false,
  onToast,
  onVisibilityChanged
}: AdminVisibilityPanelProps) {
  const [sections, setSections] = useState<AdminVisibilityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<VisibilitySectionKey | null>(null);
  const [memberPicker, setMemberPicker] = useState<Record<string, string>>({});

  const loadVisibility = async () => {
    setLoading(true);
    try {
      const res = await api.adminListVisibility();
      setSections(res.sections || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load visibility settings", "err");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVisibility();
  }, []);

  // Admin can only pick regular members (never admins or owner)
  const assignableUsers = useMemo(() => {
    return users.filter((u) => (isOwner ? u.role !== "owner" : u.role === "member"));
  }, [users, isOwner]);

  const userNameById = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const availableRoles: VisibilityRole[] = isOwner
    ? ["admin", "approved", "pending", "guest"]
    : ["approved", "pending", "guest"];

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

  const addUserToList = (section: VisibilitySectionKey, listKey: "allowUserIds" | "denyUserIds", userId: string) => {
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
    setMemberPicker((prev) => ({ ...prev, [`${section}:${listKey}`]: "" }));
  };

  const removeUserFromList = (
    section: VisibilitySectionKey,
    listKey: "allowUserIds" | "denyUserIds",
    userId: string
  ) => {
    patchLocal(section, (cur) => ({
      ...cur,
      [listKey]: (cur[listKey] || []).filter((id) => id !== userId)
    }));
  };

  const handleSaveSection = async (item: AdminVisibilityItem) => {
    if (item.readOnly) return;
    setSavingKey(item.section);
    try {
      const res = await api.adminUpdateVisibility(item.section, {
        enabled: item.enabled,
        displayMode: item.displayMode,
        messageZh: item.messageZh,
        messageEn: item.messageEn,
        allowedRoles: item.allowedRoles || [],
        allowUserIds: item.allowUserIds || [],
        denyUserIds: item.denyUserIds || []
      });
      setSections(res.sections || []);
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
    <section className="card stack-md">
      <div className="section-toolbar">
        <h2 className="section-title icon-heading">
          <ShieldIcon size={17} />
          <span>{lang === "zh" ? "頁面與區塊可見度設定 (Visibility)" : "Page & Section Visibility"}</span>
        </h2>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-nowrap"
          disabled={loading}
          onClick={() => void loadVisibility()}
        >
          <RefreshIcon size={13} />
          <span>{lang === "zh" ? "重新整理" : "Refresh"}</span>
        </button>
      </div>

      <p className="muted-sm" style={{ margin: 0 }}>
        {isOwner
          ? lang === "zh"
            ? "Owner 永遠豁免所有遮蓋與黑名單。關閉遮蓋時走既有邏輯；開啟後依序判定：黑名單封鎖 → 白名單放行 → 允許身份組放行 → 其餘遮蓋。後端 API 同步攔截零洩漏。"
            : "Owner is always exempt from all masks and deny lists. When enabled, evaluation order is: Deny User → Allow User → Allowed Roles → Masked. All backend APIs enforce zero data leakage."
          : lang === "zh"
            ? "可為已批核會員、待批核會員與訪客設定逐頁遮蓋與普通成員黑／白名單。開啟遮蓋時後端 API 會同步攔截真實資料。"
            : "Configure per-section visibility for approved members, pending accounts, guests, and regular member allow/deny lists. Backend APIs enforce zero data leakage."}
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
                  <div className="vis-admin-card-head">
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

            const allowPickKey = `${item.section}:allowUserIds`;
            const denyPickKey = `${item.section}:denyUserIds`;
            const allowIds = item.allowUserIds || [];
            const denyIds = item.denyUserIds || [];

            return (
              <article
                key={item.section}
                className={`vis-admin-card ${item.enabled ? "vis-admin-card-active" : ""}`}
              >
                <div className="vis-admin-card-head">
                  <div className="min-w-0">
                    <div className="row-gap wrap-row">
                      <strong>{lang === "zh" ? meta.zh : meta.en}</strong>
                      <span className={`badge ${item.enabled ? "badge-danger" : "badge-neutral"}`}>
                        {item.enabled
                          ? item.displayMode === "hidden"
                            ? lang === "zh"
                              ? "直接隱藏中"
                              : "Hidden"
                            : lang === "zh"
                              ? "提示鎖定中"
                              : "Notice Locked"
                          : lang === "zh"
                            ? "未開啟遮蓋"
                            : "Open (Default)"}
                      </span>
                    </div>
                    <p className="muted-sm" style={{ margin: "0.2rem 0 0" }}>
                      {lang === "zh" ? meta.descZh : meta.descEn}
                    </p>
                  </div>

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

                <div className="vis-admin-body stack-sm">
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
                            ? "提示鎖定（模糊假骨架＋磨砂玻璃卡）"
                            : "Notice Lock (Blurred Skeleton + Glass Card)"}
                        </option>
                        <option value="hidden">
                          {lang === "zh"
                            ? "直接隱藏（連入口與分頁完全隱藏）"
                            : "Hidden (Remove Nav / Cards Completely)"}
                        </option>
                      </select>
                    </div>

                    <div className="field">
                      <span>{lang === "zh" ? "開啟遮蓋時放行身份組" : "Allowed Roles (Bypass Mask)"}</span>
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

                  {item.displayMode === "notice" && (
                    <div className="field-grid-2">
                      <div className="field">
                        <label htmlFor={`vis-zh-${item.section}`}>
                          {lang === "zh" ? "中文鎖定提示字" : "Chinese Notice Message"}
                        </label>
                        <input
                          id={`vis-zh-${item.section}`}
                          type="text"
                          className="input input-sm"
                          maxLength={240}
                          value={item.messageZh}
                          onChange={(e) =>
                            patchLocal(item.section, (cur) => ({ ...cur, messageZh: e.target.value }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`vis-en-${item.section}`}>
                          {lang === "zh" ? "英文鎖定提示字" : "English Notice Message"}
                        </label>
                        <input
                          id={`vis-en-${item.section}`}
                          type="text"
                          className="input input-sm"
                          maxLength={240}
                          value={item.messageEn}
                          onChange={(e) =>
                            patchLocal(item.section, (cur) => ({ ...cur, messageEn: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  )}

                  {/* Per-user Allowlist & Denylist */}
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor={`vis-allow-${item.section}`}>
                        {lang === "zh" ? "個別成員白名單（優先於身份組封鎖）" : "Member Allowlist (Overrides Role Block)"}
                      </label>
                      <div className="row-gap">
                        <select
                          id={`vis-allow-${item.section}`}
                          className="input input-sm"
                          value={memberPicker[allowPickKey] || ""}
                          onChange={(e) => setMemberPicker((prev) => ({ ...prev, [allowPickKey]: e.target.value }))}
                        >
                          <option value="">
                            {lang === "zh" ? "選擇成員加入白名單..." : "Pick member to allow..."}
                          </option>
                          {assignableUsers
                            .filter((u) => !allowIds.includes(u.id))
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.displayName} ({u.role === "admin" ? "Admin" : u.status})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-xs btn-secondary btn-nowrap"
                          disabled={!memberPicker[allowPickKey]}
                          onClick={() =>
                            addUserToList(item.section, "allowUserIds", memberPicker[allowPickKey] || "")
                          }
                        >
                          + {lang === "zh" ? "加入" : "Add"}
                        </button>
                      </div>
                      {allowIds.length > 0 && (
                        <div className="vis-user-tags">
                          {allowIds.map((uid) => {
                            const found = userNameById.get(uid);
                            return (
                              <span key={uid} className="vis-user-tag vis-user-tag-allow">
                                <span>{found ? found.displayName : uid.slice(0, 8)}</span>
                                <button
                                  type="button"
                                  className="vis-user-tag-x"
                                  aria-label={lang === "zh" ? "移除白名單成員" : "Remove from allowlist"}
                                  onClick={() => removeUserFromList(item.section, "allowUserIds", uid)}
                                >
                                  ✕
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="field">
                      <label htmlFor={`vis-deny-${item.section}`}>
                        {lang === "zh" ? "個別成員黑名單（優先於身份組放行）" : "Member Denylist (Overrides Role Allow)"}
                      </label>
                      <div className="row-gap">
                        <select
                          id={`vis-deny-${item.section}`}
                          className="input input-sm"
                          value={memberPicker[denyPickKey] || ""}
                          onChange={(e) => setMemberPicker((prev) => ({ ...prev, [denyPickKey]: e.target.value }))}
                        >
                          <option value="">
                            {lang === "zh" ? "選擇成員加入黑名單..." : "Pick member to deny..."}
                          </option>
                          {assignableUsers
                            .filter((u) => !denyIds.includes(u.id))
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.displayName} ({u.role === "admin" ? "Admin" : u.status})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger btn-nowrap"
                          disabled={!memberPicker[denyPickKey]}
                          onClick={() =>
                            addUserToList(item.section, "denyUserIds", memberPicker[denyPickKey] || "")
                          }
                        >
                          + {lang === "zh" ? "封鎖" : "Deny"}
                        </button>
                      </div>
                      {denyIds.length > 0 && (
                        <div className="vis-user-tags">
                          {denyIds.map((uid) => {
                            const found = userNameById.get(uid);
                            return (
                              <span key={uid} className="vis-user-tag vis-user-tag-deny">
                                <span>{found ? found.displayName : uid.slice(0, 8)}</span>
                                <button
                                  type="button"
                                  className="vis-user-tag-x"
                                  aria-label={lang === "zh" ? "移除黑名單成員" : "Remove from denylist"}
                                  onClick={() => removeUserFromList(item.section, "denyUserIds", uid)}
                                >
                                  ✕
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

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
                          : lang === "zh"
                            ? "儲存此版塊設定"
                            : "Save Section"}
                      </span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
