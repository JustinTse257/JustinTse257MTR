const RATELIMIT_PREFIX = "ratelimit:";

export const MIN_KV_TTL_SECONDS = 60;

export function clampKvTtl(ttlSeconds: number): number {
  if (!Number.isFinite(ttlSeconds)) return MIN_KV_TTL_SECONDS;
  return Math.max(MIN_KV_TTL_SECONDS, Math.ceil(ttlSeconds));
}

export async function putKvWithTtl(
  kv: KVNamespace,
  key: string,
  value: string,
  ttlSeconds: number
): Promise<void> {
  await kv.put(key, value, { expirationTtl: clampKvTtl(ttlSeconds) });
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
