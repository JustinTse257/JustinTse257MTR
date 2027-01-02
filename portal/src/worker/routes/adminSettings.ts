import type {
  ItemHighlightBadge,
  LauncherVerifiedStatus,
  PackCategory,
  PackSortMode,
  PinnedNoticeBanner,
  ServerConnectionResponse,
  SuggestionBoardSettings,
  VisibilitySectionKey
} from "../../shared/types";
import { LAUNCHER_GUIDES } from "../../shared/launchers";
import {
  translateSiteContent,
  type SiteContentTranslateDirection,
  type SiteContentTranslateKind
} from "../ai";
import { notifyAdminUserCreated } from "../discord";
import {
  checkRateLimit,
  createMemberUser,
  deleteMemberUser,
  deletePublicChangelogEntry,
  getUserById,
  listAllUsers,
  listAuditLogs,
  ownerUpdateMemberUser,
  resetMemberPassword,
  saveSiteContent,
  toAdminUser,
  toPublicUser,
  unlockPublicChangelogsForSections,
  updateLauncherVerifiedStatus,
  updateMemberRole,
  updateMemberStatus,
  updateServerConnection
} from "../kv";
import {
  applyInstallTerminalMergePatch,
  applyPackItemVisibilityPatchInMemory,
  arePackDisplayGlobalSettingsEqual,
  areSuggestionBoardSettingsEqual,
  batchUpdateVisibilityRules,
  buildAdminInstallTerminalMergeView,
  buildAdminVisibilityView,
  getPackDisplaySettings,
  getSuggestionBoardSettings,
  getVisibilityRules,
  isVisibilitySectionKey,
  sanitizeItemCategories,
  sanitizePackCategories,
  sanitizePinnedNoticeBanner,
  sanitizeSuggestionBoardSettings,
  savePackDisplaySettings,
  saveSuggestionBoardSettings,
  updateVisibilityRule,
  type VisibilityRoleMessagePatch,
  type VisibilityRulePatch
} from "../visibility";
import {
  type AdminRouteContext,
  isOwner,
  json,
  readJsonBody,
  recordAuditAndNotify
} from "../routeContext";

