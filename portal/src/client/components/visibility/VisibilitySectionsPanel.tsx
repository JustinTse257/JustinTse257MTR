import React from "react";
import type {
  AdminVisibilityItem,
  Lang,
  PublicUser,
  SuggestionBoardSettings,
  VisibilityMap,
  VisibilityRole,
  VisibilityRoleMessages,
  VisibilitySectionKey
} from "../../../shared/types";
import { CopyIcon, RefreshIcon, ShieldIcon } from "../Icons";
import { SuggestionRulesCard } from "./SuggestionRulesCard";
import { TerminalMergeCard } from "./TerminalMergeCard";
import { VisibilitySectionCard } from "./VisibilitySectionCard";
import {
  OS_TERMINAL_KEYS,
  OS_TERMINAL_NAMES,
  PARENT_SECTION_ORDER,
  ROLE_LABELS
} from "./visibilityConstants";
import type { OsTerminalSectionKey } from "./visibilityTypes";

export interface VisibilitySectionsPanelProps {
  lang: Lang;
  isOwner: boolean;
  isOffline: boolean;
  writeDisabled: boolean;
  mode: "all" | "sections_only" | "items_only";
  loading: boolean;
  sections: AdminVisibilityItem[];
  editableSections: AdminVisibilityItem[];
  availableRoles: readonly VisibilityRole[];
  assignableUsers: PublicUser[];
  userNameById: Map<string, PublicUser>;
  memberPicker: Record<string, string>;
  expandedMap: Record<string, boolean>;
  dirtyKeySet: Set<VisibilitySectionKey>;
  allExpanded: boolean;
  savingKey: VisibilitySectionKey | null;
  bundleSaving: boolean;
  silentSave: boolean;
  setSilentSave: React.Dispatch<React.SetStateAction<boolean>>;
  draftPreviewRole: VisibilityRole;
  setDraftPreviewRole: React.Dispatch<React.SetStateAction<VisibilityRole>>;
  totalSectionsBundleDirty: number;
  activeOsTab: VisibilitySectionKey;
  setActiveOsTab: React.Dispatch<React.SetStateAction<VisibilitySectionKey>>;
  copyTarget: string;
  setCopyTarget: React.Dispatch<React.SetStateAction<string>>;
  isTerminalMergeDirty: boolean;
  savingTerminalMerge: boolean;
  mergeInstallTerminalLocks: boolean;
  setMergeInstallTerminalLocks: React.Dispatch<React.SetStateAction<boolean>>;
  mergeRoles: VisibilityRole[];
  setMergeRoles: React.Dispatch<React.SetStateAction<VisibilityRole[]>>;
  mergeHideMessage: boolean;
  setMergeHideMessage: React.Dispatch<React.SetStateAction<boolean>>;
  mergeShowAuth: boolean;
  setMergeShowAuth: React.Dispatch<React.SetStateAction<boolean>>;
  mergedInstallTerminalZh: string;
  setMergedInstallTerminalZh: React.Dispatch<React.SetStateAction<string>>;
  mergedInstallTerminalEn: string;
  setMergedInstallTerminalEn: React.Dispatch<React.SetStateAction<string>>;
  mergeRoleMessages: VisibilityRoleMessages;
  setMergeRoleMessages: React.Dispatch<React.SetStateAction<VisibilityRoleMessages>>;
  updateMergeRoleMessage: (role: VisibilityRole, field: "messageZh" | "messageEn", value: string) => void;
  handleSaveTerminalMerge: () => Promise<void>;
  sugSettings: SuggestionBoardSettings;
  setSugSettings: React.Dispatch<React.SetStateAction<SuggestionBoardSettings>>;
  isSugSettingsDirty: boolean;
  savingSugSettings: boolean;
  handleSaveSuggestionSettings: () => Promise<void>;
  batchButton: React.ReactNode;
  toggleAllExpanded: () => void;
  loadVisibility: () => Promise<void>;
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
  handleCopyTerminalSettings: (sourceKey: OsTerminalSectionKey, targetKey: OsTerminalSectionKey) => void;
  handleSaveSection: (item: AdminVisibilityItem) => Promise<void>;
  handleRevertVisibilityDraft: () => void;
  handlePreviewDraftRole: () => void;
  onPreviewDraftVisibility?: (role: string, label: string, draftMap: VisibilityMap) => void;
  onGoManageItems?: () => void;
}

