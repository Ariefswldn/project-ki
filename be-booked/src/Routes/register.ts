import { hash } from "bcryptjs";
import { Hono } from "hono";
import { timingSafeEqual } from "node:crypto";
import prisma from "../db";
import { audit } from "../lib/audit";
import { BCRYPT_ROUNDS, getAdminSecret } from "../lib/config";
import { cleanString } from "../lib/validate";

const register = new Hono();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

register.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const name = cleanString(body?.name, 100);
  const email = cleanString(body?.email, 254);
  const password = typeof body?.password === "string" ? body.password : "";
  const role = body?.role === "ADMIN" ? "ADMIN" : "USER";

  if (!name || !email || !password) {
    return c.json({ message: "name, email, dan password wajib diisi" }, 400);
  }
  if (!EMAIL_RE.test(email)) {
    return c.json({ message: "Email tidak valid" }, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return c.json({ message: "Password harus 8-128 karakter" }, 400);
  }

  if (role === "ADMIN") {
    const adminKey = getAdminSecret();
    const provided = typeof body?.adminSecret === "string" ? body.adminSecret : "";
    // Jika ADMIN_SECRET tidak diset, pendaftaran admin ditutup total.
    if (!adminKey || !safeEqual(provided, adminKey)) {
      await audit(c, {
        action: "AUTH_REGISTER",
        status: "DENIED",
        metadata: { email, role }
      });
      return c.json({ message: "Kode rahasia admin salah" }, 403);
    }
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return c.json({ message: "Email sudah digunakan" }, 400);
  }

  const created = await prisma.user.create({
    data: {
      name,
      email,
      password: await hash(password, BCRYPT_ROUNDS),
      role
    },
    // Jangan pernah mengembalikan hash password.
    select: { id: true, name: true, email: true, role: true, createdAt: true }
  });

  await audit(c, {
    action: "AUTH_REGISTER",
    status: "SUCCESS",
    userId: created.id,
    entity: "User",
    entityId: created.id,
    metadata: { role }
  });

  return c.json(
    { message: `Berhasil membuat Account dengan role ${role}`, data: created },
    201
  );
});

export default register;
