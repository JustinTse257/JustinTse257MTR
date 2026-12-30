import type {
  AdminRequestTarget,
  FeedbackSubType,
  SuggestionStatus,
  SuggestionType
} from "../../shared/types";
import {
  buildWhatsappResolutionText,
  notifyAdminFeedbackOrRequest,
  notifyDiscordSuggestion,
  notifyPublicSuggestionApproved
} from "../discord";
import {
  listSuggestions,
  resolveSuggestionIssue,
  submitSuggestionOrUpvote,
  uploadAssetToRelease
} from "../github";
import {
  buildUserAvatarLookup,
  checkDailySuggestionUploadLimit,
  checkRateLimit,
  commentOnDraftPoll,
  createFeedbackItem,
  deleteFeedbackAttachment,
  feedbackToSuggestionItem,
  getFeedbackAttachmentBinary,
  listFeedbackItems,
  listPublicDraftPolls,
  normalizeDisplayName,
  removeTrashedSuggestion,
  resolveFeedbackItem,
  saveFeedbackAttachment,
  upsertTrashedSuggestion,
  VALID_ADMIN_REQUEST_TARGETS,
  VALID_FEEDBACK_SUBTYPES,
  voteOnDraftPoll
} from "../kv";
import {
  canUserSubmitSuggestion,
  getEffectiveSectionVisibility,
  getSuggestionBoardSettings,
  getVisibilityRules,
  shouldAnonymizeSuggestionForUser
} from "../visibility";
import {
  type AdminRouteContext,
  type WorkerRouteContext,
  extractStreamingUpload,
  isStaff,
  isVerifiedMember,
  json,
  readJsonBody,
  recordAuditAndNotify,
  resolveEffectivePreviewUser,
  resolveSessionUser,
  validateSafeUrl
} from "../routeContext";

