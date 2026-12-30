import React from "react";
import type { Lang, SuggestionBoardSettings } from "../../../shared/types";
import {
  DEFAULT_SUGGESTION_BLOCKED_EN,
  DEFAULT_SUGGESTION_BLOCKED_ZH
} from "../../../shared/visibilityDefaults";
import { CheckIcon, RefreshIcon } from "../Icons";
import { ROLE_LABELS } from "./visibilityConstants";

export interface SuggestionRulesCardProps {
  lang: Lang;
  writeDisabled: boolean;
  sugSettings: SuggestionBoardSettings;
  setSugSettings: React.Dispatch<React.SetStateAction<SuggestionBoardSettings>>;
  isSugSettingsDirty: boolean;
  savingSugSettings: boolean;
  handleSaveSuggestionSettings: () => Promise<void>;
}

export function SuggestionRulesCard({
  lang,
  writeDisabled,
  sugSettings,
  setSugSettings,
  isSugSettingsDirty,
  savingSugSettings,
  handleSaveSuggestionSettings
}: SuggestionRulesCardProps) {
  return (
    <div
      className={`vis-suggestion-settings-card stack-sm ${isSugSettingsDirty ? "vis-admin-card-dirty" : ""}`}
      aria-labelledby="vis-sug-settings-heading"
    >
      <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
        <div className="min-w-0">
          <div className="row-gap wrap-row">
            <strong id="vis-sug-settings-heading">
              {lang === "zh" ? "建議板互動規則" : "Suggestions Board Interaction Rules"}
            </strong>
            {isSugSettingsDirty && (
              <span className="badge badge-warn-subtle vis-dirty-badge">
                {lang === "zh" ? "未儲存" : "Unsaved"}
              </span>
            )}
          </div>
          <p className="muted-xs" style={{ margin: "0.2rem 0 0" }}>
            {lang === "zh"
              ? "控制哪些角色可提交建議，以及向哪些角色隱藏提交人名稱（未登入訪客不可提交）。"
              : "Control who can submit suggestions and which roles see anonymized submitter names (guests cannot submit)."}
          </p>
        </div>
      </div>

      <fieldset className="vis-fieldset" disabled={writeDisabled}>
        <div className="field-grid-2">
          <div className="field">
            <span>{lang === "zh" ? "允許提交建議" : "Allowed to Submit"}</span>
            <div className="vis-role-chips">
              {(["approved", "pending"] as const).map((role) => {
                const checked = sugSettings.allowSubmitRoles.includes(role);
                return (
                  <label key={role} className="toggle-pill toggle-pill-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSugSettings((prev) => {
                          const next = new Set(prev.allowSubmitRoles);
                          if (next.has(role)) next.delete(role);
                          else next.add(role);
                          return { ...prev, allowSubmitRoles: Array.from(next) };
                        })
                      }
                    />
                    <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="field">
            <span>{lang === "zh" ? "隱藏提交人名稱（匿名顯示）" : "Hide Submitter Names For"}</span>
            <div className="vis-role-chips">
              {(["guest", "pending", "approved"] as const).map((role) => {
                const checked = sugSettings.anonymizeRoles.includes(role);
                return (
                  <label key={role} className="toggle-pill toggle-pill-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSugSettings((prev) => {
                          const next = new Set(prev.anonymizeRoles);
                          if (next.has(role)) next.delete(role);
                          else next.add(role);
                          return { ...prev, anonymizeRoles: Array.from(next) };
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

        <div className="field-grid-2">
          <div className="field">
            <label htmlFor="sug-blocked-zh" className="muted-xs">
              {lang === "zh" ? "不可提交時提示文字（中文）" : "Blocked Prompt (ZH)"}
            </label>
            <input
              id="sug-blocked-zh"
              type="text"
              className="input input-sm"
              maxLength={240}
              value={sugSettings.blockedMessageZh}
              onChange={(e) => setSugSettings((prev) => ({ ...prev, blockedMessageZh: e.target.value }))}
            />
          </div>
          <div className="field">
            <label htmlFor="sug-blocked-en" className="muted-xs">
              {lang === "zh" ? "不可提交時提示文字（英文）" : "Blocked Prompt (EN)"}
            </label>
            <input
              id="sug-blocked-en"
              type="text"
              className="input input-sm"
              maxLength={240}
              value={sugSettings.blockedMessageEn}
              onChange={(e) => setSugSettings((prev) => ({ ...prev, blockedMessageEn: e.target.value }))}
            />
          </div>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={sugSettings.blockedShowAuthButtons}
            onChange={(e) =>
              setSugSettings((prev) => ({ ...prev, blockedShowAuthButtons: e.target.checked }))
            }
          />
          <span>
            {lang === "zh"
              ? "未登入時於提示卡片顯示「登入／註冊」按鈕"
              : "Show Sign In / Register buttons to guests"}
          </span>
        </label>
      </fieldset>

      <div className="vis-admin-footer">
        <button
          type="button"
          className="btn btn-xs btn-ghost btn-nowrap"
          disabled={writeDisabled}
          onClick={() =>
            setSugSettings((prev) => ({
              ...prev,
              blockedMessageZh: DEFAULT_SUGGESTION_BLOCKED_ZH,
              blockedMessageEn: DEFAULT_SUGGESTION_BLOCKED_EN
            }))
          }
        >
          <RefreshIcon size={12} />
          <span>{lang === "zh" ? "重設預設文字" : "Reset Default Text"}</span>
        </button>
        <button
          type="button"
          className="btn btn-sm btn-primary btn-nowrap"
          disabled={writeDisabled || savingSugSettings || !isSugSettingsDirty}
          onClick={() => void handleSaveSuggestionSettings()}
        >
          <CheckIcon size={13} />
          <span>
            {savingSugSettings
              ? lang === "zh"
                ? "儲存中..."
                : "Saving..."
              : lang === "zh"
                ? "儲存建議板規則"
                : "Save Board Rules"}
          </span>
        </button>
      </div>
    </div>
  );
}
