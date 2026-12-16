import { Hono } from "hono";
import prisma from "../db";
import { audit } from "../lib/audit";
import { cleanString, parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

const user = new Hono();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Profil user yang sedang login.
user.get("/me", async (c) => {
  const me = await prisma.user.findUnique({
    where: { id: c.get("user").id },
    select: { id: true, name: true, email: true, role: true, createdAt: true }
  });
  if (!me) return c.json({ message: "User tidak ditemukan" }, 404);
  return c.json({ message: "Berhasil", data: me });
});

// Daftar semua user: khusus ADMIN, tanpa hash password.
user.get("/", adminOnly, async (c) => {
  const dataUser = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      updatedAt: true
    },
    orderBy: { id: "asc" }
  });

  if (dataUser.length === 0) {
    return c.json({ message: "Data user kosong" }, 404);
  }
  return c.json({ message: "Berhasil mendapatkan semua user", data: dataUser });
});

// Edit user (ADMIN). Password tidak bisa diubah lewat endpoint ini.
// Perubahan role berlaku saat user tersebut login berikutnya (token lama masih memuat role lama, maks 1 jam).
user.put("/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID user tidak valid" }, 400);

  const body = await c.req.json().catch(() => null);
  const name = cleanString(body?.name, 100);
  const email = cleanString(body?.email, 254);
  const role = body?.role;

  if (!name || !email) {
    return c.json({ message: "name dan email wajib diisi" }, 400);
  }
  if (!EMAIL_RE.test(email)) {
    return c.json({ message: "Email tidak valid" }, 400);
  }
  if (role !== "USER" && role !== "ADMIN") {
    return c.json({ message: "Role harus USER atau ADMIN" }, 400);
  }

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) return c.json({ message: "User tidak ditemukan" }, 404);

  // Cegah admin mengunci dirinya sendiri keluar dari akses admin.
  if (id === c.get("user").id && role !== target.role) {
    return c.json({ message: "Tidak bisa mengubah role akun sendiri" }, 400);
  }

  if (email !== target.email) {
    const taken = await prisma.user.findUnique({ where: { email } });
    if (taken) return c.json({ message: "Email sudah digunakan" }, 409);
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { name, email, role },
    select: { id: true, name: true, email: true, role: true, updatedAt: true }
  });

  await audit(c, {
    action: "USER_UPDATE",
    status: "SUCCESS",
    entity: "User",
    entityId: id,
    metadata: {
      ...(target.name !== name ? { name: { from: target.name, to: name } } : {}),
      ...(target.email !== email ? { email: { from: target.email, to: email } } : {}),
      ...(target.role !== role ? { role: { from: target.role, to: role } } : {})
    }
  });

  return c.json({ message: "User berhasil diupdate", data: updated });
});

export default user;