export async function handleSuggestionsRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, ctx, url, path, method } = routeCtx;

  // 5. Public Suggestions Board (Visibility + Privacy-redacted + Tab 4 KV Feedback with strict privateToAdmins filtering)
  if (path === "/api/suggestions" && method === "GET") {
    const force = url.searchParams.get("refresh") === "1";
    const [realUser, rules, boardSettings] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getSuggestionBoardSettings(env.PORTAL_KV)
    ]);
    const { effectiveUser: user } = await resolveEffectivePreviewUser(request, env, realUser);
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) {
      return json({ ...vis, items: [] });
    }

    const allowForce = force && isStaff(realUser);
    const anonymize = shouldAnonymizeSuggestionForUser(user, boardSettings);

    const [ghItems, kvFeedback] = await Promise.all([
      listSuggestions(env, allowForce),
      listFeedbackItems(env.PORTAL_KV)
    ]);

    // Strictly filter privateToAdmins items: ONLY staff or the item's submitter can view them
    const visibleFeedback = kvFeedback
      .filter((f) => {
        if (!f.privateToAdmins) return true;
        if (!user) return false;
        if (isStaff(user)) return true;
        return user.id === f.submitterId;
      })
      .map(feedbackToSuggestionItem);

    const combined = [...ghItems.map((i) => ({ ...i, source: "github" as const })), ...visibleFeedback].sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
    );

    if (anonymize) {
      // Privacy redaction per admin-configured anonymizeRoles (supports View As preview)
      const redacted = combined.map((item) => ({
        ...item,
        submitterName: "已驗證會員",
        submitterId: undefined,
        submitterAvatarUrl: undefined,
        submitterAvatarColor: undefined,
        isAnonymous: true,
        upvoters: []
      }));
      return json({ visible: true, items: redacted, settings: boardSettings });
    }

    const avatarLookup = await buildUserAvatarLookup(env.PORTAL_KV);
    const items = combined.map((item) => {
      const profile =
        (item.submitterId ? avatarLookup.byId.get(item.submitterId) : undefined) ||
        avatarLookup.byName.get(normalizeDisplayName(item.submitterName));
      if (!profile) return { ...item, isAnonymous: false };
      return {
        ...item,
        submitterName: profile.displayName || item.submitterName,
        submitterAvatarUrl: profile.avatarDataUrl,
        submitterAvatarColor: profile.avatarColor,
        isAnonymous: false
      };
    });
    return json({ visible: true, items, settings: boardSettings });
  }

  // 5-att-a. Authenticated Member / Admin / Owner: upload Tab 4 feedback attachment directly to KV (WebP <= 5MB; PDF/log/txt/zip/video <= 15MB)
  if (path === "/api/suggestions/attachments" && method === "POST") {
    const [user, rules, boardSettings] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getSuggestionBoardSettings(env.PORTAL_KV)
    ]);
    if (!user) {
      return json({ error: "請先登入會員帳號才能上傳附件 / Please sign in with a member account." }, 401);
    }
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) {
      return json(
        {
          ...vis,
          error: vis.displayMode === "notice" ? vis.messageZh : "Not available"
        },
        403
      );
    }
    if (!canUserSubmitSuggestion(user, boardSettings)) {
      return json(
        { error: `${boardSettings.blockedMessageZh} / ${boardSettings.blockedMessageEn}` },
        403
      );
    }

    let fileName = "";
    let data: ArrayBuffer | null = null;
    const ct = (request.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("multipart/form-data")) {
      const form = await request.formData();
      const fileEntry = form.get("file");
      if (!fileEntry || typeof fileEntry === "string") {
        return json({ error: "請選擇要上傳的附件檔案 / Please select a file to upload." }, 400);
      }
      const file = fileEntry as File;
      fileName = file.name;
      data = await file.arrayBuffer();
    } else {
      const rawHeaderName = request.headers.get("x-upload-filename") || "";
      try {
        fileName = decodeURIComponent(rawHeaderName).trim();
      } catch {
        fileName = rawHeaderName.trim();
      }
      data = await request.arrayBuffer();
    }

    const daily = await checkDailySuggestionUploadLimit(env.PORTAL_KV, `fb_${user.id}`, 10);
    if (!daily.allowed) {
      return json(
        {
          error: `今日附件上傳次數已達上限（每日最多 ${daily.limit} 個） / Daily attachment upload limit reached (${daily.limit}/day).`
        },
        429
      );
    }

    const saved = await saveFeedbackAttachment(env.PORTAL_KV, {
      ownerUserId: user.id,
      fileName,
      data: data || new ArrayBuffer(0)
    });
    if (!saved.ok) {
      return json({ error: saved.error }, saved.status);
    }

    return json(
      {
        ok: true,
        attachment: {
          id: saved.meta.id,
          fileName: saved.meta.fileName,
          contentType: saved.meta.contentType,
          sizeBytes: saved.meta.sizeBytes,
          uploadedAt: saved.meta.uploadedAt
        },
        remainingToday: daily.remaining,
        limitPerDay: daily.limit
      },
      201
    );
  }

  // 5-att-b. Download Tab 4 KV attachment with strict privateToAdmins isolation & sandboxed CSP
  const fbAttMatch = path.match(/^\/api\/suggestions\/attachments\/([^/]+)$/);
  if (fbAttMatch && method === "GET") {
    const attId = decodeURIComponent(fbAttMatch[1]).trim();
    const [realUser, rules, found] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getFeedbackAttachmentBinary(env.PORTAL_KV, attId)
    ]);
    if (!found) {
      return json({ error: "找不到該附件 / Attachment not found." }, 404);
    }

    if (found.meta.privateToAdmins) {
      const canAccessPrivate = Boolean(realUser && (isStaff(realUser) || realUser.id === found.meta.ownerUserId));
      if (!canAccessPrivate) {
        // Stealth 404 to prevent leaking existence of private admin attachments
        return json({ error: "找不到該附件 / Attachment not found." }, 404);
      }
    } else {
      const { effectiveUser } = await resolveEffectivePreviewUser(request, env, realUser);
      const vis = getEffectiveSectionVisibility(rules, "suggestions", effectiveUser);
      if (!vis.visible) {
        return json({ error: "找不到該附件 / Attachment not found." }, 404);
      }
    }

    const safeDispName = found.meta.fileName.replace(/["\\\r\n]/g, "_");
    return new Response(found.data, {
      status: 200,
      headers: {
        "Content-Type": found.meta.contentType,
        "Content-Length": String(found.data.byteLength),
        "Content-Disposition": `attachment; filename="${safeDispName}"`,
        "Cache-Control": found.meta.privateToAdmins ? "private, no-store" : "public, max-age=300",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Content-Security-Policy": "sandbox; frame-ancestors 'none'"
      }
    });
  }

  // 5-att-c. Delete an unbound Tab 4 KV attachment before form submission (owner or staff)
  if (fbAttMatch && method === "DELETE") {
    const user = await resolveSessionUser(request, env);
    if (!user) {
      return json({ error: "請先登入 / Please sign in." }, 401);
    }
    const attId = decodeURIComponent(fbAttMatch[1]).trim();
    const delRes = await deleteFeedbackAttachment(env.PORTAL_KV, attId, {
      id: user.id,
      isStaff: isStaff(user)
    });
    if (!delRes.ok) {
      return json({ error: delRes.error }, delRes.status);
    }
    return json({ ok: true, deletedId: delRes.id });
  }

  // 5a. Authenticated Member / Admin / Owner: streaming suggestion attachment upload (95 MB cap, 5/day KV limit)
  if (path === "/api/suggestions/upload" && method === "POST") {
    const [user, rules, boardSettings] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getSuggestionBoardSettings(env.PORTAL_KV)
    ]);
    if (!user) {
      return json({ error: "請先登入會員帳號才能上傳檔案 / Please sign in with a member account." }, 401);
    }
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) {
      return json(
        {
          ...vis,
          error: vis.displayMode === "notice" ? vis.messageZh : "Not available"
        },
        403
      );
    }
    if (!canUserSubmitSuggestion(user, boardSettings)) {
      return json(
        { error: `${boardSettings.blockedMessageZh} / ${boardSettings.blockedMessageEn}` },
        403
      );
    }

    const kindHeader = (request.headers.get("x-upload-kind") || "").toLowerCase();
    const allowedExts: Array<".zip" | ".jar"> =
      kindHeader === "mod" ? [".jar"] : kindHeader === "resourcepack" ? [".zip"] : [".jar", ".zip"];
    const extracted = await extractStreamingUpload(request, allowedExts);
    if (!extracted.ok) {
      return json({ error: extracted.error }, extracted.status);
    }

    const daily = await checkDailySuggestionUploadLimit(env.PORTAL_KV, user.id, 5);
    if (!daily.allowed) {
      return json(
        {
          error: `今日檔案上傳次數已達上限（每會員每日最多 ${daily.limit} 次），請明天再試或改貼雲端分享連結 / Daily upload limit reached (${daily.limit}/day).`
        },
        429
      );
    }

    const uploaded = await uploadAssetToRelease(env, {
      fileName: extracted.fileName,
      body: extracted.body,
      contentLength: extracted.contentLength,
      releaseTag: "suggestion-uploads",
      uniquePrefix: `sug-${Date.now()}-`
    });

    return json(
      {
        ok: true,
        ...uploaded,
        remainingToday: daily.remaining,
        limitPerDay: daily.limit
      },
      201
    );
  }

  if (path === "/api/suggestions" && method === "POST") {
    const [user, rules, boardSettings] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV),
      getSuggestionBoardSettings(env.PORTAL_KV)
    ]);
    if (!user) {
      return json({ error: "請先登入會員帳號 / Please sign in with a member account." }, 401);
    }
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) {
      return json(
        {
          ...vis,
          error: vis.displayMode === "notice" ? vis.messageZh : "Not available"
        },
        403
      );
    }
    if (!canUserSubmitSuggestion(user, boardSettings)) {
      return json(
        { error: `${boardSettings.blockedMessageZh} / ${boardSettings.blockedMessageEn}` },
        403
      );
    }

    const rl = await checkRateLimit(env.PORTAL_KV, `suggest:${user.id}`, 5, 600, 15);
    if (!rl.allowed) {
      return json(
        { error: `提交過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Rate limited, please wait ${rl.retryAfter}s.` },
        429
      );
    }

    const body = await readJsonBody<{
      type?: SuggestionType;
      subType?: FeedbackSubType;
      adminTarget?: AdminRequestTarget;
      privateToAdmins?: boolean;
      attachmentIds?: string[];
      targetName?: string;
      targetUrl?: string;
      modFile?: string;
      currentVersion?: string;
      suggestedSide?: "both" | "client" | "server" | "unknown";
      suggestedOptional?: boolean;
      suggestedRpMode?: "admin" | "auto" | "optional";
      notes?: string;
      attachmentAssetId?: number;
      attachmentAssetName?: string;
      attachmentReleaseTag?: string;
    }>(request);

    if (!body) return json({ error: "無效的請求格式 / Invalid JSON." }, 400);
    const type = body.type;
    if (type !== "mod" && type !== "resourcepack" && type !== "mod-update" && type !== "feedback") {
      return json({ error: "無效的請求類型 / Invalid suggestion type." }, 400);
    }

    const targetName = String(body.targetName || "").trim();
    if (!targetName || targetName.length > 140) {
      return json({ error: "請填寫目標名稱（最多 140 字元） / Target name is required." }, 400);
    }
    const targetUrl = body.targetUrl ? String(body.targetUrl).trim() : undefined;
    if (targetUrl && !validateSafeUrl(targetUrl)) {
      return json({ error: "請輸入有效的 http(s) 連結 / Please enter a valid http(s) URL." }, 400);
    }
    const notes = body.notes ? String(body.notes).trim().slice(0, 1000) : undefined;

    // Tab 4: Feedback / Bug Report / Admin Application (stored exclusively in PORTAL_KV, never GitHub Issues)
    if (type === "feedback") {
      const subType = body.subType;
      if (!subType || !VALID_FEEDBACK_SUBTYPES.has(subType)) {
        return json({ error: "請選擇有效的回報子類型 / Please choose a valid feedback sub-type." }, 400);
      }
      let adminTarget: AdminRequestTarget | undefined;
      if (subType === "admin_request") {
        const candidateTarget = body.adminTarget ?? "both";
        if (!VALID_ADMIN_REQUEST_TARGETS.has(candidateTarget)) {
          return json({ error: "請選擇有效的申請對象（伺服器 OP / 網站管理員 / 兩者） / Invalid admin target." }, 400);
        }
        adminTarget = candidateTarget;
      }
      // Admin applications default to privateToAdmins = true when omitted
      const privateToAdmins =
        body.privateToAdmins !== undefined ? Boolean(body.privateToAdmins) : subType === "admin_request";

      const created = await createFeedbackItem(env.PORTAL_KV, {
        subType,
        adminTarget,
        privateToAdmins,
        submitterId: user.id,
        submitterName: user.displayName,
        targetName,
        targetUrl,
        notes,
        attachmentIds: Array.isArray(body.attachmentIds) ? body.attachmentIds : []
      });
      if (!created.ok) {
        return json({ error: created.error }, created.status);
      }

      const notifyTask = notifyAdminFeedbackOrRequest(env, {
        id: created.item.id,
        subType: created.item.subType,
        adminTarget: created.item.adminTarget,
        privateToAdmins: created.item.privateToAdmins,
        submitterName: created.item.submitterName,
        targetName: created.item.targetName,
        targetUrl: created.item.targetUrl,
        notes: created.item.notes,
        attachmentCount: created.item.attachments.length,
        createdAt: created.item.createdAt
      });
      if (ctx) ctx.waitUntil(notifyTask);
      else await notifyTask;

      return json(
        {
          ok: true,
          id: created.item.id,
          item: feedbackToSuggestionItem(created.item),
          deduplicated: false
        },
        201
      );
    }

    const modFile = body.modFile ? String(body.modFile).trim() : undefined;
    const currentVersion = body.currentVersion ? String(body.currentVersion).trim() : undefined;
    const suggestedSide =
      body.suggestedSide === "both" ||
      body.suggestedSide === "client" ||
      body.suggestedSide === "server" ||
      body.suggestedSide === "unknown"
        ? body.suggestedSide
        : undefined;
    const suggestedOptional =
      suggestedSide === "client" || suggestedSide === "both" ? Boolean(body.suggestedOptional) : undefined;
    const suggestedRpMode =
      body.suggestedRpMode === "admin" || body.suggestedRpMode === "auto" || body.suggestedRpMode === "optional"
        ? body.suggestedRpMode
        : undefined;
    const attachmentAssetId =
      typeof body.attachmentAssetId === "number" && Number.isInteger(body.attachmentAssetId) && body.attachmentAssetId > 0
        ? body.attachmentAssetId
        : undefined;
    const attachmentAssetName =
      typeof body.attachmentAssetName === "string" && body.attachmentAssetName.trim()
        ? body.attachmentAssetName.trim().slice(0, 220)
        : undefined;
    const attachmentReleaseTag =
      typeof body.attachmentReleaseTag === "string" && body.attachmentReleaseTag.trim()
        ? body.attachmentReleaseTag.trim().slice(0, 64)
        : undefined;

    // Always use server-side authenticated displayName & id (never trust client-supplied identity)
    const result = await submitSuggestionOrUpvote(env, {
      type,
      submitterId: user.id,
      submitterName: user.displayName,
      targetName,
      targetUrl,
      modFile,
      currentVersion,
      suggestedSide,
      suggestedOptional,
      suggestedRpMode,
      notes,
      attachmentAssetId,
      attachmentAssetName,
      attachmentReleaseTag
    });

    if (!result.ok) {
      return json({ error: result.error, issueNumber: result.issueNumber }, result.status);
    }

    const notifyTask = notifyDiscordSuggestion(env, {
      type,
      submitterName: user.displayName,
      targetName,
      targetUrl,
      notes,
      issueNumber: result.issueNumber,
      issueUrl: result.issueUrl,
      deduplicated: result.deduplicated
    });
    if (ctx) ctx.waitUntil(notifyTask);
    else await notifyTask;

    return json(result, result.deduplicated ? 200 : 201);
  }

  // 5a. Public Draft Feedback Polls (never written to GitHub/Packwiz, respects expiry & suggestions visibility)
  if (path === "/api/draft-polls" && method === "GET") {
    const [realUser, rules] = await Promise.all([
      resolveSessionUser(request, env),
      getVisibilityRules(env.PORTAL_KV)
    ]);
    const { effectiveUser: user } = await resolveEffectivePreviewUser(request, env, realUser);
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) {
      return json({ ...vis, polls: [] });
    }
    const polls = await listPublicDraftPolls(env.PORTAL_KV, user?.id || null);
    return json({ visible: true, polls });
  }

  const pollVoteMatch = path.match(/^\/api\/draft-polls\/([^/]+)\/vote$/);
  if (pollVoteMatch && method === "POST") {
    const user = await resolveSessionUser(request, env);
    if (!user) return json({ error: "請先登入會員帳號 / Sign in required." }, 401);
    if (!isVerifiedMember(user)) {
      return json({ error: "須為已批核會員方可投票 / Approved members only." }, 403);
    }
    const rules = await getVisibilityRules(env.PORTAL_KV);
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) return json({ error: "建議板目前暫停開放 / Suggestions board is masked." }, 403);

    const body = await readJsonBody<{ vote?: string }>(request);
    const vote = body?.vote === "up" || body?.vote === "down" || body?.vote === "clear" ? body.vote : null;
    if (!vote) return json({ error: "無效的投票選項 / Invalid vote." }, 400);

    const draftId = decodeURIComponent(pollVoteMatch[1]).trim();
    const res = await voteOnDraftPoll(env.PORTAL_KV, draftId, user.id, vote);
    if (!res.ok) return json({ error: res.error }, res.status);
    return json({ ok: true, poll: res.poll });
  }

  const pollCommentMatch = path.match(/^\/api\/draft-polls\/([^/]+)\/comment$/);
  if (pollCommentMatch && method === "POST") {
    const user = await resolveSessionUser(request, env);
    if (!user) return json({ error: "請先登入會員帳號 / Sign in required." }, 401);
    if (!isVerifiedMember(user)) {
      return json({ error: "須為已批核會員方可留言 / Approved members only." }, 403);
    }
    const rules = await getVisibilityRules(env.PORTAL_KV);
    const vis = getEffectiveSectionVisibility(rules, "suggestions", user);
    if (!vis.visible) return json({ error: "建議板目前暫停開放 / Suggestions board is masked." }, 403);

    const body = await readJsonBody<{ text?: string }>(request);
    const text = String(body?.text || "");
    const draftId = decodeURIComponent(pollCommentMatch[1]).trim();
    const res = await commentOnDraftPoll(env.PORTAL_KV, draftId, user, text);
    if (!res.ok) return json({ error: res.error }, res.status);
    return json({ ok: true, poll: res.poll }, 201);
  }

  return null;
}