export async function handleAdminSettingsRoutes(adminCtx: AdminRouteContext): Promise<Response | null> {
  const { request, env, ctx, url, path, method, user } = adminCtx;

  // Admin/Owner: immutable Audit Log (read-only paginated, strictly filters ownerOnly entries for non-owners)
  if (path === "/api/admin/audit-logs" && method === "GET") {
    const offset = Number(url.searchParams.get("offset") || "0");
    const limit = Number(url.searchParams.get("limit") || "20");
    const logs = await listAuditLogs(env.PORTAL_KV, offset, limit, { includeOwnerOnly: isOwner(user) });
    return json(logs);
  }

  // Admin/Owner: update server connection info (rate-limited + Audit Log + private admin Discord webhook)
  if (path === "/api/admin/server-info" && (method === "PATCH" || method === "PUT")) {
    const rl = await checkRateLimit(env.PORTAL_KV, `server-info:${user.id}`, 10, 600, 2);
    if (!rl.allowed) {
      return json(
        {
          error: `修改過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many updates, retry in ${rl.retryAfter}s.`
        },
        429
      );
    }

    const body = await readJsonBody<{
      address?: string;
      backupAddress?: string;
      noteZh?: string;
      noteEn?: string;
      helperUrl?: string;
    }>(request);
    if (!body) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }

    const res = await updateServerConnection(env.PORTAL_KV, body, user.displayName);
    if (!res.ok) return json({ error: res.error }, res.status);

    const rec = res.record;
    await recordAuditAndNotify(env, ctx, user, {
      action: "server_connection_update",
      summaryZh: `更新伺服器連線位址：主位址「${rec.address || "(留空)"}」${rec.backupAddress ? `，備用「${rec.backupAddress}」` : ""}${rec.helperUrl ? "（含輔助連結）" : ""}`,
      summaryEn: `Updated server connection: primary "${rec.address || "(empty)"}"${rec.backupAddress ? `, backup "${rec.backupAddress}"` : ""}${rec.helperUrl ? " (with helper URL)" : ""}`,
      details: {
        address: rec.address,
        backupAddress: rec.backupAddress,
        noteZh: rec.noteZh,
        noteEn: rec.noteEn,
        helperUrl: rec.helperUrl
      }
    });

    const response: ServerConnectionResponse = {
      authorized: true,
      hasAddress: Boolean(rec.address),
      address: rec.address,
      backupAddress: rec.backupAddress,
      noteZh: rec.noteZh,
      noteEn: rec.noteEn,
      helperUrl: rec.helperUrl,
      updatedAt: rec.updatedAt,
      updatedBy: rec.updatedBy
    };
    return json({ ok: true, serverInfo: response });
  }

  // Admin/Owner: list users (includes adminNote strictly for staff)
  if (path === "/api/admin/users" && method === "GET") {
    const users = (await listAllUsers(env.PORTAL_KV)).map(toAdminUser);
    const pendingCount = users.filter((u) => u.status === "pending").length;
    return json({ users, pendingCount });
  }

  // Owner-only: directly create a member or admin account
  if (path === "/api/admin/users" && method === "POST") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可直接建立帳號 / Forbidden: only the Owner can create accounts." },
        403
      );
    }
    const body = await readJsonBody<{
      displayName?: string;
      password?: string;
      initialRole?: "pending" | "approved" | "admin";
      mustChangePassword?: boolean;
      avatarColor?: string;
      minecraftId?: string;
      email?: string;
      adminNote?: string;
    }>(request);
    if (!body) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const initialRole =
      body.initialRole === "pending" || body.initialRole === "admin" ? body.initialRole : "approved";
    const status: "pending" | "approved" = initialRole === "pending" ? "pending" : "approved";
    const role: "member" | "admin" = initialRole === "admin" ? "admin" : "member";
    const mustChangePassword = Boolean(body.mustChangePassword);

    const created = await createMemberUser(
      env.PORTAL_KV,
      String(body.displayName || ""),
      String(body.password || ""),
      {
        role,
        status,
        mustChangePassword,
        avatarColor: body.avatarColor,
        minecraftId: body.minecraftId,
        email: body.email,
        adminNote: body.adminNote
      }
    );
    if (!created.ok) {
      return json({ error: created.error }, created.status);
    }
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_create",
      summaryZh: `後台直接建立帳號「${created.user.displayName}」（${role === "admin" ? "管理員" : status === "pending" ? "待審核會員" : "已批核會員"}${mustChangePassword ? " · 首次登入須改密碼" : ""}）`,
      summaryEn: `Directly created account "${created.user.displayName}" (${role}/${status}${mustChangePassword ? ", mustChangePassword" : ""})`,
      details: {
        targetId: created.user.id,
        targetName: created.user.displayName,
        role,
        status,
        mustChangePassword
      }
    });
    const createNotifyTask = notifyAdminUserCreated(env, {
      actorName: user.displayName,
      displayName: created.user.displayName,
      role,
      status,
      mustChangePassword,
      createdAt: created.user.createdAt
    });
    if (ctx) ctx.waitUntil(createNotifyTask);
    else await createNotifyTask;
    return json({ ok: true, user: toAdminUser(created.user) }, 201);
  }

  // Owner-only: directly edit member profile, role, status, avatar, optional fields, or password reset
  const editUserMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (editUserMatch && method === "PATCH") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可編輯會員帳號 / Forbidden: only the Owner can edit accounts." },
        403
      );
    }
    const targetId = decodeURIComponent(editUserMatch[1]);
    const body = await readJsonBody<{
      displayName?: string;
      avatarColor?: string;
      avatarDataUrl?: string | null;
      role?: "member" | "admin";
      status?: "pending" | "approved" | "disabled";
      newPassword?: string;
      mustChangePassword?: boolean;
      minecraftId?: string | null;
      email?: string | null;
      adminNote?: string | null;
    }>(request);
    if (!body) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const res = await ownerUpdateMemberUser(env.PORTAL_KV, targetId, {
      displayName: body.displayName,
      avatarColor: body.avatarColor,
      avatarDataUrl: body.avatarDataUrl,
      role: body.role,
      status: body.status,
      newPassword: body.newPassword,
      mustChangePassword: body.mustChangePassword,
      minecraftId: body.minecraftId,
      email: body.email,
      adminNote: body.adminNote
    });
    if (!res.ok) return json({ error: res.error }, res.status);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_edit",
      summaryZh: `編輯會員「${res.user.displayName}」資料（變更項目：${res.changedFields.join("、") || "無變更"}）`,
      summaryEn: `Edited member "${res.user.displayName}" (fields: ${res.changedFields.join(", ") || "none"})`,
      details: { targetId: res.user.id, targetName: res.user.displayName, changedFields: res.changedFields }
    });
    return json({ ok: true, user: toAdminUser(res.user) });
  }

  // Owner-only: promote / demote member role ("member" <-> "admin")
  const roleMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
  if (roleMatch && method === "POST") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可授權或取消管理員角色 / Forbidden: only the Owner can change member roles." },
        403
      );
    }
    const body = await readJsonBody<{ role?: "member" | "admin" }>(request);
    if (!body || (body.role !== "member" && body.role !== "admin")) {
      return json({ error: "無效角色設定 / Invalid role (must be member or admin)." }, 400);
    }
    const res = await updateMemberRole(env.PORTAL_KV, decodeURIComponent(roleMatch[1]), body.role);
    if (!res.ok) return json({ error: res.error }, res.status);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_role_change",
      summaryZh: `將會員「${res.user.displayName}」角色改為 ${body.role === "admin" ? "管理員" : "一般會員"}`,
      summaryEn: `Changed member "${res.user.displayName}" role to ${body.role}`,
      details: { targetId: res.user.id, targetName: res.user.displayName, role: body.role }
    });
    return json({ ok: true, user: toPublicUser(res.user) });
  }

  // Admin/Owner: approve pending user
  const approveMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/approve$/);
  if (approveMatch && method === "POST") {
    const updated = await updateMemberStatus(env.PORTAL_KV, decodeURIComponent(approveMatch[1]), "approved");
    if (!updated) return json({ error: "找不到該會員 / Member not found." }, 404);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_approve",
      summaryZh: `批核開通會員「${updated.displayName}」`,
      summaryEn: `Approved member "${updated.displayName}"`,
      details: { targetId: updated.id, targetName: updated.displayName }
    });
    return json({ ok: true, user: toPublicUser(updated) });
  }

  // Owner-only: disable / enable user
  const statusMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/status$/);
  if (statusMatch && method === "POST") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可停用或啟用會員帳號 / Forbidden: only the Owner can change account status." },
        403
      );
    }
    const targetId = decodeURIComponent(statusMatch[1]);
    const targetRec = await getUserById(env.PORTAL_KV, targetId);
    if (!targetRec) return json({ error: "找不到該會員 / Member not found." }, 404);
    const body = await readJsonBody<{ status?: "approved" | "disabled" }>(request);
    if (!body || (body.status !== "approved" && body.status !== "disabled")) {
      return json({ error: "無效狀態 / Invalid status." }, 400);
    }
    const updated = await updateMemberStatus(env.PORTAL_KV, targetId, body.status);
    if (!updated) return json({ error: "找不到該會員 / Member not found." }, 404);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_status_change",
      summaryZh: `將會員「${updated.displayName}」狀態改為 ${body.status === "disabled" ? "停用" : "啟用"}`,
      summaryEn: `Set member "${updated.displayName}" status to ${body.status}`,
      details: { targetId: updated.id, targetName: updated.displayName, status: body.status }
    });
    return json({ ok: true, user: toPublicUser(updated) });
  }

  // Owner-only: reset password (with optional mustChangePassword flag)
  const resetMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/reset-password$/);
  if (resetMatch && method === "POST") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可重設會員密碼 / Forbidden: only the Owner can reset passwords." },
        403
      );
    }
    const targetId = decodeURIComponent(resetMatch[1]);
    const targetRec = await getUserById(env.PORTAL_KV, targetId);
    if (!targetRec) return json({ error: "找不到該會員 / Member not found." }, 404);
    const body = await readJsonBody<{ newPassword?: string; mustChangePassword?: boolean }>(request);
    const res = await resetMemberPassword(env.PORTAL_KV, targetId, String(body?.newPassword || ""), {
      ...(body?.mustChangePassword !== undefined ? { mustChangePassword: Boolean(body.mustChangePassword) } : {})
    });
    if (!res.ok) return json({ error: res.error }, res.status);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_reset_password",
      summaryZh: `重設會員「${res.user.displayName}」登入密碼${res.user.mustChangePassword ? "（要求首次登入更改密碼）" : ""}`,
      summaryEn: `Reset password for member "${res.user.displayName}"${res.user.mustChangePassword ? " (mustChangePassword)" : ""}`,
      details: {
        targetId: res.user.id,
        targetName: res.user.displayName,
        mustChangePassword: Boolean(res.user.mustChangePassword)
      }
    });
    return json({ ok: true, user: toPublicUser(res.user) });
  }

  // Owner-only: delete / reject user
  const delMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (delMatch && method === "DELETE") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：只有主管理員 (Owner) 可刪除或拒絕會員帳號 / Forbidden: only the Owner can delete accounts." },
        403
      );
    }
    const targetId = decodeURIComponent(delMatch[1]);
    const targetRec = await getUserById(env.PORTAL_KV, targetId);
    if (!targetRec) return json({ error: "找不到該會員 / Member not found." }, 404);
    const removed = await deleteMemberUser(env.PORTAL_KV, targetId);
    if (!removed) return json({ error: "找不到該會員 / Member not found." }, 404);
    await recordAuditAndNotify(env, ctx, user, {
      action: "member_delete",
      summaryZh: `拒絕／刪除會員帳號「${targetRec.displayName}」`,
      summaryEn: `Rejected / deleted member account "${targetRec.displayName}"`,
      details: { targetId, targetName: targetRec.displayName }
    });
    return json({ ok: true });
  }

  // Admin/Owner: update launcher verified status (`launcher_verified_status` KV map)
  if (path === "/api/admin/launcher-status" && (method === "PUT" || method === "PATCH")) {
    const body = await readJsonBody<{
      statuses?: Record<string, unknown>;
      id?: string;
      status?: unknown;
    }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const patchMap: Record<string, unknown> =
      body.statuses && typeof body.statuses === "object" && !Array.isArray(body.statuses)
        ? body.statuses
        : typeof body.id === "string" && body.id.trim()
          ? { [body.id.trim()]: body.status }
          : {};

    const res = await updateLauncherVerifiedStatus(env.PORTAL_KV, patchMap);
    if (!res.ok) return json({ error: res.error }, res.status);

    if (res.changed.length > 0) {
      const statusZh: Record<LauncherVerifiedStatus, string> = {
        verified: "已實測",
        untested: "待實測",
        issue: "異常待修"
      };
      const statusEn: Record<LauncherVerifiedStatus, string> = {
        verified: "Verified",
        untested: "Untested",
        issue: "Degraded"
      };
      const launcherNameById = new Map(LAUNCHER_GUIDES.map((l) => [l.id, l.name]));
      const zhItems = res.changed.map((c) => `${launcherNameById.get(c.id) || c.id} → ${statusZh[c.status]}`);
      const enItems = res.changed.map((c) => `${launcherNameById.get(c.id) || c.id} → ${statusEn[c.status]}`);
      await recordAuditAndNotify(env, ctx, user, {
        action: "launcher_status_update",
        summaryZh: `更新啟動器實測狀態：${zhItems.join("、")}`,
        summaryEn: `Updated launcher verification status: ${enItems.join(", ")}`,
        details: { changed: res.changed }
      });
    }

    return json({
      ok: true,
      changedCount: res.changed.length,
      launcherVerifiedStatus: res.statusMap
    });
  }

  // Admin/Owner: update site content (Scheme A announcements, reserved map link, FAQ & Server Rules)
  if (path === "/api/admin/site-content" && (method === "PUT" || method === "PATCH")) {
    const body = await readJsonBody<Partial<import("../../shared/types").SiteContentConfig>>(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const saved = await saveSiteContent(env.PORTAL_KV, body);
    const ruleCount = (saved.ruleItems || []).length;
    await recordAuditAndNotify(env, ctx, user, {
      action: "site_content_update",
      summaryZh: `更新網站內容設定（公告 ${saved.announcements.length} 則、FAQ ${saved.faqItems.length} 則、規則 ${ruleCount} 則）`,
      summaryEn: `Updated site content (${saved.announcements.length} notices, ${saved.faqItems.length} FAQs, ${ruleCount} rules)`,
      details: {
        announcementsEnabled: saved.announcementsEnabled,
        announcementCount: saved.announcements.length,
        mapEnabled: saved.mapLink.enabled,
        faqEnabled: saved.faqEnabled,
        faqCount: saved.faqItems.length,
        rulesEnabled: Boolean(saved.rulesEnabled),
        ruleCount
      }
    });
    return json({ ok: true, siteContent: saved });
  }

  // Admin/Owner: AI translate a single site content entry (announcement / faq / rule)
  if (path === "/api/admin/ai/translate-site-content" && method === "POST") {
    const rl = await checkRateLimit(env.PORTAL_KV, `ai-translate:${user.id}`, 30, 600, 0);
    if (!rl.allowed) {
      return json(
        {
          error: `AI 翻譯請求過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many AI translation requests, retry in ${rl.retryAfter}s.`
        },
        429
      );
    }
    const body = await readJsonBody<{
      kind?: string;
      direction?: string;
      text?: string;
      title?: string;
      body?: string;
      tags?: string[];
    }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const kind = body.kind as SiteContentTranslateKind;
    const direction = body.direction as SiteContentTranslateDirection;
    if (kind !== "announcement" && kind !== "faq" && kind !== "rule") {
      return json({ error: "無效的翻譯項目類型 / Invalid translation kind." }, 400);
    }
    if (direction !== "zh_to_en" && direction !== "en_to_zh") {
      return json({ error: "無效的翻譯方向 / Invalid translation direction." }, 400);
    }
    const result = await translateSiteContent(env, {
      kind,
      direction,
      text: body.text,
      title: body.title,
      body: body.body,
      tags: Array.isArray(body.tags) ? body.tags : undefined
    });
    if (!result.ok) {
      return json({ ok: false, error: result.error || "Translation failed" }, 502);
    }
    return json(result);
  }

  // Owner-only: delete a single public changelog entry
  const delChangelogMatch = path.match(/^\/api\/admin\/changelog\/([^/]+)$/);
  if (delChangelogMatch && method === "DELETE") {
    if (!isOwner(user)) {
      return json(
        { error: "權限不足：僅限主管理員 (Owner) 刪除更新紀錄 / Forbidden: only the Owner can delete changelog entries." },
        403
      );
    }
    const entryId = decodeURIComponent(delChangelogMatch[1]).trim();
    const removed = await deletePublicChangelogEntry(env.PORTAL_KV, entryId);
    if (!removed) {
      return json({ error: "找不到指定的更新紀錄 / Changelog entry not found." }, 404);
    }
    await recordAuditAndNotify(env, ctx, user, {
      action: "changelog_delete",
      summaryZh: `刪除更新紀錄「${removed.summaryZh.slice(0, 100)}」`,
      summaryEn: `Deleted changelog entry "${removed.summaryEn.slice(0, 100)}"`,
      details: { entryId: removed.id, createdAt: removed.createdAt }
    });
    return json({ ok: true, deletedId: removed.id });
  }

  // Admin/Owner: Page & Section Visibility Management (strict Owner vs Admin isolation & anti-leakage)
  if (path === "/api/admin/visibility" && method === "GET") {
    const [rules, allUsers] = await Promise.all([
      getVisibilityRules(env.PORTAL_KV),
      listAllUsers(env.PORTAL_KV)
    ]);
    return json({
      sections: buildAdminVisibilityView(rules, user, allUsers),
      isOwner: isOwner(user)
    });
  }

  // Admin/Owner: unified visibility panel bundle save (merges sections + packDisplay + suggestionBoard into ONE audit entry, skips no-op, supports silent: true)
  if (path === "/api/admin/visibility-bundle" && (method === "PUT" || method === "PATCH")) {
    const body = await readJsonBody<{
      silent?: boolean;
      sections?: Array<{ section: VisibilitySectionKey } & VisibilityRulePatch>;
      packDisplay?: {
        settings?: {
          sortMode?: PackSortMode;
          customOrderMods?: string[];
          customOrderRps?: string[];
          mergeAdjacentLocked?: boolean;
          mergedLockedTemplateZh?: string;
          mergedLockedTemplateEn?: string;
          mergeInstallTerminalLocks?: boolean;
          mergedInstallTerminalMessageZh?: string;
          mergedInstallTerminalMessageEn?: string;
          mergeInstallTerminalRoles?: string[];
          mergedInstallTerminalHideMessage?: boolean;
          mergedInstallTerminalShowAuthButtons?: boolean;
          mergedInstallTerminalRoleMessages?: VisibilityRoleMessagePatch | null;
          pinnedNoticeMods?: PinnedNoticeBanner | null;
          pinnedNoticeRps?: PinnedNoticeBanner | null;
          categories?: PackCategory[];
          itemCategories?: Record<string, string>;
        };
        items?: Array<
          { path: string; categoryId?: string | null; highlight?: ItemHighlightBadge | null } & VisibilityRulePatch
        >;
      };
      suggestionBoard?: Partial<SuggestionBoardSettings>;
    }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }

    const silent = Boolean(body.silent);
    const allUsers = await listAllUsers(env.PORTAL_KV);
    let anyOwnerOnly = false;
    let totalChanges = 0;
    const newlyOpened: VisibilitySectionKey[] = [];
    let latestRules = await getVisibilityRules(env.PORTAL_KV);
    let updatedSections: VisibilitySectionKey[] = [];

    // 1. Section visibility rules
    if (Array.isArray(body.sections) && body.sections.length > 0) {
      const secRes = await batchUpdateVisibilityRules(env.PORTAL_KV, body.sections, user, allUsers);
      if (!secRes.ok) return json({ error: secRes.error }, secRes.status);
      latestRules = secRes.rules;
      updatedSections = secRes.changedSections;
      totalChanges += secRes.changedSections.length;
      if (secRes.ownerOnlyAudit) anyOwnerOnly = true;
      newlyOpened.push(...secRes.newlyOpenedSections);
    }

    // 2. Pack display global settings & per-item rules (merged in memory, at most ONE KV PUT)
    let latestPackSettings = await getPackDisplaySettings(env.PORTAL_KV);
    let packSettingsDirty = false;
    let changedItemCount = 0;
    const changedPackItemPaths = new Set<string>();
    if (body.packDisplay && typeof body.packDisplay === "object") {
      if (body.packDisplay.settings && typeof body.packDisplay.settings === "object") {
        const sb = body.packDisplay.settings;
        const cleanPaths = (arr?: string[]) =>
          Array.isArray(arr)
            ? Array.from(
                new Set(
                  arr
                    .map((x) => String(x || "").trim())
                    .filter((x) => x && x.length <= 240 && !x.includes(".."))
                )
              ).slice(0, 500)
            : undefined;
        const nextCategories =
          sb.categories !== undefined
            ? sanitizePackCategories(sb.categories)
            : sanitizePackCategories(latestPackSettings.categories);
        const validCatIds = new Set(nextCategories.map((c) => c.id));
        const rawItemCats = sb.itemCategories !== undefined ? sb.itemCategories : latestPackSettings.itemCategories;
        const nextItemCategories = sanitizeItemCategories(rawItemCats, validCatIds);
        const nextSortMode: PackSortMode =
          sb.sortMode === "name_asc" ||
          sb.sortMode === "custom" ||
          sb.sortMode === "category" ||
          sb.sortMode === "default"
            ? sb.sortMode
            : latestPackSettings.sortMode;
        const candidate = {
          ...latestPackSettings,
          sortMode: nextSortMode,
          customOrderMods: cleanPaths(sb.customOrderMods) ?? latestPackSettings.customOrderMods,
          customOrderRps: cleanPaths(sb.customOrderRps) ?? latestPackSettings.customOrderRps,
          mergeAdjacentLocked:
            sb.mergeAdjacentLocked !== undefined
              ? Boolean(sb.mergeAdjacentLocked)
              : latestPackSettings.mergeAdjacentLocked,
          mergedLockedTemplateZh:
            sb.mergedLockedTemplateZh !== undefined
              ? String(sb.mergedLockedTemplateZh).trim().slice(0, 120) || "{count} 個籌備中項目"
              : latestPackSettings.mergedLockedTemplateZh || "{count} 個籌備中項目",
          mergedLockedTemplateEn:
            sb.mergedLockedTemplateEn !== undefined
              ? String(sb.mergedLockedTemplateEn).trim().slice(0, 120) || "{count} items in preparation"
              : latestPackSettings.mergedLockedTemplateEn || "{count} items in preparation",
          ...applyInstallTerminalMergePatch(latestPackSettings, sb, isOwner(user)),
          pinnedNoticeMods:
            sb.pinnedNoticeMods !== undefined
              ? sb.pinnedNoticeMods === null
                ? undefined
                : sanitizePinnedNoticeBanner(sb.pinnedNoticeMods)
              : latestPackSettings.pinnedNoticeMods,
          pinnedNoticeRps:
            sb.pinnedNoticeRps !== undefined
              ? sb.pinnedNoticeRps === null
                ? undefined
                : sanitizePinnedNoticeBanner(sb.pinnedNoticeRps)
              : latestPackSettings.pinnedNoticeRps,
          categories: nextCategories,
          itemCategories: nextItemCategories
        };
        const prevItemCats = latestPackSettings.itemCategories || {};
        if (!arePackDisplayGlobalSettingsEqual(latestPackSettings, candidate)) {
          const allCatPaths = new Set([...Object.keys(prevItemCats), ...Object.keys(nextItemCategories)]);
          for (const p of allCatPaths) {
            if ((prevItemCats[p] || "") !== (nextItemCategories[p] || "")) {
              changedPackItemPaths.add(p);
            }
          }
          latestPackSettings = candidate;
          packSettingsDirty = true;
          totalChanges += 1;
        }
      }

      const itemPatches = Array.isArray(body.packDisplay.items) ? body.packDisplay.items.slice(0, 200) : [];
      for (const itemPatch of itemPatches) {
        if (!itemPatch || typeof itemPatch.path !== "string" || !itemPatch.path.trim()) continue;
        const res = applyPackItemVisibilityPatchInMemory(
          latestPackSettings,
          itemPatch.path,
          itemPatch,
          user,
          allUsers
        );
        if (!res.ok) return json({ error: res.error }, res.status);
        latestPackSettings = res.settings;
        if (res.changed) {
          packSettingsDirty = true;
          changedItemCount += 1;
          changedPackItemPaths.add(itemPatch.path.trim());
          totalChanges += 1;
          if (res.ownerOnlyAudit) anyOwnerOnly = true;
        }
      }

      if (packSettingsDirty) {
        await savePackDisplaySettings(env.PORTAL_KV, latestPackSettings);
      }
    }

    // 3. Suggestion board settings
    let latestSugSettings = await getSuggestionBoardSettings(env.PORTAL_KV);
    let suggestionBoardChanged = false;
    if (body.suggestionBoard && typeof body.suggestionBoard === "object") {
      const nextSug = sanitizeSuggestionBoardSettings(body.suggestionBoard, latestSugSettings);
      if (!areSuggestionBoardSettingsEqual(latestSugSettings, nextSug)) {
        await saveSuggestionBoardSettings(env.PORTAL_KV, nextSug);
        latestSugSettings = nextSug;
        suggestionBoardChanged = true;
        totalChanges += 1;
      }
    }

    // One-way permanent unlock of hidden changelogs for newly opened sections
    const unlockedChangelogs =
      newlyOpened.length > 0 ? await unlockPublicChangelogsForSections(env.PORTAL_KV, newlyOpened) : 0;

    const effectiveChangedItemCount = Math.max(changedItemCount, changedPackItemPaths.size);
    const changed = totalChanges > 0;
    if (changed) {
      await recordAuditAndNotify(env, ctx, user, {
        action: "visibility_update",
        summaryZh: `合併儲存可見度面板設定（共 ${totalChanges} 項變更）`,
        summaryEn: `Saved visibility panel settings (${totalChanges} change(s))`,
        details: {
          totalChanges,
          changedSections: updatedSections,
          suggestionBoardChanged,
          packChanged: packSettingsDirty,
          changedItemCount: effectiveChangedItemCount,
          unlockedChangelogs
        },
        ownerOnly: anyOwnerOnly,
        silent
      });
    }

    return json({
      ok: true,
      changed,
      skippedAudit: !changed,
      silent,
      totalChanges,
      updatedSections,
      unlockedChangelogs,
      sections: buildAdminVisibilityView(latestRules, user, allUsers),
      suggestionBoard: latestSugSettings,
      packDisplaySettings: {
        sortMode: latestPackSettings.sortMode,
        customOrderMods: latestPackSettings.customOrderMods,
        customOrderRps: latestPackSettings.customOrderRps,
        mergeAdjacentLocked: latestPackSettings.mergeAdjacentLocked,
        mergedLockedTemplateZh: latestPackSettings.mergedLockedTemplateZh,
        mergedLockedTemplateEn: latestPackSettings.mergedLockedTemplateEn,
        ...buildAdminInstallTerminalMergeView(latestPackSettings, isOwner(user)),
        ...(latestPackSettings.pinnedNoticeMods ? { pinnedNoticeMods: latestPackSettings.pinnedNoticeMods } : {}),
        ...(latestPackSettings.pinnedNoticeRps ? { pinnedNoticeRps: latestPackSettings.pinnedNoticeRps } : {}),
        categories: latestPackSettings.categories
      }
    });
  }

  if (path === "/api/admin/visibility/batch" && (method === "PUT" || method === "PATCH")) {
    const body = await readJsonBody<{
      silent?: boolean;
      sections?: Array<{ section: VisibilitySectionKey } & VisibilityRulePatch>;
    }>(request);
    if (!body || !Array.isArray(body.sections)) {
      return json({ error: "請提供要批次儲存的版塊陣列 / Please provide sections array." }, 400);
    }
    const silent = Boolean(body.silent);
    const allUsers = await listAllUsers(env.PORTAL_KV);
    const res = await batchUpdateVisibilityRules(env.PORTAL_KV, body.sections, user, allUsers);
    if (!res.ok) {
      return json({ error: res.error }, res.status);
    }

    const unlockedChangelogs =
      res.newlyOpenedSections.length > 0
        ? await unlockPublicChangelogsForSections(env.PORTAL_KV, res.newlyOpenedSections)
        : 0;

    const changed = res.changedSections.length > 0;
    if (changed) {
      await recordAuditAndNotify(env, ctx, user, {
        action: "visibility_update",
        summaryZh: `批次更新 ${res.changedSections.length} 個頁面可見度設定`,
        summaryEn: `Batch updated ${res.changedSections.length} visibility section(s)`,
        details: {
          count: res.changedSections.length,
          sections: res.changedSections,
          unlockedChangelogs
        },
        ownerOnly: res.ownerOnlyAudit,
        silent
      });
    }

    return json({
      ok: true,
      changed,
      skippedAudit: !changed,
      silent,
      unlockedChangelogs,
      updatedSections: res.updatedSections,
      sections: buildAdminVisibilityView(res.rules, user, allUsers)
    });
  }

  if (path === "/api/admin/suggestion-settings" && method === "GET") {
    const settings = await getSuggestionBoardSettings(env.PORTAL_KV);
    return json({ settings });
  }

  if (path === "/api/admin/suggestion-settings" && (method === "PATCH" || method === "PUT")) {
    const body = await readJsonBody<Partial<SuggestionBoardSettings> & { silent?: boolean }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }
    const silent = Boolean(body.silent);
    const current = await getSuggestionBoardSettings(env.PORTAL_KV);
    const next = sanitizeSuggestionBoardSettings(body, current);
    const changed = !areSuggestionBoardSettingsEqual(current, next);
    if (changed) {
      await saveSuggestionBoardSettings(env.PORTAL_KV, next);
      await recordAuditAndNotify(env, ctx, user, {
        action: "visibility_update",
        summaryZh: `更新建議板設定（允許提交：${next.allowSubmitRoles.join("/") || "僅管理員"}，匿名對象：${next.anonymizeRoles.join("/") || "無"}）`,
        summaryEn: `Updated suggestion board settings (submit: ${next.allowSubmitRoles.join("/") || "staff"}, anonymize: ${next.anonymizeRoles.join("/") || "none"})`,
        details: {
          allowSubmitRoles: next.allowSubmitRoles,
          anonymizeRoles: next.anonymizeRoles,
          blockedShowAuthButtons: next.blockedShowAuthButtons
        },
        ownerOnly: false,
        silent
      });
    }
    return json({ ok: true, changed, skippedAudit: !changed, silent, settings: next });
  }

  const visSectionMatch = path.match(/^\/api\/admin\/visibility\/([^/]+)$/);
  if (visSectionMatch && (method === "PUT" || method === "PATCH")) {
    const rawSection = decodeURIComponent(visSectionMatch[1]).trim();
    if (!isVisibilitySectionKey(rawSection)) {
      return json({ error: "無效的可見度版塊代號 / Invalid visibility section key." }, 400);
    }
    const body = await readJsonBody<VisibilityRulePatch & { silent?: boolean }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }

    const silent = Boolean(body.silent);
    const allUsers = await listAllUsers(env.PORTAL_KV);
    const res = await updateVisibilityRule(env.PORTAL_KV, rawSection, body, user, allUsers);
    if (!res.ok) {
      return json({ error: res.error }, res.status);
    }

    const unlockedChangelogs = res.newlyOpened
      ? await unlockPublicChangelogsForSections(env.PORTAL_KV, [rawSection])
      : 0;

    if (res.changed) {
      // Write audit log (marked ownerOnly if admin-role masking or per-user lists are touched).
      // Discord notification layer (notifyAdminAuditLog) further enforces a generalized summary with zero user/list details.
      await recordAuditAndNotify(env, ctx, user, {
        action: "visibility_update",
        summaryZh: res.ownerOnlyAudit
          ? `更新頁面可見度設定（${rawSection}，含權限細項）`
          : `更新頁面可見度設定（${rawSection}：${res.rule.enabled ? (res.rule.displayMode === "hidden" ? "直接隱藏" : "提示鎖定") : "關閉遮蓋"}）`,
        summaryEn: res.ownerOnlyAudit
          ? `Updated visibility settings (${rawSection}, restricted scope)`
          : `Updated visibility settings (${rawSection}: ${res.rule.enabled ? res.rule.displayMode : "disabled"})`,
        details: {
          section: rawSection,
          enabled: res.rule.enabled,
          displayMode: res.rule.displayMode,
          unlockedChangelogs
        },
        ownerOnly: res.ownerOnlyAudit,
        silent
      });
    }

    return json({
      ok: true,
      changed: res.changed,
      skippedAudit: !res.changed,
      silent,
      unlockedChangelogs,
      sections: buildAdminVisibilityView(res.rules, user, allUsers)
    });
  }

  return null;
}
