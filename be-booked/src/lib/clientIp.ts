import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

/**
 * IP klien. Di belakang proxy (Railway/Vercel) diambil dari X-Real-IP atau
 * entri TERAKHIR X-Forwarded-For (yang ditambahkan proxy, bukan oleh klien).
 */
export function getClientIp(c: Context): string {
  const realIp = c.req.header("x-real-ip");
  if (realIp) return realIp.trim();
  const xff = c.req.header("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}
