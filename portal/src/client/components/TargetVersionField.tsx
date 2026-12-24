import React from "react";
import type { Lang, ModrinthVersionOption } from "../../shared/types";
import { getDict } from "../i18n";
import { AlertIcon } from "./Icons";

interface TargetVersionFieldProps {
  id: string;
  lang: Lang;
  hasSelection: boolean;
  nonModrinth?: boolean;
  loading: boolean;
  error?: string;
  versions: ModrinthVersionOption[];
  selectedVersionId: string;
  currentVersionId?: string;
  onSelectVersion: (version: ModrinthVersionOption) => void;
}

function formatDateShort(iso?: string): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : "";
}

export function formatVersionOptionLabel(
  v: ModrinthVersionOption,
  lang: Lang,
  currentVersionId?: string
): string {
  const parts: string[] = [v.version_number || v.versionNumber];
  const dt = formatDateShort(v.date_published || v.datePublished);
  if (dt) parts.push(`(${dt})`);
  if (currentVersionId && v.id === currentVersionId) {
    parts.push(lang === "zh" ? "· 目前版本" : "· Current");
  }
  if (v.isMtr4Risk || v.mtr4Risk) {
    parts.push(lang === "zh" ? "· ⚠ MTR 4 風險" : "· ⚠ MTR 4 Risk");
  }
  return parts.join(" ");
}

export function TargetVersionField({
  id,
  lang,
  hasSelection,
  nonModrinth = false,
  loading,
  error,
  versions,
  selectedVersionId,
  currentVersionId,
  onSelectVersion
}: TargetVersionFieldProps) {
  const t = getDict(lang);
  const hintId = `${id}-hint`;

  const isDisabled = !hasSelection || nonModrinth || loading || versions.length <= 1;
  const activeVersion =
    hasSelection && !nonModrinth && !loading
      ? versions.find((v) => v.id === selectedVersionId) || (versions.length === 1 ? versions[0] : undefined)
      : undefined;

  const selectValue =
    !hasSelection || nonModrinth || loading || versions.length === 0
      ? ""
      : activeVersion?.id || "";

  let hintText = "";
  if (hasSelection && !nonModrinth && !loading && versions.length === 1) {
    hintText = t.targetVersionSingleHint;
  } else if (hasSelection && !nonModrinth && !loading && versions.length >= 2) {
    hintText =
      lang === "zh"
        ? `共 ${versions.length} 個相容版本，切換後將自動更新精準版本連結`
        : `${versions.length} compatible versions — switching updates the exact version URL`;
  }

  return (
    <div className="field">
      <label htmlFor={id}>{t.targetVersionLabel}</label>
      <select
        id={id}
        className={`input ${isDisabled ? "input-disabled-muted" : ""}`}
        value={selectValue}
        disabled={isDisabled}
        aria-describedby={hintText || error ? hintId : undefined}
        onChange={(e) => {
          const found = versions.find((v) => v.id === e.target.value);
          if (found) onSelectVersion(found);
        }}
      >
        {!hasSelection ? (
          <option value="">{t.targetVersionPickFirst}</option>
        ) : nonModrinth ? (
          <option value="">{t.targetVersionNonModrinth}</option>
        ) : loading ? (
          <option value="">{t.targetVersionLoading}</option>
        ) : versions.length === 0 ? (
          <option value="">
            {error
              ? lang === "zh"
                ? "無法載入相容版本清單"
                : "Failed to load compatible versions"
              : t.targetVersionNone}
          </option>
        ) : (
          versions.map((v) => (
            <option key={v.id} value={v.id}>
              {formatVersionOptionLabel(v, lang, currentVersionId)}
            </option>
          ))
        )}
      </select>

      {hintText && (
        <span id={hintId} className="muted-sm">
          {hintText}
        </span>
      )}

      {error && hasSelection && !loading && (
        <span id={hintId} className="danger-note" role="alert">
          {error}
        </span>
      )}

      {activeVersion && (activeVersion.isMtr4Risk || activeVersion.mtr4Risk) && (
        <div className="alert alert-danger alert-inline" role="alert">
          <AlertIcon size={15} className="alert-icon" />
          <span>
            {activeVersion.mtr4WarningReason ||
              (lang === "zh"
                ? "此版本偵測到 MTR 4 相容性風險，本服鎖定 MTR 3.2.2，請謹慎核對！"
                : "MTR 4 compatibility risk detected. This server is locked to MTR 3.2.2.")}
          </span>
        </div>
      )}
    </div>
  );
}
