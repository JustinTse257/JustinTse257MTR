import { verifyHmacHex } from "../crypto";
import { notifyAdminInstallerError, notifyPublicPackUpdate } from "../discord";
import { appendPublicChangelog, checkRateLimit, consumePendingPublishRecord } from "../kv";
import { type WorkerRouteContext, json, readJsonBody } from "../routeContext";

function sanitizeInstallerText(raw: unknown, maxLen: number): string {
  const s = String(raw ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/@everyone/gi, "@\u200beveryone")
    .replace(/@here/gi, "@\u200bhere")
    .replace(/<@!?\d+>/g, "[user]")
    .replace(/<@&\d+>/g, "[role]")
    .replace(/\/Users\/[^/\s]+/g, "/Users/[user]")
    .replace(/\/home\/[^/\s]+/g, "/home/[user]")
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, "C:\\Users\\[user]")
    .trim();
  return s.slice(0, maxLen);
}

export async function handleInternalRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, ctx, path, method } = routeCtx;

  // 0a. Anonymous Installer Failure Report (strict input sanitization + IP rate limit -> Admin Inbox)
  if (path === "/api/installer-report" && method === "POST") {
    const clientIp = request.headers.get("CF-Connecting-IP") || "local";
    const rl = await checkRateLimit(env.PORTAL_KV, `installer_report:${clientIp}`, 5, 600, 15);
    if (!rl.allowed) {
      return json(
        { error: `回報過於頻繁，請於 ${rl.retryAfter} 秒後再試 / Too many reports, retry in ${rl.retryAfter}s.` },
        429
      );
    }

    const body = await readJsonBody<{
      os?: unknown;
      step?: unknown;
      errorCode?: unknown;
      message?: unknown;
      scriptVersion?: unknown;
      launcher?: unknown;
      logSnippet?: unknown;
    }>(request);
    if (!body || typeof body !== "object") {
      return json({ error: "無效的請求格式 / Invalid JSON body." }, 400);
    }

    const rawOs = sanitizeInstallerText(body.os, 40);
    const step = sanitizeInstallerText(body.step, 80);
    const message = sanitizeInstallerText(body.message, 500);
    if (!rawOs || !step || !message) {
      return json({ error: "缺少必要欄位（os、step、message） / Missing required fields (os, step, message)." }, 400);
    }

    const errorCode = sanitizeInstallerText(body.errorCode, 40) || undefined;
    const scriptVersion = sanitizeInstallerText(body.scriptVersion, 40) || undefined;
    const launcher = sanitizeInstallerText(body.launcher, 60) || undefined;
    const logSnippet = sanitizeInstallerText(body.logSnippet, 600) || undefined;

    const notifyTask = notifyAdminInstallerError(env, {
      os: rawOs,
      step,
      errorCode,
      message,
      scriptVersion,
      launcher,
      logSnippet,
      reportedAt: new Date().toISOString()
    });
    if (ctx) ctx.waitUntil(notifyTask);
    else await notifyTask;

    return json({ ok: true, accepted: true }, 202);
  }

  // 0b. Internal packwiz.yml commit+push callback (HMAC-SHA256 verified -> writes changelog & sends public Discord)
  if (path === "/api/internal/packwiz-callback" && method === "POST") {
    const secret = env.PACKWIZ_CALLBACK_SECRET?.trim();
    if (!secret) {
      return json({ error: "Callback secret not configured." }, 503);
    }

    const sigHeader = request.headers.get("X-Packwiz-Signature") || "";
    const rawBody = await request.text();
    const validSig = await verifyHmacHex(rawBody, sigHeader, secret);
    if (!validSig) {
      return json({ error: "Invalid callback signature." }, 401);
    }

    let parsed: { publishId?: string; commitSha?: string } | null = null;
    try {
      parsed = JSON.parse(rawBody) as { publishId?: string; commitSha?: string };
    } catch {
      parsed = null;
    }
    const publishId = typeof parsed?.publishId === "string" ? parsed.publishId.trim() : "";
    if (!publishId) {
      return json({ error: "Missing publishId." }, 400);
    }

    const pending = await consumePendingPublishRecord(env.PORTAL_KV, publishId);
    if (!pending) {
      return json({ error: "Pending publish record not found or already consumed." }, 404);
    }

    const publicEntry = await appendPublicChangelog(env.PORTAL_KV, pending.operations, {
      hiddenUntilUnlocked: pending.hiddenUntilUnlocked,
      lockedSections: pending.lockedSections,
      publishId: pending.publishId
    });

    let publicNotified = false;
    if (publicEntry && !pending.hiddenUntilUnlocked && !pending.silentPublic && env.PUBLIC_DISCORD_WEBHOOK_URL?.trim()) {
      const publicTask = notifyPublicPackUpdate(env, {
        summaryZh: publicEntry.summaryZh,
        summaryEn: publicEntry.summaryEn,
        changesZh: publicEntry.changesZh,
        changesEn: publicEntry.changesEn
      });
      if (ctx) ctx.waitUntil(publicTask);
      else publicNotified = await publicTask;
    }

    return json({
      ok: true,
      publishId: pending.publishId,
      changelogEntryId: publicEntry?.id || null,
      hiddenUntilUnlocked: pending.hiddenUntilUnlocked,
      silentPublic: pending.silentPublic,
      publicNotified
    });
  }

  return null;
}
