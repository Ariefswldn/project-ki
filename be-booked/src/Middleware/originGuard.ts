import type { MiddlewareHandler } from "hono";
import { isAllowedOrigin } from "../lib/config";

// ACCESS CONTROL (CSRF): cookie memakai SameSite=None, jadi request yang
// mengubah data dari origin asing harus ditolak. Browser selalu mengirim
// header Origin pada request cross-origin non-GET.
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export const originGuard: MiddlewareHandler = async (c, next) => {
  if (SAFE.has(c.req.method)) return next();

  const origin = c.req.header("origin");
  if (origin && !isAllowedOrigin(origin)) {
    return c.json({ message: "Origin tidak diizinkan" }, 403);
  }

  // Body hanya diterima sebagai JSON (mencegah form text/plain lintas situs).
  const len = c.req.header("content-length");
  const hasBody = (len && len !== "0") || c.req.header("transfer-encoding");
  const type = c.req.header("content-type") ?? "";
  if (hasBody && !type.toLowerCase().startsWith("application/json")) {
    return c.json({ message: "Content-Type harus application/json" }, 415);
  }
  await next();
};
