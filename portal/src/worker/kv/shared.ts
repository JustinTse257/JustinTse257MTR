const RATELIMIT_PREFIX = "ratelimit:";

export const MIN_KV_TTL_SECONDS = 60;

export function clampKvTtl(ttlSeconds: number): number {
  if (!Number.isFinite(ttlSeconds)) return MIN_KV_TTL_SECONDS;
  return Math.max(MIN_KV_TTL_SECONDS, Math.ceil(ttlSeconds));
}

export class KvRateLimitError extends Error {
  readonly status = 429;
  readonly key: string;

  constructor(key: string, cause?: unknown) {
    super(
      "儲存寫入頻率暫時受限（每秒單鍵上限），請稍候 1–2 秒後重試 / Storage write rate limit reached temporarily. Please wait 1–2 seconds and try again."
    );
    this.name = "KvRateLimitError";
    this.key = key;
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

export function isKvRateLimitError(err: unknown): boolean {
  if (err instanceof KvRateLimitError) return true;
  if (!err || typeof err !== "object") return false;
  const rec = err as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (rec.status === 429 || rec.statusCode === 429) return true;
  const msg = typeof rec.message === "string" ? rec.message : String(err);
  return /\b429\b/i.test(msg) || /too many requests/i.test(msg);
}

const DEFAULT_KV_PUT_MAX_RETRIES = 2;
const DEFAULT_KV_PUT_BASE_DELAY_MS = 1100;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function kvPutWithRetry(
  kv: KVNamespace,
  key: string,
  value: string | ArrayBuffer | ArrayBufferView | ReadableStream,
  options?: KVNamespacePutOptions,
  retryConfig?: { maxRetries?: number; baseDelayMs?: number }
): Promise<void> {
  const maxRetries = Math.max(0, Math.floor(retryConfig?.maxRetries ?? DEFAULT_KV_PUT_MAX_RETRIES));
  const baseDelayMs = Math.max(0, Math.floor(retryConfig?.baseDelayMs ?? DEFAULT_KV_PUT_BASE_DELAY_MS));

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      if (options !== undefined) {
        await kv.put(key, value as string, options);
      } else {
        await kv.put(key, value as string);
      }
      return;
    } catch (err) {
      if (!isKvRateLimitError(err)) {
        throw err;
      }
      lastErr = err;
      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        if (delay > 0) {
          await sleepMs(delay);
        }
      }
    }
  }
  throw new KvRateLimitError(key, lastErr);
}

export async function putKvWithTtl(
  kv: KVNamespace,
  key: string,
  value: string,
  ttlSeconds: number
): Promise<void> {
  await kvPutWithRetry(kv, key, value, { expirationTtl: clampKvTtl(ttlSeconds) });
}

export async function checkRateLimit(
  kv: KVNamespace,
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
  minIntervalSeconds = 0
): Promise<{ allowed: true } | { allowed: false; retryAfter: number }> {
  const key = `${RATELIMIT_PREFIX}${bucket}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const raw = await kv.get(key);
  let timestamps: number[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter((t): t is number => typeof t === "number" && nowSec - t < windowSeconds);
      }
    } catch {
      timestamps = [];
    }
  }

  if (minIntervalSeconds > 0 && timestamps.length > 0) {
    const last = timestamps[timestamps.length - 1];
    if (nowSec - last < minIntervalSeconds) {
      return { allowed: false, retryAfter: minIntervalSeconds - (nowSec - last) };
    }
  }

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    return { allowed: false, retryAfter: Math.max(1, windowSeconds - (nowSec - oldest)) };
  }

  timestamps.push(nowSec);
  await putKvWithTtl(kv, key, JSON.stringify(timestamps), windowSeconds);
  return { allowed: true };
}
