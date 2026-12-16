import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import jwt from "jsonwebtoken";
import { AUTH_COOKIE, getJwtSecret, JWT_ISSUER } from "../lib/config";
import type { UserPayload } from "./types";

/** Memverifikasi token dari cookie; mengembalikan payload atau null. */
export function verifyRequestToken(c: Context): UserPayload | null {
  const token = getCookie(c, AUTH_COOKIE);
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"], // cegah serangan "alg: none"/algorithm confusion
      issuer: JWT_ISSUER
    }) as jwt.JwtPayload;
    if (
      typeof decoded.id !== "number" ||
      typeof decoded.email !== "string" ||
      (decoded.role !== "USER" && decoded.role !== "ADMIN")
    ) {
      return null;
    }
    return {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role,
      iat: decoded.iat,
      exp: decoded.exp
    };
  } catch {
    return null;
  }
}

// AUTHENTICATION: memastikan request berasal dari user yang login.
const accessValidation: MiddlewareHandler = async (c, next) => {
  if (c.get("user")) return next(); // sudah diverifikasi middleware sebelumnya
  const user = verifyRequestToken(c);
  if (!user) {
    return c.json(
      { message: "Tidak terautentikasi: token tidak ada, tidak valid, atau kedaluwarsa" },
      401
    );
  }
  c.set("user", user);
  await next();
};

export default accessValidation;
