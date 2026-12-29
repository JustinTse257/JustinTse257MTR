import type { SessionPayload } from "./types";

const PBKDF2_ITERATIONS = 100_000;
const SESSION_COOKIE_NAME = "jtmtr_session";
export const SESSION_TTL_SHORT_SECONDS = 60 * 60 * 24; // 24 hours (browser session cookie)
export const SESSION_TTL_REMEMBER_SECONDS = 60 * 60 * 24 * 400; // 400 days (persistent cookie with sliding renewal)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ba = encoder.encode(a);
  const bb = encoder.encode(b);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export function generateRandomHex(byteLength = 32): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function hashPassword(password: string, existingSaltB64?: string, iterations = PBKDF2_ITERATIONS): Promise<{
  hash: string;
  salt: string;
  iterations: number;
}> {
  const saltBytes = existingSaltB64 ? base64UrlToBytes(existingSaltB64) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations
    },
    keyMaterial,
    256
  );
  return {
    hash: bytesToBase64Url(new Uint8Array(derivedBits)),
    salt: bytesToBase64Url(saltBytes),
    iterations
  };
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  storedSalt: string,
  iterations = PBKDF2_ITERATIONS
): Promise<boolean> {
  const computed = await hashPassword(password, storedSalt, iterations);
  return timingSafeEqual(computed.hash, storedHash);
}

async function signHmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function signHmacHex(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return bytesToHex(new Uint8Array(sig));
}

export async function verifyHmacHex(data: string, signatureHeader: string, secret: string): Promise<boolean> {
  const clean = signatureHeader.trim().toLowerCase().replace(/^sha256=/, "");
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;
  const expected = await signHmacHex(data, secret);
  return timingSafeEqual(clean, expected);
}

export async function createSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp" | "rm">,
  secret: string,
  options?: { rememberMe?: boolean }
): Promise<string> {
  const rememberMe = Boolean(options?.rememberMe);
  const ttl = rememberMe ? SESSION_TTL_REMEMBER_SECONDS : SESSION_TTL_SHORT_SECONDS;
  const now = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    ...payload,
    rm: rememberMe,
    iat: now,
    exp: now + ttl
  };
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(full)));
  const sig = await signHmac(body, secret);
  return `${body}.${sig}`;
}

export async function verifySessionToken(token: string, secret: string): Promise<SessionPayload | null> {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;
  const expected = await signHmac(body, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(decoder.decode(base64UrlToBytes(body))) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp < now) return null;
    if (!parsed.sub || !parsed.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function buildSessionSetCookie(
  token: string,
  request: Request,
  options?: { rememberMe?: boolean }
): string {
  const isHttps = new URL(request.url).protocol === "https:";
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/"
  ];
  if (options?.rememberMe) {
    attrs.push(`Max-Age=${SESSION_TTL_REMEMBER_SECONDS}`);
  }
  if (isHttps) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export function buildClearSessionCookie(request: Request): string {
  const isHttps = new URL(request.url).protocol === "https:";
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0"
  ];
  if (isHttps) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export const AVATAR_PALETTE = [
  "#C8102E",
  "#1D4ED8",
  "#059669",
  "#7C3AED",
  "#EA580C",
  "#0891B2",
  "#DB2777",
  "#CA8A04",
  "#65A30D",
  "#475569"
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function getInitials(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return "?";
  const chars = Array.from(trimmed);
  if (chars.length === 1) return chars[0].toUpperCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
  }
  // CJK single character looks cleaner than 2 cramped characters; Latin uses first 2 chars
  if (/[\u4e00-\u9fff\u3040-\u30ff]/.test(chars[0])) {
    return chars[0];
  }
  return (chars[0] + chars[1]).toUpperCase();
}
