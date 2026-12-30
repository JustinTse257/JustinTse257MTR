import React from "react";
import type { Lang, VisibilityRole, VisibilityRoleMessages } from "../../../shared/types";
import {
  DEFAULT_MERGED_INSTALL_TERMINAL_EN,
  DEFAULT_MERGED_INSTALL_TERMINAL_ZH
} from "../../../shared/visibilityDefaults";
import { CheckIcon, ChevronDownIcon, RefreshIcon } from "../Icons";
import { RoleMessageTabs } from "./RoleMessageTabs";
import { ROLE_LABELS } from "./visibilityConstants";

export interface TerminalMergeCardProps {
  lang: Lang;
  writeDisabled: boolean;
  availableRoles: readonly VisibilityRole[];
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
}

export function TerminalMergeCard({
  lang,
  writeDisabled,
  availableRoles,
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
  handleSaveTerminalMerge
}: TerminalMergeCardProps) {
  return (
    <div
      className={`vis-terminal-merge-card stack-sm ${isTerminalMergeDirty ? "vis-admin-card-dirty" : ""}`}
      aria-labelledby="vis-terminal-merge-heading"
    >
      <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
        <div className="min-w-0">
          <div className="row-gap wrap-row">
            <strong id="vis-terminal-merge-heading">
              {lang === "zh" ? "三系統終端機指令框合併鎖定卡" : "Merge Triple-OS Install Terminal Lock Cards"}
            </strong>
            {isTerminalMergeDirty && (
              <span className="badge badge-warn-subtle vis-dirty-badge">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
            {lang === "zh"
              ? "當 Windows、macOS 與 Linux 三個終端機指令框同時處於「提示鎖定」狀態時，按所勾選身份組合併為單張磨砂鎖定卡；未勾選的身份組維持各系統獨立鎖定卡。"
              : "When Windows, macOS and Linux terminal boxes are all Notice-Locked, merge them into one frosted card for the checked roles. Unchecked roles keep one lock card per OS."}
          </p>
        </div>
        <label className="checkbox-row btn-nowrap">
          <input
            type="checkbox"
            checked={mergeInstallTerminalLocks}
            disabled={writeDisabled}
            onChange={(e) => setMergeInstallTerminalLocks(e.target.checked)}
          />
          <span>{lang === "zh" ? "三格同時鎖定時合併為單張鎖定卡" : "Merge when all three are locked"}</span>
        </label>
      </div>

      {mergeInstallTerminalLocks && (
        <fieldset className="vis-fieldset" disabled={writeDisabled}>
          <div className="field">
            <span>{lang === "zh" ? "套用合併的身份組" : "Roles that get the merged card"}</span>
            <div className="vis-role-chips">
              {availableRoles.map((role) => (
                <label key={role} className="toggle-pill toggle-pill-xs">
                  <input
                    type="checkbox"
                    checked={mergeRoles.includes(role)}
                    onChange={() =>
                      setMergeRoles((prev) =>
                        prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
                      )
                    }
                  />
                  <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="checkbox-row vis-hide-msg-toggle">
            <input
              type="checkbox"
              checked={mergeHideMessage}
              onChange={(e) => setMergeHideMessage(e.target.checked)}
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
              checked={mergeShowAuth}
              onChange={(e) => setMergeShowAuth(e.target.checked)}
            />
            <span>
              {lang === "zh" ? "對未登入訪客顯示登入／註冊按鈕" : "Show Sign In / Register buttons to guests"}
            </span>
          </label>

          {!mergeHideMessage && (
            <>
              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="vis-merged-term-zh">
                    {lang === "zh" ? "合併鎖定中文提示文字" : "Merged Lock Notice (ZH)"}
                  </label>
                  <input
                    id="vis-merged-term-zh"
                    type="text"
                    className="input input-sm"
                    maxLength={240}
                    value={mergedInstallTerminalZh}
                    onChange={(e) => setMergedInstallTerminalZh(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="vis-merged-term-en">
                    {lang === "zh" ? "合併鎖定英文提示文字" : "Merged Lock Notice (EN)"}
                  </label>
                  <input
                    id="vis-merged-term-en"
                    type="text"
                    className="input input-sm"
                    maxLength={240}
                    value={mergedInstallTerminalEn}
                    onChange={(e) => setMergedInstallTerminalEn(e.target.value)}
                  />
                </div>
              </div>

              <details className="vis-sub-accordion vis-advanced-accordion">
                <summary className="vis-sub-summary">
                  <ChevronDownIcon size={14} className="vis-accordion-chevron" />
                  <span>{lang === "zh" ? "進階：按身份組覆寫提示文字" : "Advanced: Per-Role Notice Overrides"}</span>
                </summary>
                <div className="vis-sub-body stack-sm">
                  <RoleMessageTabs
                    lang={lang}
                    roles={availableRoles}
                    idPrefix="vis-merged-role"
                    getOverride={(role) => mergeRoleMessages[role]}
                    onChange={updateMergeRoleMessage}
                    inheritZh={mergedInstallTerminalZh}
                    inheritEn={mergedInstallTerminalEn}
                  />
                </div>
              </details>
            </>
          )}
        </fieldset>
      )}

      <div className="vis-admin-footer">
        <button
          type="button"
          className="btn btn-xs btn-ghost btn-nowrap"
          disabled={writeDisabled}
          onClick={() => {
            setMergedInstallTerminalZh(DEFAULT_MERGED_INSTALL_TERMINAL_ZH);
            setMergedInstallTerminalEn(DEFAULT_MERGED_INSTALL_TERMINAL_EN);
            setMergeRoleMessages({});
          }}
        >
          <RefreshIcon size={12} />
          <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
        </button>
        <button
          type="button"
          className="btn btn-sm btn-primary btn-nowrap"
          disabled={writeDisabled || savingTerminalMerge || !isTerminalMergeDirty}
          onClick={() => void handleSaveTerminalMerge()}
        >
          <CheckIcon size={13} />
          <span>
            {savingTerminalMerge
              ? lang === "zh"
                ? "儲存中..."
                : "Saving..."
              : lang === "zh"
                ? "儲存合併設定"
                : "Save Merge Settings"}
          </span>
        </button>
      </div>
    </div>
  );
}
