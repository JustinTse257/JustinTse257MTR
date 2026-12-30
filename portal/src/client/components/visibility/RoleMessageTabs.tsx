import React, { useState } from "react";
import type { Lang, VisibilityRole } from "../../../shared/types";
import { ROLE_LABELS } from "./visibilityConstants";

export interface RoleMessageTabsProps {
  lang: Lang;
  roles: readonly VisibilityRole[];
  idPrefix: string;
  getOverride: (role: VisibilityRole) => { messageZh?: string; messageEn?: string } | undefined;
  onChange: (role: VisibilityRole, field: "messageZh" | "messageEn", value: string) => void;
  inheritZh: string;
  inheritEn: string;
}

export function RoleMessageTabs({
  lang,
  roles,
  idPrefix,
  getOverride,
  onChange,
  inheritZh,
  inheritEn
}: RoleMessageTabsProps) {
  const order: VisibilityRole[] = ["guest", "pending", "approved", "admin"];
  const tabs = order.filter((r) => roles.includes(r));
  const [active, setActive] = useState<VisibilityRole>(tabs[0] ?? "guest");
  const current: VisibilityRole = tabs.includes(active) ? active : (tabs[0] ?? "guest");
  if (tabs.length === 0) return null;
  const ov = getOverride(current);
  const hasOverride = (r: VisibilityRole) => {
    const m = getOverride(r);
    return Boolean((m?.messageZh || "").trim() || (m?.messageEn || "").trim());
  };
  return (
    <div className="vis-role-tabs">
      <div className="vis-pill-tabs vis-role-pills-grid" role="tablist" aria-label={lang === "zh" ? "身份組" : "Roles"}>
        {tabs.map((role) => (
          <button
            key={role}
            type="button"
            role="tab"
            aria-selected={role === current}
            className={`vis-pill-tab ${role === current ? "vis-pill-tab-active" : ""}`}
            onClick={() => setActive(role)}
          >
            <span>{lang === "zh" ? ROLE_LABELS[role].zh : ROLE_LABELS[role].en}</span>
            {hasOverride(role) && (
              <span className="role-tab-dot" aria-label={lang === "zh" ? "已自訂覆寫" : "Has override"} />
            )}
          </button>
        ))}
      </div>
      <div className="field-grid-2">
        <div className="field">
          <label htmlFor={`${idPrefix}-zh-${current}`} className="muted-xs">
            {lang === "zh" ? "中文覆寫（選填）" : "Chinese override (optional)"}
          </label>
          <input
            id={`${idPrefix}-zh-${current}`}
            type="text"
            className="input input-sm"
            maxLength={240}
            value={ov?.messageZh ?? ""}
            placeholder={lang === "zh" ? `留空繼承預設：${inheritZh}` : `Inherits: ${inheritZh}`}
            onChange={(e) => onChange(current, "messageZh", e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-en-${current}`} className="muted-xs">
            {lang === "zh" ? "英文覆寫（選填）" : "English override (optional)"}
          </label>
          <input
            id={`${idPrefix}-en-${current}`}
            type="text"
            className="input input-sm"
            maxLength={240}
            value={ov?.messageEn ?? ""}
            placeholder={lang === "zh" ? `留空繼承預設：${inheritEn}` : `Inherits: ${inheritEn}`}
            onChange={(e) => onChange(current, "messageEn", e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
