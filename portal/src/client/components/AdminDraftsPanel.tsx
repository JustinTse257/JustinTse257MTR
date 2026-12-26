import React, { useState } from "react";
import type { BatchOperation, Lang, PackDraftItem } from "../../shared/types";
import { bothOptionalWarning, normalizeModSide, serverOnlyInstallNote } from "../../shared/sideOptional";
import { api } from "../api";
import {
  CheckIcon,
  EditIcon,
  ExternalLinkIcon,
  LockIcon,
  PackageIcon,
  RefreshIcon,
  RocketIcon,
  SlidersIcon,
  TrashIcon
} from "./Icons";
import { ModalDialog } from "./ModalDialog";

interface AdminDraftsPanelProps {
  lang: Lang;
  isOwner: boolean;
  drafts: PackDraftItem[];
  loading: boolean;
  isOffline?: boolean;
  onRefresh: () => void;
  onPushQueue: (ops: BatchOperation[]) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function buildDraftPromotionOp(
  draft: PackDraftItem,
  targetMode: "required" | "optional",
  opts?: { optionDefault?: boolean; optionDescription?: string }
): BatchOperation | null {
  const url = draft.url.trim();
  if (!url) return null;

  const isOptional = targetMode === "optional";
  const optDefault = opts?.optionDefault !== undefined ? opts.optionDefault : draft.optionDefault !== false;
  const optDesc = (opts?.optionDescription ?? draft.optionDescription ?? "").trim() || undefined;

  if (draft.kind === "resourcepack") {
    const mode = draft.rpMode === "optional" ? "optional" : "auto";
    if (draft.sourceType === "modrinth" || url.includes("modrinth.com/")) {
      return {
        op: "modrinth_add",
        url,
        name: draft.name,
        meta_folder: mode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
        ...(isOptional ? { optional: true, optional_default: optDefault, optional_description: optDesc } : {})
      };
    }
    return {
      op: mode === "auto" ? "url_add_rp_auto" : "url_add_rp_optional",
      url,
      name: draft.name,
      ...(isOptional ? { optional: true, optional_default: optDefault, optional_description: optDesc } : {})
    };
  }

  // Mod: side is always preserved (never rewritten to client). Only server-only mods cannot be optional.
  const side: "both" | "client" | "server" = normalizeModSide(draft.side);
  if (isOptional && side === "server") return null;
  if (draft.sourceType === "modrinth" || url.includes("modrinth.com/")) {
    return {
      op: "modrinth_add",
      url,
      name: draft.name,
      side,
      meta_folder: "mods",
      ...(isOptional ? { optional: true, optional_default: optDefault, optional_description: optDesc } : {})
    };
  }
  if (draft.sourceType === "curseforge" || url.includes("curseforge.com/")) {
    return {
      op: "curseforge_add",
      url,
      name: draft.name,
      side,
      ...(isOptional ? { optional: true, optional_default: optDefault, optional_description: optDesc } : {})
    };
  }
  return {
    op: "url_add_mod",
    url,
    name: draft.name,
    side,
    ...(isOptional ? { optional: true, optional_default: optDefault, optional_description: optDesc } : {})
  };
}

export function AdminDraftsPanel({
  lang,
  isOwner,
  drafts,
  loading,
  isOffline = false,
  onRefresh,
  onPushQueue,
  onToast
}: AdminDraftsPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<PackDraftItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editSide, setEditSide] = useState<"both" | "client" | "server">("both");
  const [editRpMode, setEditRpMode] = useState<"auto" | "optional">("auto");
  const [editOptDefault, setEditOptDefault] = useState(true);
  const [editOptDesc, setEditOptDesc] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editOwnerOnly, setEditOwnerOnly] = useState(false);
  const [editVisibility, setEditVisibility] = useState<import("../../shared/types").DraftVisibility>("private");
  const [editTeaserZh, setEditTeaserZh] = useState("");
  const [editTeaserEn, setEditTeaserEn] = useState("");
  const [editPollExpiresAt, setEditPollExpiresAt] = useState("");
  const [editPollExpireAction, setEditPollExpireAction] =
    useState<import("../../shared/types").DraftExpireAction>("lock");
  const [editPollCleanupAction, setEditPollCleanupAction] =
    useState<import("../../shared/types").DraftCleanupAction>("delete");

  // Optional promotion modal (lets admin confirm optionDefault + optionDescription before moving to queue)
  const [promoteOptTarget, setPromoteOptTarget] = useState<PackDraftItem | null>(null);
  const [promoteOptDefault, setPromoteOptDefault] = useState(true);
  const [promoteOptDesc, setPromoteOptDesc] = useState("");

  const openEditModal = (d: PackDraftItem) => {
    setEditTarget(d);
    setEditName(d.name);
    setEditUrl(d.url);
    setEditSide(d.side === "client" ? "client" : d.side === "server" ? "server" : "both");
    setEditRpMode(d.rpMode === "optional" ? "optional" : "auto");
    setEditOptDefault(d.optionDefault !== false);
    setEditOptDesc(d.optionDescription || "");
    setEditNotes(d.notes || "");
    setEditOwnerOnly(Boolean(d.ownerOnly));
    setEditVisibility(d.ownerOnly ? "private" : d.visibility || "private");
    setEditTeaserZh(d.teaserMessageZh || "");
    setEditTeaserEn(d.teaserMessageEn || "");
    setEditPollExpiresAt(d.pollExpiresAt ? d.pollExpiresAt.slice(0, 16) : "");
    setEditPollExpireAction(d.pollExpireAction === "hide" ? "hide" : "lock");
    setEditPollCleanupAction(d.pollCleanupAction === "archive" ? "archive" : "delete");
  };

  const isOfflineNow = () => isOffline || (typeof navigator !== "undefined" && !navigator.onLine);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (isOfflineNow()) {
      onToast(
        lang === "zh" ? "目前離線，草稿寫入已暫停" : "Currently offline — draft edits are paused",
        "err"
      );
      return;
    }
    setBusyId(editTarget.id);
    try {
      const nextOwnerOnly = isOwner ? editOwnerOnly : editTarget.ownerOnly;
      await api.adminUpdateDraft(editTarget.id, {
        name: editName.trim(),
        url: editUrl.trim(),
        ...(editTarget.kind === "mod" ? { side: editSide } : { rpMode: editRpMode }),
        optionDefault: editOptDefault,
        optionDescription: editOptDesc.trim(),
        notes: editNotes.trim(),
        ...(isOwner ? { ownerOnly: nextOwnerOnly } : {}),
        visibility: nextOwnerOnly ? "private" : editVisibility,
        teaserMessageZh: editTeaserZh.trim(),
        teaserMessageEn: editTeaserEn.trim(),
        pollExpiresAt: editPollExpiresAt ? new Date(editPollExpiresAt).toISOString() : null,
        pollExpireAction: editPollExpireAction,
        pollCleanupAction: editPollCleanupAction
      });
      setEditTarget(null);
      onToast(lang === "zh" ? "草稿已更新" : "Draft updated", "ok");
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update draft failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleOwnerOnly = async (d: PackDraftItem) => {
    if (!isOwner) return;
    if (isOfflineNow()) {
      onToast(
        lang === "zh" ? "目前離線，草稿寫入已暫停" : "Currently offline — draft edits are paused",
        "err"
      );
      return;
    }
    setBusyId(d.id);
    try {
      await api.adminUpdateDraft(d.id, { ownerOnly: !d.ownerOnly });
      onToast(
        !d.ownerOnly
          ? lang === "zh"
            ? `已將「${d.name}」設為僅 Owner 可見`
            : `Marked "${d.name}" as Owner-only`
          : lang === "zh"
            ? `已取消「${d.name}」的僅 Owner 可見限制`
            : `Made "${d.name}" visible to admins`,
        "ok"
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Toggle failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (d: PackDraftItem) => {
    if (isOfflineNow()) {
      onToast(
        lang === "zh" ? "目前離線，無法刪除草稿" : "Currently offline — cannot delete drafts",
        "err"
      );
      return;
    }
    setBusyId(d.id);
    try {
      const res = await api.adminDeleteDraft(d.id, false);
      onToast(
        lang === "zh"
          ? `已刪除草稿「${d.name}」${res.deletedAsset ? "（已清理暫存檔）" : ""}`
          : `Deleted draft "${d.name}"${res.deletedAsset ? " (staging asset cleaned)" : ""}`,
        "ok"
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Delete draft failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const promoteToQueue = async (
    d: PackDraftItem,
    mode: "required" | "optional",
    opts?: { optionDefault?: boolean; optionDescription?: string }
  ) => {
    if (isOfflineNow()) {
      onToast(
        lang === "zh" ? "目前離線，寫入操作已暫停" : "Currently offline — write actions are paused",
        "err"
      );
      return;
    }
    const op = buildDraftPromotionOp(d, mode, opts);
    if (!op) {
      onToast(
        lang === "zh"
          ? "此草稿尚未填寫來源下載連結，請先按「編輯」補上 URL 再移入待發佈隊列。"
          : "This draft has no source URL yet. Edit it to add a URL before moving to the queue.",
        "err"
      );
      return;
    }
    setBusyId(d.id);
    try {
      // Keep any uploaded Release staging asset so Packwiz workflow can download & hash it
      await api.adminDeleteDraft(d.id, true);
      onPushQueue([op]);
      setPromoteOptTarget(null);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Promote draft failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="card stack-md">
      <div className="section-toolbar">
        <h2 className="section-title icon-heading">
          <PackageIcon size={17} />
          <span>
            {lang === "zh"
              ? `未決定草稿區 (Drafts) (${drafts.length})`
              : `Undecided Drafts (${drafts.length})`}
          </span>
        </h2>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-nowrap"
          disabled={loading}
          onClick={onRefresh}
        >
          <RefreshIcon size={13} />
          <span>{lang === "zh" ? "重新整理" : "Refresh"}</span>
        </button>
      </div>

      <p className="muted-sm" style={{ margin: 0 }}>
        {lang === "zh"
          ? "未決定草稿獨立儲存在 PORTAL_KV，絕不會寫入 GitHub 倉庫或 Packwiz index.toml，亦絕不會隨右側「一次發佈全部變更」推出，普通玩家不可見亦不會下載。確認要上架時可一鍵轉為「必定」或「可選」並移入待發佈隊列。"
          : "Undecided drafts are stored solely in PORTAL_KV — never written to the GitHub repo or Packwiz index.toml, and completely isolated from \"Publish All Changes\". Regular players never see or download them until you promote them to the publish queue."}
      </p>

      {loading && drafts.length === 0 ? (
        <p className="muted-note">{lang === "zh" ? "載入中..." : "Loading..."}</p>
      ) : drafts.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: 0 }}>
            {lang === "zh"
              ? "目前沒有未決定草稿。你可在「Modrinth 搜尋」、「外部連結 / 上傳」或「建議審批」中點擊「暫存為未決定草稿」。"
              : 'No undecided drafts yet. Save items as drafts from "Modrinth Search", "External / Upload", or "Review".'}
          </p>
        </div>
      ) : (
        <div className="board-list">
          {drafts.map((d) => (
            <article key={d.id} className="board-item">
              <div className="board-item-head">
                <div className="row-gap wrap-row">
                  <span className="badge badge-neutral">
                    {d.kind === "mod" ? (lang === "zh" ? "模組" : "Mod") : lang === "zh" ? "資源包" : "Resource Pack"}
                  </span>
                  <strong>{d.name}</strong>
                  {d.kind === "mod" && (
                    <span
                      className={`badge ${
                        d.side === "client" ? "badge-client" : d.side === "server" ? "badge-server" : "badge-both"
                      }`}
                    >
                      {d.side === "client"
                        ? lang === "zh"
                          ? "客戶端"
                          : "Client"
                        : d.side === "server"
                          ? lang === "zh"
                            ? "僅伺服器端"
                            : "Server Only"
                          : lang === "zh"
                            ? "客戶端及伺服器端"
                            : "Client & Server"}
                    </span>
                  )}
                  {d.kind === "resourcepack" && (
                    <span className={`badge ${d.rpMode === "optional" ? "badge-optional" : "badge-paxi"}`}>
                      {d.rpMode === "optional"
                        ? lang === "zh"
                          ? "遊戲內手動啟用"
                          : "Manual enable in-game"
                        : lang === "zh"
                          ? "自動套用"
                          : "Auto-Apply"}
                    </span>
                  )}
                  {d.ownerOnly && (
                    <span className="badge badge-danger">
                      <LockIcon size={11} />
                      <span>{lang === "zh" ? "僅 Owner 可見" : "Owner Only"}</span>
                    </span>
                  )}
                  {!d.ownerOnly && d.visibility === "teaser" && (
                    <span className="badge badge-warn-subtle">
                      {lang === "zh" ? "模糊預告" : "Teaser"}
                    </span>
                  )}
                  {!d.ownerOnly && d.visibility === "feedback" && (
                    <span className="badge badge-client">
                      {lang === "zh"
                        ? `公開徵集 👍${d.pollUpvoters?.length || 0} 👎${d.pollDownvoters?.length || 0} 💬${d.pollComments?.length || 0}`
                        : `Poll 👍${d.pollUpvoters?.length || 0} 👎${d.pollDownvoters?.length || 0} 💬${d.pollComments?.length || 0}`}
                    </span>
                  )}
                  {d.attachmentAssetName && (
                    <span className="badge badge-warn-subtle">
                      {lang === "zh" ? "暫存檔" : "Staged"}: {d.attachmentAssetName}
                    </span>
                  )}
                </div>
                <span className="muted-xs">
                  {d.createdBy} · {new Date(d.updatedAt || d.createdAt).toLocaleString()}
                </span>
              </div>

              {d.url && (
                <p className="board-meta">
                  <a href={d.url} target="_blank" rel="noreferrer" className="text-link">
                    <span>{d.url}</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </p>
              )}

              {d.optionDescription && (
                <p className="muted-sm" style={{ margin: 0 }}>
                  <strong>{lang === "zh" ? "unsup 可選說明：" : "unsup option note: "}</strong>
                  {d.optionDescription} ({d.optionDefault !== false ? (lang === "zh" ? "預設勾選" : "Default ON") : lang === "zh" ? "預設不勾" : "Default OFF"})
                </p>
              )}

              {d.notes && <p className="board-notes">{d.notes}</p>}

              <div className="row-gap wrap-row">
                <button
                  type="button"
                  className="btn btn-xs btn-primary btn-nowrap"
                  disabled={busyId === d.id || isOffline}
                  onClick={() => void promoteToQueue(d, "required")}
                >
                  <RocketIcon size={12} />
                  <span>
                    {d.kind === "mod" && d.side === "server"
                      ? lang === "zh"
                        ? "移入待發佈（僅伺服器端）"
                        : "Move to Queue (Server-only)"
                      : lang === "zh"
                        ? "轉為必裝並移入待發佈"
                        : "Promote as Required"}
                  </span>
                </button>
                {!(d.kind === "mod" && d.side === "server") && (
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary btn-nowrap"
                    disabled={busyId === d.id || isOffline}
                    onClick={() => {
                      setPromoteOptTarget(d);
                      setPromoteOptDefault(d.optionDefault !== false);
                      setPromoteOptDesc(d.optionDescription || "");
                    }}
                  >
                    <SlidersIcon size={12} />
                    <span>{lang === "zh" ? "轉為可選並移入待發佈" : "Promote as Optional"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-xs btn-ghost btn-nowrap"
                  disabled={busyId === d.id}
                  onClick={() => openEditModal(d)}
                >
                  <EditIcon size={12} />
                  <span>{lang === "zh" ? "編輯" : "Edit"}</span>
                </button>
                {isOwner && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-nowrap"
                    disabled={busyId === d.id || isOffline}
                    onClick={() => void handleToggleOwnerOnly(d)}
                  >
                    <LockIcon size={12} />
                    <span>
                      {d.ownerOnly
                        ? lang === "zh"
                          ? "取消私密"
                          : "Share with Admins"
                        : lang === "zh"
                          ? "設為僅 Owner 可見"
                          : "Owner Only"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-nowrap"
                  disabled={busyId === d.id || isOffline}
                  onClick={() => void handleDelete(d)}
                >
                  <TrashIcon size={12} />
                  <span>{lang === "zh" ? "刪除" : "Delete"}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Edit Draft Modal */}
      <ModalDialog
        open={Boolean(editTarget)}
        title={lang === "zh" ? "編輯未決定草稿" : "Edit Draft"}
        onClose={() => setEditTarget(null)}
        closeLabel={lang === "zh" ? "關閉" : "Close"}
      >
        {editTarget && (
          <form className="stack-md" onSubmit={handleSaveEdit}>
            <div className="field">
              <label htmlFor="draft-edit-name">{lang === "zh" ? "項目名稱" : "Name"}</label>
              <input
                id="draft-edit-name"
                type="text"
                className="input"
                maxLength={140}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="draft-edit-url">{lang === "zh" ? "來源連結 (URL)" : "Source URL"}</label>
              <input
                id="draft-edit-url"
                type="url"
                className="input"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>

            {editTarget.kind === "mod" ? (
              <div className="field">
                <label htmlFor="draft-edit-side">{lang === "zh" ? "模組端點" : "Mod Side"}</label>
                <select
                  id="draft-edit-side"
                  className="input"
                  value={editSide}
                  onChange={(e) => setEditSide(e.target.value as "both" | "client" | "server")}
                >
                  <option value="both">{lang === "zh" ? "客戶端及伺服器端" : "Client & Server"}</option>
                  <option value="client">{lang === "zh" ? "客戶端" : "Client"}</option>
                  <option value="server">{lang === "zh" ? "僅伺服器端（免玩家下載）" : "Server Only (No Player Download)"}</option>
                </select>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="draft-edit-rp-mode">{lang === "zh" ? "資源包套用模式" : "Resource Pack Mode"}</label>
                <select
                  id="draft-edit-rp-mode"
                  className="input"
                  value={editRpMode}
                  onChange={(e) => setEditRpMode(e.target.value as "auto" | "optional")}
                >
                  <option value="auto">{lang === "zh" ? "進遊戲自動套用" : "Auto-Apply on Launch"}</option>
                  <option value="optional">{lang === "zh" ? "遊戲內手動啟用" : "Manual enable in-game"}</option>
                </select>
              </div>
            )}

            {editTarget.kind === "mod" && editSide === "server" ? (
              <p className="muted-sm">{serverOnlyInstallNote(lang)}</p>
            ) : (
              <div className="optional-box stack-sm">
                {editTarget.kind === "mod" && editSide === "both" && (
                  <p className="muted-sm">{bothOptionalWarning(lang)}</p>
                )}
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={editOptDefault}
                    onChange={(e) => setEditOptDefault(e.target.checked)}
                  />
                  <span>
                    {lang === "zh"
                      ? "轉為「可選」時於 unsup 彈窗預設勾選"
                      : "Pre-checked in unsup popup if promoted as Optional"}
                  </span>
                </label>
                <div className="field">
                  <label htmlFor="draft-edit-opt-desc">
                    {lang === "zh" ? "unsup 啟動彈窗簡短說明（選填）" : "unsup launch prompt description (optional)"}
                  </label>
                  <input
                    id="draft-edit-opt-desc"
                    type="text"
                    className="input input-sm"
                    maxLength={200}
                    value={editOptDesc}
                    onChange={(e) => setEditOptDesc(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="draft-edit-notes">{lang === "zh" ? "內部備註（選填）" : "Internal Notes (optional)"}</label>
              <textarea
                id="draft-edit-notes"
                className="input textarea"
                rows={3}
                maxLength={600}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>

            {!(isOwner && editOwnerOnly) && (
              <div className="optional-box stack-sm">
                <div className="field">
                  <label htmlFor="draft-edit-visibility">
                    {lang === "zh" ? "草稿公開度" : "Draft Visibility"}
                  </label>
                  <select
                    id="draft-edit-visibility"
                    className="input input-sm"
                    value={editVisibility}
                    onChange={(e) =>
                      setEditVisibility(e.target.value as import("../../shared/types").DraftVisibility)
                    }
                  >
                    <option value="private">
                      {lang === "zh" ? "私密草稿（僅後台可見）" : "Private (Console only)"}
                    </option>
                    <option value="teaser">
                      {lang === "zh"
                        ? "模糊預告（清單顯示鎖定佔位，不洩漏名稱）"
                        : "Teaser (Blurred locked slot, no name leak)"}
                    </option>
                    <option value="feedback">
                      {lang === "zh"
                        ? "公開徵集意見（顯示於建議板供投票與留言）"
                        : "Official Poll (Shown on Board for votes & comments)"}
                    </option>
                  </select>
                </div>

                {editVisibility === "teaser" && (
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor="draft-teaser-zh" className="muted-xs">
                        {lang === "zh" ? "中文預告提示字（留空用預設）" : "Chinese Teaser Notice"}
                      </label>
                      <input
                        id="draft-teaser-zh"
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={editTeaserZh}
                        onChange={(e) => setEditTeaserZh(e.target.value)}
                        placeholder={lang === "zh" ? "籌備中，敬請期待" : "In preparation"}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="draft-teaser-en" className="muted-xs">
                        {lang === "zh" ? "英文預告提示字（留空用預設）" : "English Teaser Notice"}
                      </label>
                      <input
                        id="draft-teaser-en"
                        type="text"
                        className="input input-sm"
                        maxLength={240}
                        value={editTeaserEn}
                        onChange={(e) => setEditTeaserEn(e.target.value)}
                        placeholder="In preparation — check back soon."
                      />
                    </div>
                  </div>
                )}

                {(editVisibility === "teaser" || editVisibility === "feedback") && (
                  <div className="field-grid-2">
                    <div className="field">
                      <label htmlFor="draft-poll-expires" className="muted-xs">
                        {lang === "zh" ? "截止時間（留空即不限期）" : "Expiry (blank = no limit)"}
                      </label>
                      <input
                        id="draft-poll-expires"
                        type="datetime-local"
                        className="input input-sm"
                        value={editPollExpiresAt}
                        onChange={(e) => setEditPollExpiresAt(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="draft-poll-expire-act" className="muted-xs">
                        {lang === "zh" ? "到期後動作" : "On Expiry"}
                      </label>
                      <select
                        id="draft-poll-expire-act"
                        className="input input-sm"
                        value={editPollExpireAction}
                        onChange={(e) =>
                          setEditPollExpireAction(e.target.value as import("../../shared/types").DraftExpireAction)
                        }
                      >
                        <option value="lock">
                          {lang === "zh" ? "自動鎖定投票／留言" : "Auto-lock voting & comments"}
                        </option>
                        <option value="hide">{lang === "zh" ? "自動隱藏" : "Auto-hide"}</option>
                      </select>
                    </div>
                  </div>
                )}

                {editVisibility === "feedback" && (
                  <div className="field">
                    <label htmlFor="draft-poll-cleanup-act" className="muted-xs">
                      {lang === "zh" ? "正式發佈或刪除草稿後" : "After Publish / Delete"}
                    </label>
                    <select
                      id="draft-poll-cleanup-act"
                      className="input input-sm"
                      value={editPollCleanupAction}
                      onChange={(e) =>
                        setEditPollCleanupAction(
                          e.target.value as import("../../shared/types").DraftCleanupAction
                        )
                      }
                    >
                      <option value="delete">
                        {lang === "zh" ? "自動刪除對應徵集貼" : "Auto-delete poll"}
                      </option>
                      <option value="archive">
                        {lang === "zh" ? "自動歸檔保留唯讀" : "Auto-archive (read-only)"}
                      </option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {isOwner && (
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={editOwnerOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEditOwnerOnly(checked);
                    if (checked) setEditVisibility("private");
                  }}
                />
                <span>
                  {lang === "zh"
                    ? "僅 Owner 可見（對一般管理員隱藏此草稿）"
                    : "Owner Only (hide this draft from delegated admins)"}
                </span>
              </label>
            )}

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={busyId === editTarget.id || isOffline}>
                <CheckIcon size={13} />
                <span>{lang === "zh" ? "儲存草稿" : "Save Draft"}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setEditTarget(null)}>
                {lang === "zh" ? "取消" : "Cancel"}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Promote as Optional Modal */}
      <ModalDialog
        open={Boolean(promoteOptTarget)}
        title={lang === "zh" ? "轉為「可選」並移入待發佈隊列" : "Promote as Optional & Queue"}
        onClose={() => setPromoteOptTarget(null)}
        closeLabel={lang === "zh" ? "關閉" : "Close"}
      >
        {promoteOptTarget && (
          <form
            className="stack-md"
            onSubmit={(e) => {
              e.preventDefault();
              void promoteToQueue(promoteOptTarget, "optional", {
                optionDefault: promoteOptDefault,
                optionDescription: promoteOptDesc
              });
            }}
          >
            <div>
              <strong>{promoteOptTarget.name}</strong>
              {promoteOptTarget.kind === "mod" && promoteOptTarget.side === "both" && (
                <p className="muted-sm" style={{ marginTop: "0.3rem" }}>
                  {bothOptionalWarning(lang)}
                </p>
              )}
            </div>

            <label className="check-inline">
              <input
                type="checkbox"
                checked={promoteOptDefault}
                onChange={(e) => setPromoteOptDefault(e.target.checked)}
              />
              <span>
                {lang === "zh"
                  ? "unsup 啟動彈窗預設勾選（玩家仍可自行取消）"
                  : "Pre-checked by default in unsup launch prompt"}
              </span>
            </label>

            <div className="field">
              <label htmlFor="promote-opt-desc">
                {lang === "zh" ? "unsup 彈窗簡短說明（選填）" : "Short description for unsup prompt (optional)"}
              </label>
              <input
                id="promote-opt-desc"
                type="text"
                className="input"
                maxLength={200}
                value={promoteOptDesc}
                onChange={(e) => setPromoteOptDesc(e.target.value)}
                placeholder={
                  lang === "zh"
                    ? "例如：效能優化模組，低配電腦建議開啟"
                    : "e.g. Performance boost mod, recommended for lower-end PCs"
                }
              />
            </div>

            <div className="row-gap wrap-row">
              <button
                type="submit"
                className="btn btn-primary btn-nowrap"
                disabled={busyId === promoteOptTarget.id || isOffline}
              >
                <RocketIcon size={13} />
                <span>{lang === "zh" ? "確認轉為可選並移入隊列" : "Confirm Optional & Queue"}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setPromoteOptTarget(null)}>
                {lang === "zh" ? "取消" : "Cancel"}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </section>
  );
}
