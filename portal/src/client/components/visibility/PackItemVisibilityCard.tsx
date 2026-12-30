import React from "react";
import type {
  AdminPackItemVisibilityEntry,
  HighlightTone,
  Lang,
  PackCategory,
  PackModItem,
  PackResourcePackItem,
  PackSortMode,
  PublicUser,
  VisibilityDisplayMode,
  VisibilityRole
} from "../../../shared/types";
import { HIGHLIGHT_PRESETS } from "../../../shared/visibilityDefaults";
import { CheckIcon, ChevronDownIcon, EditIcon, LockIcon, RefreshIcon, TrashIcon } from "../Icons";
import { DEFAULT_ITEM_EN, DEFAULT_ITEM_ZH, ROLE_LABELS } from "./visibilityConstants";
import type { DirectRemoveItemTarget, DragDropTarget, EditDescTarget } from "./visibilityTypes";

export interface PackItemVisibilityCardProps {
  entry: AdminPackItemVisibilityEntry;
  idx: number;
  totalFilteredCount: number;
  lang: Lang;
  writeDisabled: boolean;
  isDevMode: boolean;
  sortMode: PackSortMode;
  availableRoles: readonly VisibilityRole[];
  assignableUsers: PublicUser[];
  userNameById: Map<string, PublicUser>;
  categories: PackCategory[];
  modMeta?: PackModItem;
  rpMeta?: PackResourcePackItem;
  picked: string;
  isItemDirty: boolean;
  savingItemPath: string | null;
  selectedRemovePaths?: Record<string, boolean>;
  onToggleRemovePath?: (path: string, checked: boolean) => void;
  onEditDesc?: (target: EditDescTarget) => void;
  onMoveRpMode?: (rp: PackResourcePackItem) => void;
  onDirectRemoveItem?: (item: DirectRemoveItemTarget) => void;
  setItemMemberPicker: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setItemResetPending: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  patchPackItemLocal: (
    itemPath: string,
    updater: (cur: AdminPackItemVisibilityEntry) => AdminPackItemVisibilityEntry
  ) => void;
  handleSavePackItem: (entry: AdminPackItemVisibilityEntry) => Promise<void>;
  dragPath: string | null;
  dragOffsetY: number;
  dropTarget: DragDropTarget | null;
  itemRowRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
  moveItemOrder: (path: string, action: "up" | "down" | "top") => void;
  handleDragHandlePointerDown: (event: React.PointerEvent<HTMLButtonElement>, itemPath: string) => void;
  handleDragHandlePointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandlePointerUp: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandlePointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => void;
  handleDragHandleKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, itemPath: string) => void;
}

