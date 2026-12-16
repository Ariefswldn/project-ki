import type { MiddlewareHandler } from "hono";
import { audit } from "../lib/audit";
import { verifyRequestToken } from "./md";
import type { Role } from "./types";

// AUTHORIZATION: hanya role tertentu yang boleh lewat. Penolakan dicatat ke audit.
export function requireRole(role: Role): MiddlewareHandler {
  return async (c, next) => {
    let user = c.get("user");
    if (!user) {
      const verified = verifyRequestToken(c);
      if (!verified) {
        return c.json({ message: "Tidak terautentikasi" }, 401);
      }
      user = verified;
      c.set("user", user);
    }
    if (user.role !== role) {
      await audit(c, {
        action: "ACCESS_DENIED",
        status: "DENIED",
        metadata: { required: role, method: c.req.method, path: c.req.path }
      });
      return c.json({ message: `Akses ditolak: khusus ${role}` }, 403);
    }
    await next();
  };
}