export function VisibilitySectionsPanel({
  lang,
  isOwner,
  isOffline,
  writeDisabled,
  mode,
  loading,
  sections,
  editableSections,
  availableRoles,
  assignableUsers,
  userNameById,
  memberPicker,
  expandedMap,
  dirtyKeySet,
  allExpanded,
  savingKey,
  bundleSaving,
  silentSave,
  setSilentSave,
  draftPreviewRole,
  setDraftPreviewRole,
  totalSectionsBundleDirty,
  activeOsTab,
  setActiveOsTab,
  copyTarget,
  setCopyTarget,
  isTerminalMergeDirty,
  savingTerminalMerge,
  mergeInstallTerminalLocks,
  setMergeInstallTerminalLocks,
  mergeRoles,
  setMergeRoles,
  mergeHideMessage,
  setMergeHideMessage,
  mergeShowAuth,
  setMergeShowAuth,
  mergedInstallTerminalZh,
  setMergedInstallTerminalZh,
  mergedInstallTerminalEn,
  setMergedInstallTerminalEn,
  mergeRoleMessages,
  setMergeRoleMessages,
  updateMergeRoleMessage,
  handleSaveTerminalMerge,
  sugSettings,
  setSugSettings,
  isSugSettingsDirty,
  savingSugSettings,
  handleSaveSuggestionSettings,
  batchButton,
  toggleAllExpanded,
  loadVisibility,
  setExpandedMap,
  setMemberPicker,
  setResetPendingMap,
  patchLocal,
  toggleRole,
  addUserException,
  removeUserException,
  updateRoleMessageField,
  handleResetMessages,
  handleCopyTerminalSettings,
  handleSaveSection,
  handleRevertVisibilityDraft,
  handlePreviewDraftRole,
  onPreviewDraftVisibility,
  onGoManageItems
}: VisibilitySectionsPanelProps) {
  const renderCard = (item: AdminVisibilityItem) => (
    <VisibilitySectionCard
      key={item.section}
      item={item}
      lang={lang}
      writeDisabled={writeDisabled}
      availableRoles={availableRoles}
      assignableUsers={assignableUsers}
      userNameById={userNameById}
      pickedUserId={memberPicker[item.section] || ""}
      isOpen={Boolean(expandedMap[item.section])}
      isDirty={dirtyKeySet.has(item.section)}
      savingKey={savingKey}
      setExpandedMap={setExpandedMap}
      setMemberPicker={setMemberPicker}
      setResetPendingMap={setResetPendingMap}
      patchLocal={patchLocal}
      toggleRole={toggleRole}
      addUserException={addUserException}
      removeUserException={removeUserException}
      updateRoleMessageField={updateRoleMessageField}
      handleResetMessages={handleResetMessages}
      handleSaveSection={handleSaveSection}
    />
  );

  const mergeCardNode = (
    <TerminalMergeCard
      lang={lang}
      writeDisabled={writeDisabled}
      availableRoles={availableRoles}
      isTerminalMergeDirty={isTerminalMergeDirty}
      savingTerminalMerge={savingTerminalMerge}
      mergeInstallTerminalLocks={mergeInstallTerminalLocks}
      setMergeInstallTerminalLocks={setMergeInstallTerminalLocks}
      mergeRoles={mergeRoles}
      setMergeRoles={setMergeRoles}
      mergeHideMessage={mergeHideMessage}
      setMergeHideMessage={setMergeHideMessage}
      mergeShowAuth={mergeShowAuth}
      setMergeShowAuth={setMergeShowAuth}
      mergedInstallTerminalZh={mergedInstallTerminalZh}
      setMergedInstallTerminalZh={setMergedInstallTerminalZh}
      mergedInstallTerminalEn={mergedInstallTerminalEn}
      setMergedInstallTerminalEn={setMergedInstallTerminalEn}
      mergeRoleMessages={mergeRoleMessages}
      setMergeRoleMessages={setMergeRoleMessages}
      updateMergeRoleMessage={updateMergeRoleMessage}
      handleSaveTerminalMerge={handleSaveTerminalMerge}
    />
  );

  const sugCardNode = (
    <SuggestionRulesCard
      lang={lang}
      writeDisabled={writeDisabled}
      sugSettings={sugSettings}
      setSugSettings={setSugSettings}
      isSugSettingsDirty={isSugSettingsDirty}
      savingSugSettings={savingSugSettings}
      handleSaveSuggestionSettings={handleSaveSuggestionSettings}
    />
  );

  const byKey = (k: VisibilitySectionKey) => sections.find((s) => s.section === k);
  const osNames = OS_TERMINAL_NAMES;
  const osItems = OS_TERMINAL_KEYS.map((k) => byKey(k)).filter(
    (x): x is NonNullable<typeof x> => Boolean(x)
  );
  const activeOsKey = osItems.some((s) => s.section === activeOsTab) ? activeOsTab : osItems[0]?.section;
  const activeOsItem = osItems.find((s) => s.section === activeOsKey);
  const copyOthers = OS_TERMINAL_KEYS.filter((k) => k !== activeOsKey && byKey(k) && !byKey(k)!.readOnly);
  const validCopyTarget = copyOthers.includes(copyTarget as OsTerminalSectionKey) ? copyTarget : "all_others";

  const osTabsNode =
    osItems.length > 0 ? (
      <div className="vis-os-tabs-wrap stack-sm">
        <div className="vis-pill-tabs" role="tablist" aria-label={lang === "zh" ? "分系統終端機設定" : "Per-OS terminal settings"}>
          {osItems.map((s) => {
            const k = s.section as OsTerminalSectionKey;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === activeOsKey}
                className={`vis-pill-tab ${k === activeOsKey ? "vis-pill-tab-active" : ""}`}
                onClick={() => setActiveOsTab(k)}
              >
                <span>{osNames[k]}</span>
                {dirtyKeySet.has(k) && <span className="role-tab-dot" aria-label={lang === "zh" ? "未儲存" : "Unsaved"} />}
              </button>
            );
          })}
        </div>
        {activeOsItem && renderCard(activeOsItem)}
        {activeOsItem && !activeOsItem.readOnly && copyOthers.length > 0 && (
          <div className="vis-copy-os-row">
            <select
              className="input input-sm vis-copy-os-select"
              value={validCopyTarget}
              disabled={writeDisabled}
              aria-label={lang === "zh" ? "複製目標系統" : "Copy target OS"}
              onChange={(e) => setCopyTarget(e.target.value)}
            >
              {copyOthers.length > 1 && (
                <option value="all_others">
                  {lang === "zh" ? "一鍵複製至其餘兩個系統" : "Copy to the other two OSes"}
                </option>
              )}
              {copyOthers.map((k) => (
                <option key={k} value={k}>
                  {lang === "zh" ? `複製設定至 ${osNames[k]}` : `Copy to ${osNames[k]}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-xs btn-secondary btn-nowrap"
              disabled={writeDisabled}
              onClick={() => {
                const src = activeOsItem.section as OsTerminalSectionKey;
                const targets =
                  validCopyTarget === "all_others" ? copyOthers : [validCopyTarget as OsTerminalSectionKey];
                targets.forEach((tk) => handleCopyTerminalSettings(src, tk));
              }}
            >
              <CopyIcon size={12} />
              <span>{lang === "zh" ? "複製設定" : "Copy Settings"}</span>
            </button>
          </div>
        )}
        {mergeCardNode}
      </div>
    ) : (
      mergeCardNode
    );

  const shownKeys = new Set<string>(OS_TERMINAL_KEYS);
  const parentNodes = PARENT_SECTION_ORDER.map((key) => {
    const parent = byKey(key);
    if (!parent) return null;
    shownKeys.add(key);
    const children = key === "install_sync" ? osTabsNode : key === "suggestions" ? sugCardNode : null;
    return (
      <div key={key} className="vis-parent-group">
        {renderCard(parent)}
        {children && <div className="vis-parent-children">{children}</div>}
      </div>
    );
  });
  const restNodes = sections.filter((s) => !shownKeys.has(s.section)).map((s) => renderCard(s));

  return (
    <>
      <section className="card stack-md" aria-labelledby="vis-panel-heading">
        <div className="section-toolbar">
          <h2 id="vis-panel-heading" className="section-title icon-heading">
            <ShieldIcon size={17} />
            <span>{lang === "zh" ? "頁面與區塊可見度設定" : "Page & Section Visibility"}</span>
          </h2>
          <div className="row-gap wrap-row">
            {batchButton}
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

        {editableSections.length > 0 && (
          <div
            className="vis-top-controls"
            role="region"
            aria-label={lang === "zh" ? "可見度儲存與預覽選項" : "Visibility save and preview options"}
          >
            <label className="check-inline muted-xs vis-silent-check">
              <input
                type="checkbox"
                checked={silentSave}
                disabled={writeDisabled}
                onChange={(e) => setSilentSave(e.target.checked)}
              />
              <span>{lang === "zh" ? "靜默儲存（不發送通知）" : "Silent save (no notification)"}</span>
            </label>
            <div className="vis-top-controls-right">
              {isOwner && onPreviewDraftVisibility && (
                <div className="vis-draft-preview-group" role="group" aria-label={lang === "zh" ? "預覽草稿身分組" : "Preview draft role"}>
                  <select
                    className="input input-xs"
                    aria-label={lang === "zh" ? "草稿預覽角色" : "Draft preview role"}
                    value={draftPreviewRole}
                    onChange={(e) => setDraftPreviewRole(e.target.value as VisibilityRole)}
                  >
                    {availableRoles.map((r) => (
                      <option key={r} value={r}>
                        {lang === "zh" ? ROLE_LABELS[r].zh : ROLE_LABELS[r].en}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary btn-nowrap"
                    onClick={handlePreviewDraftRole}
                  >
                    <span>{lang === "zh" ? "預覽草稿" : "Preview Draft"}</span>
                  </button>
                </div>
              )}
              {totalSectionsBundleDirty > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-nowrap"
                  disabled={bundleSaving}
                  onClick={handleRevertVisibilityDraft}
                >
                  <RefreshIcon size={13} />
                  <span>{lang === "zh" ? "還原變更" : "Revert"}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <p className="muted-sm" style={{ margin: 0 }}>
          {isOwner
            ? lang === "zh"
              ? "修改後會於標題列標記「未儲存」，可按「儲存全部變更」即時生效（與右側整合包待發佈清單完全獨立）。"
              : "Modified sections show an Unsaved badge. Save all at once — visibility rules take effect immediately and are independent from the modpack publish queue."
            : lang === "zh"
              ? "可為已批核會員、待批核會員與訪客設定逐頁遮蓋與普通成員例外；修改後可按「儲存全部變更」。"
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
            {parentNodes}
            {restNodes}
          </div>
        )}

        {/* Compact Sticky Bottom Save Bar: visible only when there are unsaved changes */}
        {editableSections.length > 0 && totalSectionsBundleDirty > 0 && (
          <div className="vis-sticky-action-bar" role="region" aria-label={lang === "zh" ? "可見度儲存列" : "Visibility save bar"}>
            <div className="vis-sticky-left">
              <span className="muted-sm" role="status">
                {lang === "zh"
                  ? `尚有 ${totalSectionsBundleDirty} 項未儲存變更`
                  : `${totalSectionsBundleDirty} unsaved change(s)`}
              </span>
              {silentSave && (
                <span className="badge badge-warn-subtle">
                  {lang === "zh" ? "靜默儲存中" : "Silent"}
                </span>
              )}
            </div>
            <div className="vis-sticky-right">
              {batchButton}
            </div>
          </div>
        )}
      </section>

      {mode === "sections_only" && onGoManageItems && (
        <section className="card row-between wrap-row" style={{ gap: "0.75rem" }}>
          <div className="min-w-0">
            <strong>
              {lang === "zh" ? "個別模組／資源包遮蓋、類別與排序已整合" : "Item Masking, Categories & Sorting Merged"}
            </strong>
            <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
              {lang === "zh"
                ? "請前往「整合包項目管理」分頁，於單一列表統一調整排序、批次刪除、用途描述、類別標籤與個別可見度。"
                : "Go to Pack Items Management to configure sorting, batch removal, descriptions, categories, and per-item visibility in one place."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary btn-nowrap"
            onClick={onGoManageItems}
          >
            <span>{lang === "zh" ? "前往整合包項目管理 →" : "Open Pack Items →"}</span>
          </button>
        </section>
      )}
    </>
  );
}
