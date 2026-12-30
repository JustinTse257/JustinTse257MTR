import type { Env } from "./types";

const ALLOWED_RAW_ROOT_FILES = new Set([
  "pack.toml",
  "index.toml",
  "unsup.ini",
  "install-mac.sh",
  "install-win.ps1",
  "install-linux.sh",
  "manager-version.txt"
]);

const ALLOWED_RAW_DIR_PREFIXES = ["mods/", "config/", "resourcepacks/"];

export const ALLOWED_RELEASE_REDIRECT_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
  "codeload.github.com"
]);

const MAX_REDIRECT_HOPS = 3;

function buildMirrorSecurityHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers(extra);
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return headers;
}

function mirrorError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: buildMirrorSecurityHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    })
  });
}

/**
 * Validates and normalizes a `/mirror/raw/*` relative path against the strict allowlist.
 * Strictly blocks traversal (`..`), backslashes, dotfiles, `portal/**`, `.github/**`, `.agents/**`, etc.
 */
export function validateMirrorRawPath(rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  const cleaned = decoded.replace(/^\/+/, "");
  if (!cleaned || cleaned.length > 512) return null;
  if (cleaned.includes("\\") || cleaned.includes("\0") || /[\r\n\t]/.test(cleaned)) return null;

  const segments = cleaned.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.startsWith(".")) {
      return null;
    }
  }

  const normalized = segments.join("/");
  if (ALLOWED_RAW_ROOT_FILES.has(normalized)) {
    return normalized;
  }
  if (ALLOWED_RAW_DIR_PREFIXES.some((prefix) => normalized.startsWith(prefix) && normalized.length > prefix.length)) {
    return normalized;
  }
  return null;
}

function isValidReleaseSegment(raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const trimmed = decoded.trim();
  if (!trimmed || trimmed.length > 220) return null;
  if (trimmed === "." || trimmed === ".." || trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("..") || /[\r\n\t\0]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function isAllowedRedirectTarget(locationHeader: string, baseUrl: string): URL | null {
  try {
    const resolved = new URL(locationHeader, baseUrl);
    if (resolved.protocol !== "https:") return null;
    const host = resolved.hostname.toLowerCase();
    if (!ALLOWED_RELEASE_REDIRECT_HOSTS.has(host)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function buildProxiedResponse(upstream: Response, cacheControl: string, fallbackContentType?: string): Response {
  const headers = buildMirrorSecurityHeaders({
    "Cache-Control": cacheControl
  });
  const ct = upstream.headers.get("Content-Type") || fallbackContentType;
  if (ct) headers.set("Content-Type", ct);
  const cl = upstream.headers.get("Content-Length");
  if (cl) headers.set("Content-Length", cl);
  const etag = upstream.headers.get("ETag");
  if (etag) headers.set("ETag", etag);
  const disp = upstream.headers.get("Content-Disposition");
  if (disp) headers.set("Content-Disposition", disp);

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers
  });
}

export async function handleMirrorRequest(request: Request, env: Env): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return mirrorError("Method not allowed", 405);
  }

  const url = new URL(request.url);
  const pathname = url.pathname;
  const owner = encodeURIComponent(env.GITHUB_OWNER || "JustinTse257");
  const repo = encodeURIComponent(env.GITHUB_REPO || "JustinTse257MTR");
  const branch = encodeURIComponent(env.GITHUB_BRANCH || "main");

  // 1. /mirror/raw/<path>
  if (pathname.startsWith("/mirror/raw/")) {
    const rawRel = pathname.slice("/mirror/raw/".length);
    const safePath = validateMirrorRawPath(rawRel);
    if (!safePath) {
      return mirrorError("Path not allowed on mirror", 403);
    }

    const encodedPath = safePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    const upstreamUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${encodedPath}`;

    try {
      const upstream = await fetch(upstreamUrl, {
        method,
        redirect: "manual",
        headers: {
          "User-Agent": "JustinTse257MTR-Mirror/1.8"
        }
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        return mirrorError("Unexpected upstream redirect", 502);
      }
      const cacheControl = safePath.endsWith(".toml") || safePath.endsWith(".sh") || safePath.endsWith(".ps1") || safePath === "manager-version.txt"
        ? "public, max-age=60"
        : "public, max-age=300";
      return buildProxiedResponse(upstream, cacheControl, "application/octet-stream");
    } catch {
      return mirrorError("Upstream mirror fetch failed", 502);
    }
  }

  // 2. /mirror/release/<tag>/<asset>
  if (pathname.startsWith("/mirror/release/")) {
    const rest = pathname.slice("/mirror/release/".length);
    const parts = rest.split("/").filter((p) => p.length > 0);
    if (parts.length !== 2) {
      return mirrorError("Invalid release mirror path", 400);
    }
    const tag = isValidReleaseSegment(parts[0]);
    const asset = isValidReleaseSegment(parts[1]);
    if (!tag || !asset) {
      return mirrorError("Invalid release tag or asset name", 400);
    }

    let currentUrl = `https://github.com/${owner}/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(asset)}`;

    try {
      for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
        const upstream = await fetch(currentUrl, {
          method,
          redirect: "manual",
          headers: {
            "User-Agent": "JustinTse257MTR-Mirror/1.8"
          }
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          const location = upstream.headers.get("Location");
          if (!location) {
            return mirrorError("Upstream redirect missing location", 502);
          }
          const verified = isAllowedRedirectTarget(location, currentUrl);
          if (!verified) {
            return mirrorError("Blocked disallowed redirect host", 502);
          }
          currentUrl = verified.toString();
          continue;
        }

        return buildProxiedResponse(upstream, "public, max-age=600", "application/octet-stream");
      }
      return mirrorError("Too many upstream redirects", 502);
    } catch {
      return mirrorError("Upstream release mirror fetch failed", 502);
    }
  }

  return mirrorError("Mirror route not found", 404);
}
