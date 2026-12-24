import React, { useEffect, useMemo, useState } from "react";
import type {
  AternosTodoItem,
  BatchOperation,
  Lang,
  ModrinthSearchHit,
  ModUpdateCheckItem,
  PackInventory,
  PortalConfig,
  PublicUser,
  SuggestionItem
} from "../../shared/types";
import { api } from "../api";
import { DECLINE_PRESETS, getDict } from "../i18n";
import { Avatar } from "./Avatar";
import {
  AlertIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  InboxIcon,
  KeyIcon,
  ListIcon,
  PackageIcon,
  RefreshIcon,
  RocketIcon,
  SearchIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
  UsersIcon,
  WrenchIcon
} from "./Icons";
import { ModalDialog } from "./ModalDialog";

interface AdminDashboardProps {
  lang: Lang;
  currentUser: PublicUser;
  config: PortalConfig;
  pack: PackInventory | null;
  suggestions: SuggestionItem[];
  initialTab?: "members" | "modrinth" | "external" | "manage" | "review";
  onRefreshAll: () => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
  onCopy: (text: string, label?: string) => void;
  onPendingCountChange: (count: number) => void;
}

export function AdminDashboard({
  lang,
  currentUser,
  config,
  pack,
  suggestions,
  initialTab = "members",
  onRefreshAll,
  onToast,
  onCopy,
  onPendingCountChange
}: AdminDashboardProps) {
  const t = getDict(lang);
  const isOwner = currentUser.role === "owner";
  const [subTab, setSubTab] = useState<"members" | "modrinth" | "external" | "manage" | "review">(initialTab);

  const [users, setUsers] = useState<PublicUser[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [usersLoading, setUsersLoading] = useState(false);

  const [queue, setQueue] = useState<BatchOperation[]>([]);
  const [publishing, setPublishing] = useState(false);

  const [mrType, setMrType] = useState<"mod" | "resourcepack">("mod");
  const [mrQuery, setMrQuery] = useState("");
  const [mrOnly1194, setMrOnly1194] = useState(true);
  const [mrHits, setMrHits] = useState<ModrinthSearchHit[]>([]);
  const [mrLoading, setMrLoading] = useState(false);
  const [mrSideMap, setMrSideMap] = useState<Record<string, "both" | "client">>({});
  const [mrOptMap, setMrOptMap] = useState<Record<string, boolean>>({});
  const [mrRpModeMap, setMrRpModeMap] = useState<Record<string, "auto" | "optional">>({});
  const [mrSelected, setMrSelected] = useState<Record<string, boolean>>({});

  const [extKind, setExtKind] = useState<"rp_auto" | "rp_optional" | "mod_both" | "mod_client" | "curseforge">("rp_auto");
  const [extUrl, setExtUrl] = useState("");
  const [extName, setExtName] = useState("");
  const [extOptional, setExtOptional] = useState(false);
  const [extOptDefault, setExtOptDefault] = useState(true);
  const [extOptDesc, setExtOptDesc] = useState("");
  const [zipMode, setZipMode] = useState<"auto" | "optional">("auto");
  const [uploadingZip, setUploadingZip] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [selectedRemovePaths, setSelectedRemovePaths] = useState<Record<string, boolean>>({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateItems, setUpdateItems] = useState<ModUpdateCheckItem[]>([]);

  // Optional client-only mod settings modal
  const [optTarget, setOptTarget] = useState<{
    path: string;
    name: string;
    side: "both" | "client" | "server";
  } | null>(null);
  const [optEnabled, setOptEnabled] = useState(false);
  const [optDefault, setOptDefault] = useState(true);
  const [optDesc, setOptDesc] = useState("");

  // Edit bilingual description modal (+ Workers AI auto-generate)
  const [descTarget, setDescTarget] = useState<{
    path: string;
    name: string;
    filename: string;
    kind: "mod" | "resourcepack";
    modrinthProjectId?: string;
  } | null>(null);
  const [descZh, setDescZh] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descSaving, setDescSaving] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiNotice, setAiNotice] = useState("");

  const [aternosResult, setAternosResult] = useState<{
    workflowUrl: string;
    aternosTodos: AternosTodoItem[];
  } | null>(null);
  const [whatsappModal, setWhatsappModal] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<SuggestionItem | null>(null);
  const [declineReason, setDeclineReason] = useState(DECLINE_PRESETS[0].bilingual);
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPwd, setResetPwd] = useState("");

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await api.adminListUsers();
      setUsers(res.users);
      setPendingCount(res.pendingCount);
      onPendingCountChange(res.pendingCount);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load members", "err");
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const pushQueue = (ops: BatchOperation[]) => {
    setQueue((prev) => [...prev, ...ops]);
    onToast(
      lang === "zh" ? `已加入 ${ops.length} 項到待發佈隊列` : `Added ${ops.length} item(s) to batch queue`,
      "ok"
    );
  };

  const handleApproveUser = async (u: PublicUser) => {
    try {
      await api.adminApproveUser(u.id);
      onToast(lang === "zh" ? `已批核會員「${u.displayName}」` : `Approved ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Approve failed", "err");
    }
  };

  const handleToggleUserRole = async (u: PublicUser) => {
    const nextRole = u.role === "admin" ? "member" : "admin";
    try {
      await api.adminSetUserRole(u.id, nextRole);
      onToast(
        lang === "zh"
          ? nextRole === "admin"
            ? `已將「${u.displayName}」設為管理員`
            : `已取消「${u.displayName}」嘅管理員權限`
          : nextRole === "admin"
            ? `Promoted ${u.displayName} to Admin`
            : `Revoked Admin role from ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Role update failed", "err");
    }
  };

  const handleToggleUserStatus = async (u: PublicUser) => {
    const next = u.status === "disabled" ? "approved" : "disabled";
    try {
      await api.adminSetUserStatus(u.id, next);
      onToast(
        lang === "zh"
          ? `已${next === "disabled" ? "停用" : "重新啟用"}「${u.displayName}」`
          : `${next === "disabled" ? "Disabled" : "Re-enabled"} ${u.displayName}`,
        "ok"
      );
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Status update failed", "err");
    }
  };

  const handleDeleteUser = async (u: PublicUser) => {
    try {
      await api.adminDeleteUser(u.id);
      onToast(lang === "zh" ? `已刪除帳號「${u.displayName}」` : `Deleted ${u.displayName}`, "ok");
      loadUsers();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Delete failed", "err");
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.adminResetPassword(resetTarget.id, resetPwd);
      onToast(
        lang === "zh" ? `已重設「${resetTarget.displayName}」密碼` : `Password reset for ${resetTarget.displayName}`,
        "ok"
      );
      setResetTarget(null);
      setResetPwd("");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Reset failed", "err");
    }
  };

  const handleMrSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mrQuery.trim()) return;
    setMrLoading(true);
    setMrSelected({});
    try {
      const res = await api.searchModrinth({
        q: mrQuery.trim(),
        type: mrType,
        only1194: mrType === "resourcepack" ? mrOnly1194 : true,
        limit: 12
      });
      setMrHits(res.hits);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Modrinth search failed", "err");
    } finally {
      setMrLoading(false);
    }
  };

  const buildMrOp = (hit: ModrinthSearchHit): BatchOperation | null => {
    const url = hit.latestVersionUrl || hit.pageUrl;
    if (!url) return null;
    if (hit.projectType === "mod") {
      const side = mrSideMap[hit.projectId] || "both";
      const isOpt = side === "client" && Boolean(mrOptMap[hit.projectId]);
      return {
        op: "modrinth_add",
        url,
        name: hit.title,
        side,
        meta_folder: "mods",
        mtr4Risk: hit.mtr4Risk,
        ...(isOpt ? { optional: true, optional_default: true } : {})
      };
    }
    const mode = mrRpModeMap[hit.projectId] || "auto";
    return {
      op: "modrinth_add",
      url,
      name: hit.title,
      meta_folder: mode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
      mtr4Risk: hit.mtr4Risk
    };
  };

  const queueSelectedMr = () => {
    const picked = mrHits.filter((h) => mrSelected[h.projectId]);
    if (picked.length === 0) return;
    const ops = picked.map(buildMrOp).filter((x): x is BatchOperation => x !== null);
    if (ops.length > 0) {
      pushQueue(ops);
      setMrSelected({});
    }
  };

  const handleAddExternal = (e: React.FormEvent) => {
    e.preventDefault();
    const url = extUrl.trim();
    if (!url) return;
    const name = extName.trim() || undefined;
    let op: BatchOperation;
    if (extKind === "rp_auto") op = { op: "url_add_rp_auto", url, name };
    else if (extKind === "rp_optional") op = { op: "url_add_rp_optional", url, name };
    else if (extKind === "curseforge") op = { op: "curseforge_add", url, name, side: "both" };
    else if (extKind === "mod_client") {
      op = {
        op: "url_add_mod",
        url,
        name,
        side: "client",
        ...(extOptional
          ? {
              optional: true,
              optional_default: extOptDefault,
              optional_description: extOptDesc.trim() || undefined
            }
          : {})
      };
    } else {
      op = { op: "url_add_mod", url, name, side: "both" };
    }
    pushQueue([op]);
    setExtUrl("");
    setExtName("");
    setExtOptional(false);
    setExtOptDesc("");
  };

  const openDescModal = (item: {
    path: string;
    name: string;
    filename: string;
    kind: "mod" | "resourcepack";
    modrinthProjectId?: string;
    descriptionZh?: string;
    descriptionEn?: string;
  }) => {
    setDescTarget({
      path: item.path,
      name: item.name,
      filename: item.filename,
      kind: item.kind,
      modrinthProjectId: item.modrinthProjectId
    });
    setDescZh(item.descriptionZh || "");
    setDescEn(item.descriptionEn || "");
    setAiNotice("");
  };

  const handleAiGenerateDescription = async () => {
    if (!descTarget) return;
    setAiGenerating(true);
    setAiNotice("");
    try {
      const res = await api.adminGenerateDescription({
        path: descTarget.path,
        name: descTarget.name,
        filename: descTarget.filename,
        kind: descTarget.kind,
        rawDescription: descEn || descZh || undefined,
        modrinthProjectId: descTarget.modrinthProjectId,
        save: false
      });
      if (res.zh) setDescZh(res.zh);
      if (res.en) setDescEn(res.en);
      if (!res.usedAi && res.fallbackReason) {
        setAiNotice(res.fallbackReason);
      } else {
        setAiNotice(
          lang === "zh"
            ? "已透過 Workers AI 生成雙語簡介，請檢查後點擊「儲存描述」。"
            : "Generated via Workers AI — review and click Save Description."
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI generation failed", "err");
    } finally {
      setAiGenerating(false);
    }
  };

  const handleSaveDescription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descTarget) return;
    setDescSaving(true);
    try {
      await api.adminSaveDescription({
        path: descTarget.path,
        zh: descZh.trim(),
        en: descEn.trim()
      });
      onToast(
        lang === "zh" ? `已儲存「${descTarget.name}」用途描述` : `Saved description for ${descTarget.name}`,
        "ok"
      );
      setDescTarget(null);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save description failed", "err");
    } finally {
      setDescSaving(false);
    }
  };

  const handleQueueOptional = (e: React.FormEvent) => {
    e.preventDefault();
    if (!optTarget) return;
    if (optEnabled && optTarget.side !== "client") {
      onToast(t.optionalBothBlocked, "err");
      return;
    }
    pushQueue([
      {
        op: "set_optional",
        path: optTarget.path,
        name: optTarget.name,
        side: optTarget.side,
        optional: optEnabled,
        default: optDefault,
        description: optDesc.trim() || undefined
      }
    ]);
    setOptTarget(null);
  };

  const handleZipFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      onToast(lang === "zh" ? "請選擇 .zip 資源包檔案" : "Please select a .zip file", "err");
      return;
    }
    setUploadingZip(true);
    try {
      const uploaded = await api.adminUploadRelease(file);
      const op: BatchOperation =
        zipMode === "auto"
          ? { op: "url_add_rp_auto", url: uploaded.downloadUrl, name: uploaded.assetName.replace(/\.zip$/i, "") }
          : { op: "url_add_rp_optional", url: uploaded.downloadUrl, name: uploaded.assetName.replace(/\.zip$/i, "") };
      pushQueue([op]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Upload failed", "err");
    } finally {
      setUploadingZip(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const res = await api.adminCheckUpdates();
      setUpdateItems(res.updates);
      onToast(
        lang === "zh"
          ? `已檢查 ${res.updates.length} 個 Modrinth 模組`
          : `Checked ${res.updates.length} Modrinth mods`,
        "ok"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update check failed", "err");
    } finally {
      setCheckingUpdates(false);
    }
  };

  const queueBatchRemovals = () => {
    const ops: BatchOperation[] = [];
    for (const m of pack?.mods || []) {
      if (selectedRemovePaths[m.path]) {
        ops.push({ op: "remove", path: m.path, name: m.name, side: m.side, kind: "mod" });
      }
    }
    for (const rp of pack?.resourcePacks || []) {
      if (selectedRemovePaths[rp.path]) {
        ops.push({ op: "remove", path: rp.path, name: rp.name, kind: "resourcepack" });
      }
    }
    if (ops.length > 0) {
      pushQueue(ops);
      setSelectedRemovePaths({});
    }
  };

  const handlePublishBatch = async () => {
    if (queue.length === 0) return;
    setPublishing(true);
    try {
      const res = await api.adminBatchSync(queue);
      setQueue([]);
      setAternosResult({ workflowUrl: res.workflowUrl, aternosTodos: res.aternosTodos });
      onToast(lang === "zh" ? "已觸發單次批量同步 Workflow！" : "Batch sync workflow dispatched!", "ok");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Batch sync failed", "err");
    } finally {
      setPublishing(false);
    }
  };

  const handleApproveSuggestion = async (s: SuggestionItem, addToQueueAlso: boolean) => {
    const decision = s.type === "mod-update" ? "updated" : "approved";
    try {
      const res = await api.adminResolveSuggestion(s.issueNumber, { decision });
      if (addToQueueAlso && s.targetUrl) {
        if (s.type === "mod-update" && s.modFile && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            {
              op: "modrinth_update",
              path: s.modFile,
              name: s.targetName,
              url: s.targetUrl,
              side: "both"
            }
          ]);
        } else if (s.type === "mod" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([{ op: "modrinth_add", url: s.targetUrl, name: s.targetName, side: "both", meta_folder: "mods" }]);
        } else if (s.type === "resourcepack" && s.targetUrl.includes("modrinth.com/")) {
          pushQueue([
            { op: "modrinth_add", url: s.targetUrl, name: s.targetName, meta_folder: "config/paxi/resourcepacks" }
          ]);
        } else if (s.type === "resourcepack") {
          pushQueue([{ op: "url_add_rp_auto", url: s.targetUrl, name: s.targetName }]);
        }
      }
      setWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Resolve failed", "err");
    }
  };

  const handleConfirmDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget || !declineReason.trim()) return;
    try {
      const res = await api.adminResolveSuggestion(declineTarget.issueNumber, {
        decision: "declined",
        reason: declineReason.trim()
      });
      setDeclineTarget(null);
      setWhatsappModal(res.whatsappMessage);
      onRefreshAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Decline failed", "err");
    }
  };

  const pendingSuggestions = useMemo(() => suggestions.filter((s) => s.status === "pending"), [suggestions]);
  const pendingUsers = useMemo(() => users.filter((u) => u.status === "pending"), [users]);
  const otherUsers = useMemo(() => users.filter((u) => u.status !== "pending"), [users]);
  const selectedRemoveCount = Object.values(selectedRemovePaths).filter(Boolean).length;

  const describeOp = (op: BatchOperation): string => {
    switch (op.op) {
      case "modrinth_add":
        return `[Modrinth +] ${op.name || op.url} (${
          op.meta_folder === "config/paxi/resourcepacks"
            ? "Paxi Auto"
            : op.meta_folder === "resourcepacks"
              ? "Optional RP"
              : `${op.side || "both"}${op.optional ? " · Optional" : ""}`
        })`;
      case "modrinth_update":
        return `[Update] ${op.name || op.path} ${op.newVersion ? `→ ${op.newVersion}` : ""}`;
      case "curseforge_add":
        return `[CurseForge +] ${op.name || op.url} (${op.side || "both"}${op.optional ? " · Optional" : ""})`;
      case "url_add_rp_auto":
        return `[RP Auto/Paxi +] ${op.name || op.url}`;
      case "url_add_rp_optional":
        return `[RP Optional +] ${op.name || op.url}`;
      case "url_add_mod":
        return `[URL Mod +] ${op.name || op.url} (${op.side || "both"}${op.optional ? " · Optional" : ""})`;
      case "set_optional":
        return `[Optional] ${op.name || op.path} → ${op.optional ? `ON (default=${op.default !== false})` : "OFF"}`;
      case "move_rp":
        return `[Move RP] ${op.name || op.from} → ${op.to_mode === "auto" ? "Paxi Auto" : "Optional"}`;
      case "remove":
        return `[Remove] ${op.name || op.path}`;
    }
  };

  return (
    <div className="admin-layout">
      <div className="admin-main stack-md">
        {/* Admin Sub-tabs */}
        <div className="card tab-bar-card">
          <div className="tablist wrap-tabs" role="tablist" aria-label="Admin sections">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "members"}
              className={`tab-btn ${subTab === "members" ? "active" : ""}`}
              onClick={() => setSubTab("members")}
            >
              <UsersIcon size={15} />
              <span>{t.adminTabMembers}</span>
              {pendingCount > 0 && <span className="red-dot-badge">{pendingCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "modrinth"}
              className={`tab-btn ${subTab === "modrinth" ? "active" : ""}`}
              onClick={() => setSubTab("modrinth")}
            >
              <SearchIcon size={15} />
              <span>{t.adminTabModrinth}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "external"}
              className={`tab-btn ${subTab === "external" ? "active" : ""}`}
              onClick={() => setSubTab("external")}
            >
              <PackageIcon size={15} />
              <span>{t.adminTabExternal}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "manage"}
              className={`tab-btn ${subTab === "manage" ? "active" : ""}`}
              onClick={() => setSubTab("manage")}
            >
              <WrenchIcon size={15} />
              <span>{t.adminTabManage}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "review"}
              className={`tab-btn ${subTab === "review" ? "active" : ""}`}
              onClick={() => setSubTab("review")}
            >
              <InboxIcon size={15} />
              <span>{t.adminTabReview}</span>
              {pendingSuggestions.length > 0 && <span className="count-pill">{pendingSuggestions.length}</span>}
            </button>
          </div>
        </div>

        {/* 1. Members Management */}
        {subTab === "members" && (
          <section className="card stack-md">
            <div className="section-toolbar">
              <h2 className="section-title">
                {t.pendingMembersTitle} ({pendingUsers.length})
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-nowrap"
                onClick={loadUsers}
                disabled={usersLoading}
              >
                <RefreshIcon size={13} />
                <span>{t.refresh}</span>
              </button>
            </div>
            {pendingUsers.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "暫無待批核帳號。" : "No pending registrations."}</p>
            ) : (
              <div className="member-list">
                {pendingUsers.map((u) => (
                  <div key={u.id} className="member-row member-row-pending">
                    <div className="member-id">
                      <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                      <div>
                        <strong>{u.displayName}</strong>
                        <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                    <div className="row-gap wrap-row">
                      <button
                        type="button"
                        className="btn btn-sm btn-success btn-nowrap"
                        onClick={() => handleApproveUser(u)}
                      >
                        <CheckIcon size={13} />
                        <span>{t.approveBtn}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger btn-nowrap"
                        onClick={() => handleDeleteUser(u)}
                      >
                        <TrashIcon size={13} />
                        <span>{t.rejectDeleteBtn}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <hr className="divider" />
            <h3 className="section-title-sm">
              {t.activeMembersTitle} ({otherUsers.length})
            </h3>
            {otherUsers.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "暫無已開通會員。" : "No active members yet."}</p>
            ) : (
              <div className="member-list">
                {otherUsers.map((u) => (
                  <div key={u.id} className="member-row">
                    <div className="member-id">
                      <Avatar name={u.displayName} color={u.avatarColor} initials={u.initials} src={u.avatarDataUrl} />
                      <div>
                        <div className="row-gap wrap-row">
                          <strong>{u.displayName}</strong>
                          <span className={`badge ${u.status === "disabled" ? "badge-danger" : "badge-both"}`}>
                            {u.status}
                          </span>
                          {u.role === "admin" && (
                            <span className="badge badge-paxi">{t.roleAdminBadge}</span>
                          )}
                        </div>
                        <div className="muted-sm">{new Date(u.createdAt).toLocaleString()}</div>
                      </div>
                    </div>
                    <div className="row-gap wrap-row">
                      {isOwner && u.status === "approved" && (
                        <button
                          type="button"
                          className={`btn btn-sm btn-nowrap ${u.role === "admin" ? "btn-ghost" : "btn-secondary"}`}
                          onClick={() => handleToggleUserRole(u)}
                        >
                          <ShieldIcon size={13} />
                          <span>{u.role === "admin" ? t.demoteAdminBtn : t.promoteAdminBtn}</span>
                        </button>
                      )}
                      {(isOwner || u.role !== "admin") && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-nowrap"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPwd("");
                            }}
                          >
                            <KeyIcon size={13} />
                            <span>{t.resetPwdBtn}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary btn-nowrap"
                            onClick={() => handleToggleUserStatus(u)}
                          >
                            {u.status === "disabled" ? t.enableBtn : t.disableBtn}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger btn-nowrap"
                            onClick={() => handleDeleteUser(u)}
                            aria-label={t.rejectDeleteBtn}
                          >
                            <TrashIcon size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 2. Modrinth Live Search + Batch Queue */}
        {subTab === "modrinth" && (
          <section className="card stack-md">
            <div className="section-toolbar">
              <div className="seg-control">
                <button
                  type="button"
                  className={`seg-btn ${mrType === "mod" ? "active" : ""}`}
                  onClick={() => {
                    setMrType("mod");
                    setMrHits([]);
                  }}
                >
                  {lang === "zh" ? "搜尋模組 (1.19.4 Fabric)" : "Search Mods (1.19.4 Fabric)"}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${mrType === "resourcepack" ? "active" : ""}`}
                  onClick={() => {
                    setMrType("resourcepack");
                    setMrHits([]);
                  }}
                >
                  {lang === "zh" ? "搜尋資源包" : "Search Resource Packs"}
                </button>
              </div>
              {Object.values(mrSelected).some(Boolean) && (
                <button type="button" className="btn btn-sm btn-primary btn-nowrap" onClick={queueSelectedMr}>
                  + {lang === "zh" ? "將已勾選加入隊列" : "Queue Selected"} (
                  {Object.values(mrSelected).filter(Boolean).length})
                </button>
              )}
            </div>

            <form className="search-row" onSubmit={handleMrSearch}>
              <input
                type="search"
                className="input"
                value={mrQuery}
                onChange={(e) => setMrQuery(e.target.value)}
                placeholder={mrType === "mod" ? t.modrinthSearchPlaceholder : t.modrinthRpSearchPlaceholder}
              />
              {mrType === "resourcepack" && (
                <label className="toggle-pill">
                  <input
                    type="checkbox"
                    checked={mrOnly1194}
                    onChange={(e) => setMrOnly1194(e.target.checked)}
                  />
                  <span>{mrOnly1194 ? t.only1194Toggle : t.allVersionsToggle}</span>
                </label>
              )}
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={mrLoading}>
                <SearchIcon size={14} />
                <span>{mrLoading ? "..." : t.searchBtn}</span>
              </button>
            </form>

            <div className="mr-results">
              {mrHits.map((h) => (
                <div key={h.projectId} className="mr-hit mr-hit-admin">
                  <input
                    type="checkbox"
                    checked={Boolean(mrSelected[h.projectId])}
                    onChange={(e) => setMrSelected((prev) => ({ ...prev, [h.projectId]: e.target.checked }))}
                    aria-label={h.title}
                  />
                  {h.iconUrl ? (
                    <img src={h.iconUrl} alt="" className="mr-icon" loading="lazy" />
                  ) : (
                    <div className="mr-icon mr-icon-placeholder">
                      <PackageIcon size={18} />
                    </div>
                  )}
                  <div className="mr-hit-info">
                    <div className="mr-hit-title">
                      <a href={h.pageUrl} target="_blank" rel="noreferrer" className="text-link">
                        <strong>{h.title}</strong>
                      </a>
                      {h.latestVersionNumber && <span className="version-tag">{h.latestVersionNumber}</span>}
                      {h.mtr4Risk && (
                        <span className="badge badge-danger" title={h.mtr4WarningReason}>
                          <AlertIcon size={12} />
                          <span>{t.mtr4RiskBadge}</span>
                        </span>
                      )}
                    </div>
                    <p className="muted-sm line-clamp-2">{h.description}</p>
                    {h.mtr4WarningReason && <p className="danger-note">{h.mtr4WarningReason}</p>}
                  </div>

                  <div className="mr-hit-controls">
                    {h.projectType === "mod" ? (
                      <>
                        <select
                          className="input input-xs"
                          value={mrSideMap[h.projectId] || "both"}
                          onChange={(e) => {
                            const nextSide = e.target.value as "both" | "client";
                            setMrSideMap((prev) => ({ ...prev, [h.projectId]: nextSide }));
                            if (nextSide !== "client") {
                              setMrOptMap((prev) => ({ ...prev, [h.projectId]: false }));
                            }
                          }}
                        >
                          <option value="both">{t.sideBoth}</option>
                          <option value="client">{t.sideClient}</option>
                        </select>
                        {(mrSideMap[h.projectId] || "both") === "client" && (
                          <label className="toggle-pill toggle-pill-xs">
                            <input
                              type="checkbox"
                              checked={Boolean(mrOptMap[h.projectId])}
                              onChange={(e) =>
                                setMrOptMap((prev) => ({ ...prev, [h.projectId]: e.target.checked }))
                              }
                            />
                            <span>{t.optionalModBadge}</span>
                          </label>
                        )}
                      </>
                    ) : (
                      <select
                        className="input input-xs"
                        value={mrRpModeMap[h.projectId] || "auto"}
                        onChange={(e) =>
                          setMrRpModeMap((prev) => ({ ...prev, [h.projectId]: e.target.value as "auto" | "optional" }))
                        }
                      >
                        <option value="auto">{t.rpAuto}</option>
                        <option value="optional">{t.rpOptional}</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-primary btn-nowrap"
                      onClick={() => {
                        const op = buildMrOp(h);
                        if (op) pushQueue([op]);
                      }}
                    >
                      + {t.addToQueue}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3. External URL & Local ZIP Upload */}
        {subTab === "external" && (
          <div className="stack-md">
            <section className="card stack-sm">
              <h2 className="section-title">{t.uploadZipTitle}</h2>
              <p className="muted-note">{t.uploadZipHint}</p>
              <div className="row-gap wrap-row">
                <label className="muted-sm">
                  {lang === "zh" ? "上傳後自動放入：" : "Queue destination:"}
                </label>
                <select
                  className="input input-sm"
                  value={zipMode}
                  onChange={(e) => setZipMode(e.target.value as "auto" | "optional")}
                >
                  <option value="auto">{t.rpAuto}</option>
                  <option value="optional">{t.rpOptional}</option>
                </select>
              </div>
              <label
                className={`dropzone ${dragOver ? "dropzone-active" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleZipFile(e.dataTransfer.files?.[0]);
                }}
              >
                <input
                  type="file"
                  accept=".zip"
                  className="sr-only"
                  disabled={uploadingZip}
                  onChange={(e) => {
                    handleZipFile(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
                <span className="dropzone-inner">
                  <UploadIcon size={18} />
                  <span>
                    {uploadingZip
                      ? lang === "zh"
                        ? "正在上傳至 GitHub Releases..."
                        : "Uploading to GitHub Releases..."
                      : lang === "zh"
                        ? "點此選擇或拖拉 .zip 資源包檔案到此"
                        : "Click or drag & drop a .zip resource pack here"}
                  </span>
                </span>
              </label>
            </section>

            <section className="card stack-sm">
              <h2 className="section-title">{t.externalUrlTitle}</h2>
              <form className="stack-sm" onSubmit={handleAddExternal}>
                <div className="field-grid-2">
                  <div className="field">
                    <label>{lang === "zh" ? "加入類型" : "Operation Type"}</label>
                    <select
                      className="input"
                      value={extKind}
                      onChange={(e) => {
                        const v = e.target.value as typeof extKind;
                        setExtKind(v);
                        if (v !== "mod_client") setExtOptional(false);
                      }}
                    >
                      <option value="rp_auto">{t.rpAuto} (.zip URL)</option>
                      <option value="rp_optional">{t.rpOptional} (.zip URL)</option>
                      <option value="mod_both">{lang === "zh" ? "外部直鏈 Mod（雙端）" : "Direct Mod URL (Both)"}</option>
                      <option value="mod_client">{lang === "zh" ? "外部直鏈 Mod（純客戶端）" : "Direct Mod URL (Client)"}</option>
                      <option value="curseforge">CurseForge Mod URL</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{lang === "zh" ? "顯示名稱（可留空自動產生）" : "Display Name (optional)"}</label>
                    <input
                      type="text"
                      className="input"
                      value={extName}
                      onChange={(e) => setExtName(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>URL</label>
                  <input
                    type="url"
                    className="input"
                    value={extUrl}
                    onChange={(e) => setExtUrl(e.target.value)}
                    placeholder="https://github.com/.../releases/download/..."
                    required
                  />
                </div>
                {extKind === "mod_client" && (
                  <div className="optional-box stack-sm">
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={extOptional}
                        onChange={(e) => setExtOptional(e.target.checked)}
                      />
                      <span>{t.optionalEnableLabel}</span>
                    </label>
                    {extOptional && (
                      <>
                        <label className="check-inline">
                          <input
                            type="checkbox"
                            checked={extOptDefault}
                            onChange={(e) => setExtOptDefault(e.target.checked)}
                          />
                          <span>{t.optionalDefaultLabel}</span>
                        </label>
                        <input
                          type="text"
                          className="input input-sm"
                          value={extOptDesc}
                          onChange={(e) => setExtOptDesc(e.target.value)}
                          placeholder={t.optionalDescLabel}
                          maxLength={200}
                        />
                      </>
                    )}
                  </div>
                )}
                <button type="submit" className="btn btn-primary">
                  + {t.addToQueue}
                </button>
              </form>
            </section>
          </div>
        )}

        {/* 4. Existing Inventory + Check Mod Updates */}
        {subTab === "manage" && (
          <div className="stack-md">
            <section className="card stack-sm">
              <div className="section-toolbar">
                <h2 className="section-title icon-heading">
                  <RefreshIcon size={16} />
                  <span>{t.checkUpdatesBtn}</span>
                </h2>
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-nowrap"
                  onClick={handleCheckUpdates}
                  disabled={checkingUpdates}
                >
                  {checkingUpdates ? t.checkingUpdates : t.checkUpdatesBtn}
                </button>
              </div>

              {updateItems.length > 0 && (
                <div className="update-list">
                  {updateItems.map((u) => (
                    <div key={u.path} className="update-row">
                      <div className="update-row-info">
                        <div className="row-gap wrap-row">
                          <strong>{u.name}</strong>
                          <span className={`badge ${u.side === "client" ? "badge-client" : "badge-both"}`}>
                            {u.side}
                          </span>
                        </div>
                        <div className="muted-sm mono break-word">
                          {u.currentVersionLabel} → {u.latestVersionNumber || "?"}
                        </div>
                      </div>
                      <div className="row-gap wrap-row">
                        {u.latestIsMtr4Risk && (
                          <span className="badge badge-danger">
                            <AlertIcon size={12} />
                            <span>{t.mtr4RiskBadge}</span>
                          </span>
                        )}
                        {u.hasSafeUpdate && u.safeUpdateVersionUrl ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-success btn-nowrap"
                            onClick={() =>
                              pushQueue([
                                {
                                  op: "modrinth_update",
                                  path: u.path,
                                  name: u.name,
                                  url: u.safeUpdateVersionUrl!,
                                  side: u.side === "client" ? "client" : "both",
                                  currentVersion: u.currentVersionLabel,
                                  newVersion: u.safeUpdateVersionNumber
                                }
                              ])
                            }
                          >
                            <ArrowUpIcon size={13} />
                            <span>
                              {t.safeUpdateAvailable} ({u.safeUpdateVersionNumber})
                            </span>
                          </button>
                        ) : u.hasAnyNewer && u.latestIsMtr4Risk ? (
                          <span className="badge badge-warn-subtle">{t.onlyMtr4Newer}</span>
                        ) : (
                          <span className="badge badge-neutral">
                            <CheckIcon size={12} />
                            <span>{t.upToDate}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card stack-sm">
              <div className="section-toolbar">
                <h2 className="section-title">
                  {lang === "zh" ? "現有資源包與模組管理" : "Manage Existing Resource Packs & Mods"}
                </h2>
                {selectedRemoveCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger btn-nowrap"
                    onClick={queueBatchRemovals}
                  >
                    <TrashIcon size={13} />
                    <span>
                      {t.deleteSelected} ({selectedRemoveCount})
                    </span>
                  </button>
                )}
              </div>

              <h3 className="section-title-sm">{t.tabRps}</h3>
              {(pack?.resourcePacks || []).length === 0 ? (
                <p className="muted-note">{t.noRpsYet}</p>
              ) : (
                <div className="member-list">
                  {(pack?.resourcePacks || []).map((rp) => (
                    <div key={rp.path} className="member-row">
                      <label className="row-gap check-row-label">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedRemovePaths[rp.path])}
                          onChange={(e) =>
                            setSelectedRemovePaths((prev) => ({ ...prev, [rp.path]: e.target.checked }))
                          }
                        />
                        <div className="min-w-0">
                          <div className="row-gap wrap-row">
                            <strong>{rp.name}</strong>
                            <span className={`badge ${rp.mode === "auto" ? "badge-paxi" : "badge-optional"}`}>
                              {rp.mode === "auto" ? t.rpAuto : t.rpOptional}
                            </span>
                          </div>
                          <div className="muted-sm mono break-word">{rp.path}</div>
                        </div>
                      </label>
                      <div className="row-gap wrap-row">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-nowrap"
                          onClick={() =>
                            openDescModal({
                              path: rp.path,
                              name: rp.name,
                              filename: rp.filename,
                              kind: "resourcepack",
                              modrinthProjectId: rp.modrinthProjectId,
                              descriptionZh: rp.descriptionZh,
                              descriptionEn: rp.descriptionEn
                            })
                          }
                        >
                          <EditIcon size={13} />
                          <span>{t.editDescBtn}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          onClick={() =>
                            pushQueue([
                              {
                                op: "move_rp",
                                from: rp.path,
                                to_mode: rp.mode === "auto" ? "optional" : "auto",
                                name: rp.name
                              }
                            ])
                          }
                        >
                          ⇄ {rp.mode === "auto" ? t.moveToOptional : t.moveToAuto}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <hr className="divider" />
              <h3 className="section-title-sm">{t.tabMods}</h3>
              <div className="member-list">
                {(pack?.mods || []).map((m) => (
                  <div key={m.path} className="member-row">
                    <label className="row-gap check-row-label">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedRemovePaths[m.path])}
                        onChange={(e) =>
                          setSelectedRemovePaths((prev) => ({ ...prev, [m.path]: e.target.checked }))
                        }
                      />
                      <div className="min-w-0">
                        <div className="row-gap wrap-row">
                          <strong>{m.name}</strong>
                          <span className={`badge ${m.side === "client" ? "badge-client" : "badge-both"}`}>
                            {m.side === "client" ? t.sideClient : t.sideBoth}
                          </span>
                          {m.side === "client" && m.optional && (
                            <span className="badge badge-optional-mod">{t.optionalModBadge}</span>
                          )}
                        </div>
                        <div className="muted-sm mono break-word">{m.versionLabel}</div>
                      </div>
                    </label>
                    <div className="row-gap wrap-row">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-nowrap"
                        onClick={() =>
                          openDescModal({
                            path: m.path,
                            name: m.name,
                            filename: m.filename,
                            kind: "mod",
                            modrinthProjectId: m.modrinthProjectId,
                            descriptionZh: m.descriptionZh,
                            descriptionEn: m.descriptionEn
                          })
                        }
                      >
                        <EditIcon size={13} />
                        <span>{t.editDescBtn}</span>
                      </button>
                      {m.side === "client" && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary btn-nowrap"
                          onClick={() => {
                            setOptTarget({ path: m.path, name: m.name, side: m.side });
                            setOptEnabled(Boolean(m.optional));
                            setOptDefault(m.optionalDefault !== false);
                            setOptDesc(m.optionalDescription || "");
                          }}
                        >
                          <SlidersIcon size={13} />
                          <span>{t.optionalSettingBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* 5. Review Player Suggestions */}
        {subTab === "review" && (
          <section className="card stack-md">
            <h2 className="section-title icon-heading">
              <InboxIcon size={17} />
              <span>
                {t.adminTabReview} ({pendingSuggestions.length})
              </span>
            </h2>
            {pendingSuggestions.length === 0 ? (
              <p className="muted-note">{lang === "zh" ? "目前沒有待審核嘅玩家建議。" : "No pending suggestions."}</p>
            ) : (
              <div className="board-list">
                {pendingSuggestions.map((s) => (
                  <article key={s.issueNumber} className="board-item">
                    <div className="board-item-head">
                      <div className="board-item-title-row">
                        <span className="badge badge-neutral">{s.type}</span>
                        <a href={s.issueUrl} target="_blank" rel="noreferrer" className="issue-link">
                          #{s.issueNumber} {s.targetName}
                        </a>
                        {s.upvotes > 0 && (
                          <span className="upvote-pill">
                            <ArrowUpIcon size={12} />
                            <span>+{s.upvotes}</span>
                          </span>
                        )}
                      </div>
                      <div className="submitter-mini">
                        <Avatar
                          name={s.submitterName}
                          color={s.submitterAvatarColor}
                          src={s.submitterAvatarUrl}
                          size={22}
                        />
                        <span>{s.submitterName}</span>
                      </div>
                    </div>
                    {s.targetUrl && (
                      <p className="board-meta">
                        <a href={s.targetUrl} target="_blank" rel="noreferrer" className="text-link">
                          <span>{s.targetUrl}</span>
                          <ExternalLinkIcon size={12} />
                        </a>
                      </p>
                    )}
                    {s.notes && <p className="board-notes">{s.notes}</p>}
                    <div className="row-gap wrap-row">
                      <button
                        type="button"
                        className="btn btn-sm btn-success btn-nowrap"
                        onClick={() => handleApproveSuggestion(s, true)}
                      >
                        <CheckIcon size={13} />
                        <span>{lang === "zh" ? "批核並加入隊列" : "Approve & Queue"}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary btn-nowrap"
                        onClick={() => handleApproveSuggestion(s, false)}
                      >
                        <CheckIcon size={13} />
                        <span>{lang === "zh" ? "僅標記通過／已更新" : "Mark Resolved Only"}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger btn-nowrap"
                        onClick={() => {
                          setDeclineTarget(s);
                          setDeclineReason(DECLINE_PRESETS[0].bilingual);
                        }}
                      >
                        {lang === "zh" ? "拒絕" : "Decline"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Persistent Batch Publish Queue Sidebar */}
      <aside className="card queue-sidebar">
        <div className="section-toolbar">
          <h3 className="section-title-sm icon-heading">
            <ListIcon size={15} />
            <span>
              {t.queueTitle} ({queue.length})
            </span>
          </h3>
          {queue.length > 0 && (
            <button type="button" className="btn btn-xs btn-ghost btn-nowrap" onClick={() => setQueue([])}>
              {t.clearQueue}
            </button>
          )}
        </div>

        {queue.length === 0 ? (
          <p className="muted-note">{t.queueEmpty}</p>
        ) : (
          <ul className="queue-list">
            {queue.map((op, i) => (
              <li key={i} className="queue-item">
                <span className="queue-label">{describeOp(op)}</span>
                <button
                  type="button"
                  className="btn-icon-sm"
                  onClick={() => setQueue((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label="Remove from queue"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={queue.length === 0 || publishing}
          onClick={handlePublishBatch}
        >
          <RocketIcon size={15} />
          <span>{publishing ? t.publishing : t.publishAllBtn}</span>
        </button>
      </aside>

      {/* Aternos Sync Checklist Modal */}
      <ModalDialog
        open={Boolean(aternosResult)}
        title={t.aternosModalTitle}
        onClose={() => setAternosResult(null)}
        closeLabel={t.close}
      >
        {aternosResult && (
          <div className="stack-md">
            {aternosResult.aternosTodos.length === 0 ? (
              <div className="alert alert-ok alert-inline">
                <CheckIcon size={16} />
                <span>{t.aternosNoChanges}</span>
              </div>
            ) : (
              <>
                <p>{t.aternosReminder}</p>
                <div className="aternos-list">
                  {aternosResult.aternosTodos.map((item, i) => (
                    <div key={i} className="aternos-row">
                      <div className="min-w-0">
                        <span className="badge badge-both">{item.action.toUpperCase()}</span>{" "}
                        <strong>{item.name}</strong>
                        <div className="muted-sm mono break-word">{item.detail}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost btn-nowrap"
                        onClick={() => onCopy(item.name)}
                      >
                        <CopyIcon size={12} />
                        <span>{t.copy}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="row-gap wrap-row">
              <a
                href={config.aternosModsUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary btn-sm btn-nowrap"
              >
                <span>{t.openAternos}</span>
                <ExternalLinkIcon size={12} />
              </a>
              <a
                href={aternosResult.workflowUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm btn-nowrap"
              >
                <span>{t.openWorkflow}</span>
                <ExternalLinkIcon size={12} />
              </a>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* WhatsApp Bilingual Announcement Modal */}
      <ModalDialog
        open={Boolean(whatsappModal)}
        title={t.whatsappModalTitle}
        onClose={() => setWhatsappModal(null)}
        closeLabel={t.close}
      >
        {whatsappModal && (
          <div className="stack-md">
            <textarea className="input textarea mono" rows={8} readOnly value={whatsappModal} />
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-primary btn-nowrap"
                onClick={() => onCopy(whatsappModal, "WhatsApp")}
              >
                <CopyIcon size={14} />
                <span>{t.copy}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setWhatsappModal(null)}>
                {t.close}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Decline Suggestion Modal */}
      <ModalDialog
        open={Boolean(declineTarget)}
        title={t.declineModalTitle}
        onClose={() => setDeclineTarget(null)}
        closeLabel={t.close}
      >
        {declineTarget && (
          <form className="stack-md" onSubmit={handleConfirmDecline}>
            <p>
              #{declineTarget.issueNumber} <strong>{declineTarget.targetName}</strong>
            </p>
            <div className="preset-chips">
              {DECLINE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => setDeclineReason(p.bilingual)}
                >
                  {lang === "zh" ? p.zh : p.en}
                </button>
              ))}
            </div>
            <textarea
              className="input textarea"
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              required
            />
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-danger btn-nowrap">
                {t.confirmDecline}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setDeclineTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Reset Member Password Modal */}
      <ModalDialog
        open={Boolean(resetTarget)}
        title={`${t.resetPwdBtn}: ${resetTarget?.displayName || ""}`}
        onClose={() => setResetTarget(null)}
        closeLabel={t.close}
      >
        {resetTarget && (
          <form className="stack-md" onSubmit={handleResetPasswordSubmit}>
            <div className="field">
              <label htmlFor="reset-pwd-input">{t.passwordLabel}</label>
              <input
                id="reset-pwd-input"
                type="password"
                autoComplete="new-password"
                minLength={6}
                className="input"
                value={resetPwd}
                onChange={(e) => setResetPwd(e.target.value)}
                required
              />
            </div>
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap">
                {t.resetPwdBtn}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setResetTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Edit Bilingual Description Modal (+ Workers AI Auto-Generate) */}
      <ModalDialog
        open={Boolean(descTarget)}
        title={t.editDescModalTitle}
        onClose={() => setDescTarget(null)}
        closeLabel={t.close}
      >
        {descTarget && (
          <form className="stack-md" onSubmit={handleSaveDescription}>
            <div className="section-toolbar">
              <div className="min-w-0">
                <strong>{descTarget.name}</strong>
                <div className="muted-sm mono break-word">{descTarget.path}</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-secondary btn-nowrap"
                onClick={handleAiGenerateDescription}
                disabled={aiGenerating}
              >
                <SparklesIcon size={14} />
                <span>{aiGenerating ? t.aiGenerating : t.aiGenerateBtn}</span>
              </button>
            </div>

            {aiNotice && <div className="alert alert-ok">{aiNotice}</div>}

            <div className="field">
              <label htmlFor="edit-desc-zh">{t.descZhLabel}</label>
              <input
                id="edit-desc-zh"
                type="text"
                className="input"
                maxLength={200}
                value={descZh}
                onChange={(e) => setDescZh(e.target.value)}
                placeholder="留空則回退使用內建／Modrinth 簡介"
              />
            </div>

            <div className="field">
              <label htmlFor="edit-desc-en">{t.descEnLabel}</label>
              <input
                id="edit-desc-en"
                type="text"
                className="input"
                maxLength={200}
                value={descEn}
                onChange={(e) => setDescEn(e.target.value)}
                placeholder="Leave empty to fall back to built-in / Modrinth summary"
              />
            </div>

            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap" disabled={descSaving}>
                {descSaving ? "..." : t.saveDescBtn}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setDescTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Client-Only Optional Mod Settings Modal */}
      <ModalDialog
        open={Boolean(optTarget)}
        title={t.optionalModalTitle}
        onClose={() => setOptTarget(null)}
        closeLabel={t.close}
      >
        {optTarget && (
          <form className="stack-md" onSubmit={handleQueueOptional}>
            <div>
              <strong>{optTarget.name}</strong>
              <div className="muted-sm mono break-word">{optTarget.path}</div>
            </div>
            <label className="check-inline">
              <input
                type="checkbox"
                checked={optEnabled}
                onChange={(e) => setOptEnabled(e.target.checked)}
              />
              <span>{t.optionalEnableLabel}</span>
            </label>
            {optEnabled && (
              <>
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={optDefault}
                    onChange={(e) => setOptDefault(e.target.checked)}
                  />
                  <span>{t.optionalDefaultLabel}</span>
                </label>
                <div className="field">
                  <label htmlFor="opt-mod-desc">{t.optionalDescLabel}</label>
                  <input
                    id="opt-mod-desc"
                    type="text"
                    className="input"
                    maxLength={200}
                    value={optDesc}
                    onChange={(e) => setOptDesc(e.target.value)}
                  />
                </div>
              </>
            )}
            <div className="row-gap wrap-row">
              <button type="submit" className="btn btn-primary btn-nowrap">
                + {t.addToQueue}
              </button>
              <button type="button" className="btn btn-ghost btn-nowrap" onClick={() => setOptTarget(null)}>
                {t.cancel}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
