import type { MiddlewareHandler } from "hono";
import { getClientIp } from "./clientIp";

// Rate limiter in-memory (fixed window). Cukup untuk satu instance;
// untuk banyak instance gunakan store bersama (mis. Redis).
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();

export function hit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  return {
    allowed: b.count <= limit,
    retryAfterSec: Math.ceil((b.resetAt - now) / 1000)
  };
}

export function resetKey(key: string) {
  buckets.delete(key);
}

export function rateLimit(opts: {
  name: string;
  limit: number;
  windowMs: number;
}): MiddlewareHandler {
  return async (c, next) => {
    const r = hit(`${opts.name}:${getClientIp(c)}`, opts.limit, opts.windowMs);
    if (!r.allowed) {
      c.header("Retry-After", String(r.retryAfterSec));
      return c.json(
        { message: "Terlalu banyak permintaan, coba lagi nanti" },
        429
      );
    }
    await next();
  };
}

/** Cek apakah key sudah melewati batas, tanpa menambah hitungan. */
export function peek(key: string, limit: number) {
  const b = buckets.get(key);
  const now = Date.now();
  if (!b || b.resetAt <= now) return { blocked: false, retryAfterSec: 0 };
  return {
    blocked: b.count >= limit,
    retryAfterSec: Math.ceil((b.resetAt - now) / 1000)
  };
}
