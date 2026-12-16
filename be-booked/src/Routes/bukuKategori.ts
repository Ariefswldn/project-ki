import { Hono } from "hono";
import prisma from "../db";
import { audit } from "../lib/audit";
import { parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

const bukuKategori = new Hono();

// Menghubungkan buku dengan kategori (ADMIN)
bukuKategori.post("/", adminOnly, async (c) => {
  const body = await c.req.json().catch(() => null);
  const idBuku = parseId(body?.idBuku);
  const kategoriId = parseId(body?.kategoriId);

  if (!idBuku || !kategoriId) {
    return c.json({ message: "ID Buku atau Kategori tidak valid" }, 400);
  }

  const [buku, kategori, existing] = await Promise.all([
    prisma.buku.findUnique({ where: { id: idBuku } }),
    prisma.kategori.findUnique({ where: { id: kategoriId } }),
    prisma.bukuKategori.findFirst({ where: { idBuku, kategoriId } })
  ]);

  if (!buku || !kategori) {
    return c.json({ message: "Buku atau Kategori tidak ditemukan" }, 404);
  }
  if (existing) {
    return c.json({ message: "Buku sudah terhubung dengan kategori ini" }, 409);
  }

  const created = await prisma.bukuKategori.create({ data: { idBuku, kategoriId } });
  await audit(c, {
    action: "BUKU_KATEGORI_CREATE",
    status: "SUCCESS",
    entity: "BukuKategori",
    entityId: created.id,
    metadata: { idBuku, kategoriId }
  });

  return c.json({ message: "Berhasil membuat BukuKategori", data: created }, 201);
});

export default bukuKategori;
