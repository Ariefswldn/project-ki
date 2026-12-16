import { compare, hashSync } from "bcryptjs";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import jwt from "jsonwebtoken";
import prisma from "../db";
import { audit } from "../lib/audit";
import { getClientIp } from "../lib/clientIp";
import {
  AUTH_COOKIE,
  getJwtSecret,
  JWT_EXPIRES_SECONDS,
  JWT_ISSUER
} from "../lib/config";
import { hit, peek, resetKey } from "../lib/rateLimit";
import { cleanString } from "../lib/validate";

const login = new Hono();

// Hash dummy agar waktu respons sama saat email tidak terdaftar (anti user-enumeration).
const DUMMY_HASH = hashSync("booknest-dummy-password", 12);

const MAX_FAIL_PER_EMAIL = 5; // gagal per akun
const MAX_FAIL_PER_IP = 20; // gagal per IP
const LOCK_WINDOW_MS = 15 * 60 * 1000;

login.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const email = cleanString(body?.email, 254);
  const password = typeof body?.password === "string" ? body.password : null;

  if (!email || !password || password.length > 128) {
    return c.json({ message: "Email dan password wajib diisi" }, 400);
  }

  const ip = getClientIp(c);
  const emailKey = `login-fail:email:${email.toLowerCase()}`;
  const ipKey = `login-fail:ip:${ip}`;

  // Cek kuncian tanpa menambah hitungan (hanya percobaan GAGAL yang dihitung).
  const emailState = peek(emailKey, MAX_FAIL_PER_EMAIL);
  const ipState = peek(ipKey, MAX_FAIL_PER_IP);
  if (emailState.blocked || ipState.blocked) {
    await audit(c, {
      action: "AUTH_LOGIN",
      status: "DENIED",
      metadata: { email, reason: "locked_out" }
    });
    c.header("Retry-After", String(Math.max(emailState.retryAfterSec, ipState.retryAfterSec)));
    return c.json(
      { message: "Terlalu banyak percobaan login. Coba lagi nanti." },
      429
    );
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await compare(password, user?.password ?? DUMMY_HASH);

  if (!user || !valid) {
    hit(emailKey, MAX_FAIL_PER_EMAIL, LOCK_WINDOW_MS);
    hit(ipKey, MAX_FAIL_PER_IP, LOCK_WINDOW_MS);
    await audit(c, {
      action: "AUTH_LOGIN",
      status: "FAILURE",
      userId: user?.id ?? null,
      metadata: { email }
    });
    return c.json({ message: "Email atau password salah" }, 401);
  }

  resetKey(emailKey);

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: JWT_EXPIRES_SECONDS,
      issuer: JWT_ISSUER,
      subject: String(user.id)
    }
  );

  setCookie(c, AUTH_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "None",
    path: "/",
    maxAge: JWT_EXPIRES_SECONDS // sama dengan masa berlaku token
  });

  await audit(c, { action: "AUTH_LOGIN", status: "SUCCESS", userId: user.id });

  return c.json({
    message: "Berhasil login",
    data: { id: user.id, email: user.email, role: user.role }
  });
});

export default login;