export async function handleAdminSuggestionRoutes(adminCtx: AdminRouteContext): Promise<Response | null> {
  const { request, env, ctx, path, method, user } = adminCtx;

  // Admin/Owner: resolve player suggestion (GitHub Issue number OR Tab 4 KV feedback ID `fb_*`)
  const resolveMatch = path.match(/^\/api\/admin\/suggestions\/([^/]+)\/resolve$/);
  if (resolveMatch && method === "POST") {
    const rawTargetId = decodeURIComponent(resolveMatch[1]).trim();
    const body = await readJsonBody<{
      decision?: Exclude<SuggestionStatus, "pending">;
      reason?: string;
    }>(request);
    const decision = body?.decision;
    if (decision !== "approved" && decision !== "updated" && decision !== "declined") {
      return json({ error: "無效的審批決定 / Invalid decision." }, 400);
    }
    const reason = body?.reason ? String(body.reason).trim().slice(0, 500) : "";
    if (decision === "declined" && !reason) {
      return json({ error: "拒絕建議時請填寫原因 / Please provide a decline reason." }, 400);
    }

    // Tab 4 KV feedback item resolution
    if (rawTargetId.startsWith("fb_")) {
      const resolvedFb = await resolveFeedbackItem(env.PORTAL_KV, rawTargetId, decision, reason);
      if (!resolvedFb) {
        return json({ error: "找不到該回報項目 / Feedback item not found." }, 404);
      }
      const resolvedItem = feedbackToSuggestionItem(resolvedFb);
      await recordAuditAndNotify(env, ctx, user, {
        action: `suggestion_${decision}`,
        summaryZh: `將回報「${resolvedFb.targetName}」標記為 ${decision === "approved" ? "已通過" : decision === "updated" ? "已處理" : "未通過"}${reason ? `（${reason}）` : ""}`,
        summaryEn: `Resolved feedback "${resolvedFb.targetName}" as ${decision}${reason ? ` (${reason})` : ""}`,
        details: {
          feedbackId: resolvedFb.id,
          subType: resolvedFb.subType,
          privateToAdmins: resolvedFb.privateToAdmins,
          decision,
          reason
        }
      });

      // Private items MUST NEVER trigger public Discord announcements
      if (
        !resolvedFb.privateToAdmins &&
        (decision === "approved" || decision === "updated") &&
        env.PUBLIC_DISCORD_WEBHOOK_URL?.trim()
      ) {
        const visRules = await getVisibilityRules(env.PORTAL_KV);
        const sugRule = visRules.suggestions;
        const isSuggestionsHidden = Boolean(sugRule?.enabled && sugRule.displayMode === "hidden");
        if (!isSuggestionsHidden) {
          const publicSugTask = notifyPublicSuggestionApproved(env, {
            issueNumber: 0,
            targetName: resolvedFb.targetName,
            decision
          });
          if (ctx) ctx.waitUntil(publicSugTask);
          else await publicSugTask;
        }
      }

      const whatsappMessage = buildWhatsappResolutionText({
        issueNumber: 0,
        targetName: resolvedFb.targetName,
        submitterName: resolvedFb.submitterName,
        decision,
        reason
      });
      return json({
        ok: true,
        item: resolvedItem,
        whatsappMessage,
        trashed: false
      });
    }

    if (!/^\d+$/.test(rawTargetId)) {
      return json({ error: "無效的建議編號 / Invalid suggestion ID." }, 400);
    }
    const issueNumber = Number(rawTargetId);
    const resolved = await resolveSuggestionIssue(env, {
      issueNumber,
      decision,
      reason,
      adminName: user.displayName
    });

    let trashedRecord: import("../../shared/types").TrashedSuggestionRecord | undefined;
    if (decision === "declined") {
      // 7-day soft-delete: move to trash bin without deleting any GitHub Release asset yet
      trashedRecord = await upsertTrashedSuggestion(env.PORTAL_KV, {
        issueNumber: resolved.issueNumber,
        issueUrl: resolved.issueUrl,
        type: resolved.type,
        targetName: resolved.targetName,
        targetUrl: resolved.targetUrl,
        submitterName: resolved.submitterName,
        attachmentAssetId: resolved.attachmentAssetId,
        attachmentAssetName: resolved.attachmentAssetName,
        attachmentReleaseTag: resolved.attachmentReleaseTag,
        declineReason: reason || resolved.declineReason,
        trashedBy: user.displayName
      });
    } else {
      await removeTrashedSuggestion(env.PORTAL_KV, issueNumber);
    }

    await recordAuditAndNotify(env, ctx, user, {
      action: `suggestion_${decision}`,
      summaryZh: `將建議 #${issueNumber}「${resolved.targetName}」標記為 ${decision === "approved" ? "已通過" : decision === "updated" ? "已更新" : "未通過（移入 7 日回收桶）"}${reason ? `（${reason}）` : ""}`,
      summaryEn: `Resolved suggestion #${issueNumber} "${resolved.targetName}" as ${decision}${decision === "declined" ? " (moved to 7-day trash)" : ""}${reason ? ` (${reason})` : ""}`,
      details: {
        issueNumber,
        targetName: resolved.targetName,
        decision,
        reason,
        trashed: decision === "declined",
        attachmentAssetId: resolved.attachmentAssetId
      }
    });

    // Public player-facing Discord notification only when approved/updated and suggestions board is not hidden
    if ((decision === "approved" || decision === "updated") && env.PUBLIC_DISCORD_WEBHOOK_URL?.trim()) {
      const visRules = await getVisibilityRules(env.PORTAL_KV);
      const sugRule = visRules.suggestions;
      const isSuggestionsHidden = Boolean(sugRule?.enabled && sugRule.displayMode === "hidden");
      if (!isSuggestionsHidden) {
        const publicSugTask = notifyPublicSuggestionApproved(env, {
          issueNumber: resolved.issueNumber,
          targetName: resolved.targetName,
          decision
        });
        if (ctx) ctx.waitUntil(publicSugTask);
        else await publicSugTask;
      }
    }

    const whatsappMessage = buildWhatsappResolutionText({
      issueNumber: resolved.issueNumber,
      targetName: resolved.targetName,
      submitterName: resolved.submitterName,
      decision,
      reason
    });

    return json({
      ok: true,
      item: resolved,
      whatsappMessage,
      trashed: decision === "declined",
      trashedRecord
    });
  }

  return null;
}