export function PackItemVisibilityCard({
  entry,
  idx,
  totalFilteredCount,
  lang,
  writeDisabled,
  isDevMode,
  sortMode,
  availableRoles,
  assignableUsers,
  userNameById,
  categories,
  modMeta,
  rpMeta,
  picked,
  isItemDirty,
  savingItemPath,
  selectedRemovePaths,
  onToggleRemovePath,
  onEditDesc,
  onMoveRpMode,
  onDirectRemoveItem,
  setItemMemberPicker,
  setItemResetPending,
  patchPackItemLocal,
  handleSavePackItem,
  dragPath,
  dragOffsetY,
  dropTarget,
  itemRowRefs,
  moveItemOrder,
  handleDragHandlePointerDown,
  handleDragHandlePointerMove,
  handleDragHandlePointerUp,
  handleDragHandlePointerCancel,
  handleDragHandleKeyDown
}: PackItemVisibilityCardProps) {
  const allowIds = entry.allowUserIds || [];
  const denyIds = entry.denyUserIds || [];
  const catObj = entry.categoryId ? categories.find((c) => c.id === entry.categoryId) : undefined;

  if (entry.readOnly) {
    return (
      <article className="vis-admin-card vis-admin-card-locked">
        <div className="row-gap wrap-row">
          <LockIcon size={14} />
          <strong>{entry.name}</strong>
          <span className="badge badge-warn-subtle">
            {lang === "zh" ? "唯讀已鎖定" : "Locked (Read-Only)"}
          </span>
        </div>
      </article>
    );
  }

  const isDragging = dragPath === entry.path;
  const isDropBefore = dropTarget?.path === entry.path && dropTarget.position === "before";
  const isDropAfter = dropTarget?.path === entry.path && dropTarget.position === "after";

  const cardNode = (
    <details
      className={`vis-admin-card vis-accordion-card ${entry.enabled ? "vis-admin-card-active" : ""} ${isItemDirty ? "vis-admin-card-dirty" : ""}`}
    >
      <summary className="vis-accordion-summary">
        <ChevronDownIcon size={15} className="vis-accordion-chevron" />
        <div className="vis-accordion-summary-main min-w-0">
          <div className="row-gap wrap-row">
            <strong>{entry.name}</strong>
            {entry.kind === "mod" && entry.side && (
              <span
                className={`badge ${
                  entry.side === "client"
                    ? "badge-client"
                    : entry.side === "server"
                      ? "badge-server"
                      : "badge-both"
                }`}
              >
                {entry.side === "client"
                  ? lang === "zh"
                    ? "客戶端"
                    : "Client"
                  : entry.side === "server"
                    ? lang === "zh"
                      ? "伺服器端"
                      : "Server"
                    : lang === "zh"
                      ? "客戶端及伺服器端"
                      : "Client & Server"}
              </span>
            )}
            {rpMeta && (
              <span className={`badge ${rpMeta.mode === "auto" ? "badge-paxi" : "badge-optional"}`}>
                {rpMeta.mode === "auto"
                  ? lang === "zh"
                    ? "自動套用"
                    : "Auto-Apply"
                  : lang === "zh"
                    ? "手動啟用"
                    : "Manual"}
              </span>
            )}
            {entry.optional && (
              <span className="badge badge-optional-mod">{lang === "zh" ? "可選" : "Optional"}</span>
            )}
            {catObj && (
              <span className="badge badge-category">
                {lang === "zh" ? catObj.nameZh : catObj.nameEn}
              </span>
            )}
            <span className={`badge ${entry.enabled ? "badge-danger" : "badge-neutral"}`}>
              {entry.enabled ? (lang === "zh" ? "已啟用遮蓋" : "Masking On") : lang === "zh" ? "正常公開" : "Public"}
            </span>
            {isItemDirty && (
              <span className="badge badge-warn-subtle">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          <p className="vis-summary-line muted-xs">
            {entry.enabled
              ? entry.displayMode === "hidden"
                ? lang === "zh"
                  ? "直接隱藏（不佔位）"
                  : "Hidden (no gap)"
                : lang === "zh"
                  ? "提示鎖定（可參與相鄰合併）"
                  : "Notice lock (mergeable)"
              : lang === "zh"
                ? "跟隨版塊可見度設定"
                : "Follows section visibility"}
            {modMeta?.versionLabel ? ` · ${modMeta.versionLabel}` : ""}
          </p>
        </div>
      </summary>

      <div className="vis-admin-body stack-sm">
        <fieldset className="vis-fieldset" disabled={writeDisabled}>
          {/* Unified Inventory Controls: Category Assignment & Quick Actions */}
          <div className="item-unified-controls">
            <label className="field" style={{ maxWidth: 260 }}>
              <span className="muted-xs">{lang === "zh" ? "所屬類別（儲存此項目生效）" : "Category (saved with item)"}</span>
              <select
                className="input input-sm"
                value={entry.categoryId || ""}
                onChange={(e) =>
                  patchPackItemLocal(entry.path, (cur) => ({ ...cur, categoryId: e.target.value }))
                }
              >
                <option value="">{lang === "zh" ? "未分類" : "Uncategorized"}</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {lang === "zh" ? cat.nameZh : cat.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <div className="row-gap wrap-row" style={{ alignItems: "flex-end" }}>
              {onToggleRemovePath && (
                <label className="check-inline muted-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedRemovePaths?.[entry.path])}
                    onChange={(e) => onToggleRemovePath(entry.path, e.target.checked)}
                  />
                  <span>{lang === "zh" ? "勾選批次刪除" : "Select to remove"}</span>
                </label>
              )}
              {onEditDesc && (modMeta || rpMeta) && (
                <button
                  type="button"
                  className="btn btn-xs btn-secondary btn-nowrap"
                  disabled={writeDisabled}
                  onClick={() => {
                    const m = modMeta || rpMeta!;
                    onEditDesc({
                      path: m.path,
                      name: m.name,
                      filename: m.filename,
                      kind: entry.kind,
                      side: modMeta?.side,
                      rpMode: rpMeta?.mode,
                      modrinthProjectId: m.modrinthProjectId,
                      modrinthVersionId: m.modrinthVersionId,
                      descriptionZh: m.descriptionZh,
                      descriptionEn: m.descriptionEn,
                      optional: m.optional,
                      optionalDefault: m.optionalDefault,
                      optionalDescription: m.optionalDescription
                    });
                  }}
                >
                  <EditIcon size={12} />
                  <span>{lang === "zh" ? "編輯設定與簡介" : "Edit Item"}</span>
                </button>
              )}
              {onMoveRpMode && rpMeta && (
                <button
                  type="button"
                  className="btn btn-xs btn-ghost btn-nowrap"
                  disabled={writeDisabled}
                  onClick={() => onMoveRpMode(rpMeta)}
                >
                  ⇄ {rpMeta.mode === "auto"
                    ? lang === "zh"
                      ? "改為手動啟用"
                      : "Switch to Manual"
                    : lang === "zh"
                      ? "改為自動套用"
                      : "Switch to Auto-Apply"}
                </button>
              )}
              {onDirectRemoveItem && (
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-nowrap"
                  disabled={writeDisabled}
                  onClick={() =>
                    onDirectRemoveItem({
                      path: entry.path,
                      name: entry.name,
                      kind: entry.kind,
                      side: modMeta?.side
                    })
                  }
                >
                  <TrashIcon size={12} />
                  <span>{lang === "zh" ? "移除" : "Remove"}</span>
                </button>
              )}
            </div>
            {isDevMode && (modMeta || rpMeta) && (
              <div className="dev-meta-line mono break-word">
                {entry.path} · {(modMeta || rpMeta)!.filename}
              </div>
            )}
          </div>

          {sortMode === "custom" && (
            <div className="row-gap wrap-row">
              <span className="muted-xs">{lang === "zh" ? "自訂位置：" : "Order:"}</span>
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                disabled={idx === 0}
                onClick={() => moveItemOrder(entry.path, "top")}
              >
                {lang === "zh" ? "置頂" : "Top"}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                disabled={idx === 0}
                onClick={() => moveItemOrder(entry.path, "up")}
              >
                {lang === "zh" ? "上移" : "Up"}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                disabled={idx === totalFilteredCount - 1}
                onClick={() => moveItemOrder(entry.path, "down")}
              >
                {lang === "zh" ? "下移" : "Down"}
              </button>
            </div>
          )}

          <div className="vis-enable-row">
            <label className="vis-switch-label">
              <span className="muted-sm">{lang === "zh" ? "啟用權限遮蓋" : "Enable Access Mask"}</span>
              <input
                type="checkbox"
                className="switch-input"
                checked={entry.enabled}
                onChange={(e) =>
                  patchPackItemLocal(entry.path, (cur) => ({ ...cur, enabled: e.target.checked }))
                }
                {...({ switch: "" } as Record<string, string>)}
              />
            </label>
          </div>

          <div className="field-grid-2">
            <div className="field">
              <label htmlFor={`item-mode-${entry.path}`}>
                {lang === "zh" ? "顯示模式" : "Display Mode"}
              </label>
              <select
                id={`item-mode-${entry.path}`}
                className="input input-sm"
                value={entry.displayMode}
                onChange={(e) =>
                  patchPackItemLocal(entry.path, (cur) => ({
                    ...cur,
                    displayMode: e.target.value as VisibilityDisplayMode
                  }))
                }
              >
                <option value="notice">
                  {lang === "zh" ? "提示鎖定（不洩漏名稱）" : "Notice Lock (No name leak)"}
                </option>
                <option value="hidden">
                  {lang === "zh" ? "直接隱藏（零空洞）" : "Hidden (No gap)"}
                </option>
              </select>
            </div>

            <div className="field">
              <span>{lang === "zh" ? "放行身份組" : "Allowed Roles"}</span>
              <div className="vis-role-chips">
                {availableRoles.map((role) => {
                  const checked = (entry.allowedRoles || []).includes(role);
                  return (
                    <label key={role} className="toggle-pill toggle-pill-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          patchPackItemLocal(entry.path, (cur) => {
                            const next = new Set(cur.allowedRoles || []);
                            if (next.has(role)) next.delete(role);
                            else next.add(role);
                            return { ...cur, allowedRoles: Array.from(next) };
                          })
                        }
                      />
                      <span>{lang === "zh" ? ROLE_LABELS[role].shortZh : ROLE_LABELS[role].shortEn}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="field vis-exception-field">
            <label htmlFor={`item-exc-${entry.path}`}>
              {lang === "zh" ? "成員例外" : "Member Exceptions"}
            </label>
            <div className="vis-exception-bar">
              <select
                id={`item-exc-${entry.path}`}
                className="input input-sm vis-exception-select"
                value={picked}
                onChange={(e) =>
                  setItemMemberPicker((prev) => ({ ...prev, [entry.path]: e.target.value }))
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
                  disabled={!picked}
                  onClick={() => {
                    patchPackItemLocal(entry.path, (cur) => ({
                      ...cur,
                      allowUserIds: Array.from(new Set([...(cur.allowUserIds || []), picked])),
                      denyUserIds: (cur.denyUserIds || []).filter((id) => id !== picked)
                    }));
                    setItemMemberPicker((prev) => ({ ...prev, [entry.path]: "" }));
                  }}
                >
                  {lang === "zh" ? "放行" : "Allow"}
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-nowrap"
                  disabled={!picked}
                  onClick={() => {
                    patchPackItemLocal(entry.path, (cur) => ({
                      ...cur,
                      denyUserIds: Array.from(new Set([...(cur.denyUserIds || []), picked])),
                      allowUserIds: (cur.allowUserIds || []).filter((id) => id !== picked)
                    }));
                    setItemMemberPicker((prev) => ({ ...prev, [entry.path]: "" }));
                  }}
                >
                  {lang === "zh" ? "封鎖" : "Deny"}
                </button>
              </div>
            </div>
            {(allowIds.length > 0 || denyIds.length > 0) && (
              <div className="vis-user-tags">
                {allowIds.map((uid) => {
                  const label = userNameById.get(uid)?.displayName || uid.slice(0, 8);
                  return (
                    <span key={`ia-${uid}`} className="vis-user-tag vis-user-tag-allow">
                      <span>{label}</span>
                      <button
                        type="button"
                        className="vis-user-tag-x"
                        aria-label={lang === "zh" ? `移除 ${label}（放行）` : `Remove ${label} (Allow)`}
                        onClick={() =>
                          patchPackItemLocal(entry.path, (cur) => ({
                            ...cur,
                            allowUserIds: (cur.allowUserIds || []).filter((id) => id !== uid)
                          }))
                        }
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
                {denyIds.map((uid) => {
                  const label = userNameById.get(uid)?.displayName || uid.slice(0, 8);
                  return (
                    <span key={`id-${uid}`} className="vis-user-tag vis-user-tag-deny">
                      <span>{label}</span>
                      <button
                        type="button"
                        className="vis-user-tag-x"
                        aria-label={lang === "zh" ? `移除 ${label}（封鎖）` : `Remove ${label} (Deny)`}
                        onClick={() =>
                          patchPackItemLocal(entry.path, (cur) => ({
                            ...cur,
                            denyUserIds: (cur.denyUserIds || []).filter((id) => id !== uid)
                          }))
                        }
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {entry.displayMode === "notice" && (
            <div className="stack-sm">
              <label className="checkbox-row vis-hide-msg-toggle">
                <input
                  type="checkbox"
                  checked={Boolean(entry.hideMessage)}
                  onChange={(e) => {
                    setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                    patchPackItemLocal(entry.path, (cur) => ({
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
              {!entry.hideMessage && (
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor={`item-zh-${entry.path}`}>
                      {lang === "zh" ? "預設中文提示字" : "Default Chinese Notice"}
                    </label>
                    <input
                      id={`item-zh-${entry.path}`}
                      type="text"
                      className="input input-sm"
                      maxLength={240}
                      value={entry.messageZh}
                      onChange={(e) => {
                        setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                        patchPackItemLocal(entry.path, (cur) => ({ ...cur, messageZh: e.target.value }));
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`item-en-${entry.path}`}>
                      {lang === "zh" ? "預設英文提示字" : "Default English Notice"}
                    </label>
                    <input
                      id={`item-en-${entry.path}`}
                      type="text"
                      className="input input-sm"
                      maxLength={240}
                      value={entry.messageEn}
                      onChange={(e) => {
                        setItemResetPending((prev) => ({ ...prev, [entry.path]: false }));
                        patchPackItemLocal(entry.path, (cur) => ({ ...cur, messageEn: e.target.value }));
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="vis-override-head">
                <span className="muted-xs">
                  {lang === "zh" ? "可恢復預設提示詞並清除分身份組覆寫" : "Reset notices & role overrides"}
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost btn-nowrap"
                  onClick={() => {
                    patchPackItemLocal(entry.path, (cur) => ({
                      ...cur,
                      hideMessage: false,
                      messageZh: DEFAULT_ITEM_ZH,
                      messageEn: DEFAULT_ITEM_EN,
                      roleMessages: undefined
                    }));
                    setItemResetPending((prev) => ({ ...prev, [entry.path]: true }));
                  }}
                >
                  <RefreshIcon size={12} />
                  <span>{lang === "zh" ? "重設預設 (Reset)" : "Reset"}</span>
                </button>
              </div>
            </div>
          )}

          <div className="optional-box stack-sm">
            <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(entry.highlight?.enabled)}
                  onChange={(e) =>
                    patchPackItemLocal(entry.path, (cur) => ({
                      ...cur,
                      highlight: {
                        tone: cur.highlight?.tone || "info",
                        labelZh: cur.highlight?.labelZh || "",
                        labelEn: cur.highlight?.labelEn || "",
                        expireDays: cur.highlight?.expireDays || 0,
                        enabled: e.target.checked
                      }
                    }))
                  }
                />
                <span>
                  {lang === "zh" ? "醒目提示條（遮蓋鎖定時絕不外洩）" : "Item Highlight Strip (hidden when locked)"}
                </span>
              </label>
              {entry.highlight?.enabled && (
                <div className="row-gap wrap-row">
                  {HIGHLIGHT_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      className="btn btn-xs btn-ghost btn-nowrap"
                      onClick={() =>
                        patchPackItemLocal(entry.path, (cur) => ({
                          ...cur,
                          highlight: {
                            enabled: true,
                            tone: preset.tone,
                            labelZh: preset.zh,
                            labelEn: preset.en,
                            expireDays: cur.highlight?.expireDays || 0
                          }
                        }))
                      }
                    >
                      {lang === "zh" ? preset.zh : preset.en}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {entry.highlight?.enabled && (
              <div className="stack-sm">
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor={`item-hl-tone-${entry.path}`} className="muted-xs">
                      {lang === "zh" ? "色系" : "Tone"}
                    </label>
                    <select
                      id={`item-hl-tone-${entry.path}`}
                      className="input input-sm"
                      value={entry.highlight.tone || "info"}
                      onChange={(e) =>
                        patchPackItemLocal(entry.path, (cur) => ({
                          ...cur,
                          highlight: {
                            ...(cur.highlight || { enabled: true, labelZh: "", labelEn: "", expireDays: 0 }),
                            tone: e.target.value as HighlightTone
                          }
                        }))
                      }
                    >
                      <option value="info">{lang === "zh" ? "資訊藍 (info)" : "Info Blue"}</option>
                      <option value="warning">{lang === "zh" ? "注意黃 (warning)" : "Warning Amber"}</option>
                      <option value="danger">{lang === "zh" ? "重點紅 (danger)" : "Danger Red"}</option>
                      <option value="featured">{lang === "zh" ? "新品紫金 (featured)" : "Featured Gold"}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`item-hl-exp-${entry.path}`} className="muted-xs">
                      {lang === "zh" ? "自動過期" : "Auto Expiry"}
                    </label>
                    <select
                      id={`item-hl-exp-${entry.path}`}
                      className="input input-sm"
                      value={String(entry.highlight.expireDays || 0)}
                      onChange={(e) =>
                        patchPackItemLocal(entry.path, (cur) => ({
                          ...cur,
                          highlight: {
                            ...(cur.highlight || { enabled: true, tone: "info", labelZh: "", labelEn: "" }),
                            expireDays: (Number(e.target.value) as 0 | 3 | 7 | 14) || 0,
                            expiresAt: ""
                          }
                        }))
                      }
                    >
                      <option value="0">{lang === "zh" ? "不限期" : "Never"}</option>
                      <option value="3">{lang === "zh" ? "3 日後自動隱藏" : "Auto-hide in 3 days"}</option>
                      <option value="7">{lang === "zh" ? "7 日後自動隱藏" : "Auto-hide in 7 days"}</option>
                      <option value="14">{lang === "zh" ? "14 日後自動隱藏" : "Auto-hide in 14 days"}</option>
                    </select>
                  </div>
                </div>
                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor={`item-hl-zh-${entry.path}`} className="muted-xs">
                      {lang === "zh" ? "中文提示文字" : "Chinese Label"}
                    </label>
                    <input
                      id={`item-hl-zh-${entry.path}`}
                      type="text"
                      className="input input-sm"
                      maxLength={80}
                      value={entry.highlight.labelZh}
                      onChange={(e) =>
                        patchPackItemLocal(entry.path, (cur) => ({
                          ...cur,
                          highlight: {
                            ...(cur.highlight || { enabled: true, tone: "info", labelEn: "", expireDays: 0 }),
                            labelZh: e.target.value
                          }
                        }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`item-hl-en-${entry.path}`} className="muted-xs">
                      {lang === "zh" ? "英文提示文字" : "English Label"}
                    </label>
                    <input
                      id={`item-hl-en-${entry.path}`}
                      type="text"
                      className="input input-sm"
                      maxLength={80}
                      value={entry.highlight.labelEn}
                      onChange={(e) =>
                        patchPackItemLocal(entry.path, (cur) => ({
                          ...cur,
                          highlight: {
                            ...(cur.highlight || { enabled: true, tone: "info", labelZh: "", expireDays: 0 }),
                            labelEn: e.target.value
                          }
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </fieldset>

        <div className="vis-admin-footer">
          <span className="muted-xs">
            {entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : lang === "zh" ? "預設" : "Default"}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary btn-nowrap"
            disabled={savingItemPath === entry.path || writeDisabled}
            onClick={() => void handleSavePackItem(entry)}
          >
            <CheckIcon size={13} />
            <span>
              {savingItemPath === entry.path
                ? lang === "zh"
                  ? "儲存中..."
                  : "Saving..."
                : lang === "zh"
                  ? "儲存此項目"
                  : "Save Item"}
            </span>
          </button>
        </div>
      </div>
    </details>
  );

  if (sortMode !== "custom") {
    return cardNode;
  }

  return (
    <div
      ref={(el) => {
        if (el) itemRowRefs.current.set(entry.path, el);
        else itemRowRefs.current.delete(entry.path);
      }}
      className={[
        "vis-item-sortable-row",
        isDragging ? "vis-drag-active" : "",
        isDropBefore ? "vis-drop-before" : "",
        isDropAfter ? "vis-drop-after" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      style={isDragging ? { transform: `translate3d(0, ${dragOffsetY}px, 0)` } : undefined}
    >
      <button
        type="button"
        className="vis-drag-handle"
        disabled={writeDisabled}
        aria-label={
          lang === "zh"
            ? `拖曳排序：${entry.name}（目前第 ${idx + 1} 項，可用上下方向鍵或置頂／上移／下移按鈕調整）`
            : `Drag to reorder: ${entry.name} (position ${idx + 1}; arrow keys and Top/Up/Down buttons also work)`
        }
        aria-grabbed={isDragging}
        title={lang === "zh" ? "按住拖曳排序" : "Drag to reorder"}
        onPointerDown={(e) => handleDragHandlePointerDown(e, entry.path)}
        onPointerMove={handleDragHandlePointerMove}
        onPointerUp={handleDragHandlePointerUp}
        onPointerCancel={handleDragHandlePointerCancel}
        onLostPointerCapture={handleDragHandlePointerCancel}
        onKeyDown={(e) => handleDragHandleKeyDown(e, entry.path)}
      >
        <span aria-hidden="true">≡</span>
      </button>
      {cardNode}
    </div>
  );
}
