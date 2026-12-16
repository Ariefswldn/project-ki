import { Hono } from "hono";
import prisma from "../db";
import { audit } from "../lib/audit";
import { parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

const eksemplar = new Hono();

// Semua eksemplar AKTIF (semua user login)
eksemplar.get("/", async (c) => {
  const dataEksemplar = await prisma.eksemplarBuku.findMany({
    where: { isArchived: false },
    include: {
      buku: {
        include: {
          kategori: { include: { kategori: { select: { nama: true } } } }
        }
      }
    },
    orderBy: { id: "asc" }
  });

  if (dataEksemplar.length === 0) {
    return c.json({ message: "data buku aktif kosong" }, 404);
  }
  return c.json({
    message: "berhasil mendapatkan semua Eksemplar Buku yang aktif",
    data: dataEksemplar
  });
});

// Eksemplar yang diarsipkan (ADMIN)
eksemplar.get("/archived", adminOnly, async (c) => {
  const dataDiarsipkan = await prisma.eksemplarBuku.findMany({
    where: { isArchived: true },
    include: { buku: { select: { judul: true } } },
    orderBy: { id: "asc" }
  });

  if (dataDiarsipkan.length === 0) {
    return c.json({ message: "Tidak ada data yang diarsipkan" }, 404);
  }
  return c.json({
    message: "Berhasil mendapatkan semua data yang diarsipkan",
    data: dataDiarsipkan
  });
});

// Soft delete / arsipkan (ADMIN). Eksemplar yang sedang dipinjam tidak boleh diarsipkan.
eksemplar.patch("/archive/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid, harus berupa angka." }, 400);

  // Update bersyarat = aman dari race condition.
  const result = await prisma.eksemplarBuku.updateMany({
    where: { id, isArchived: false, status: "TERSEDIA" },
    data: { isArchived: true, status: "DIARSIPKAN" }
  });

  if (result.count === 0) {
    const exists = await prisma.eksemplarBuku.findUnique({ where: { id } });
    if (!exists) {
      return c.json({ message: `Eksemplar dengan ID ${id} tidak ditemukan.` }, 404);
    }
    return c.json(
      { message: "Eksemplar sudah diarsipkan atau sedang dipinjam." },
      409
    );
  }

  await audit(c, {
    action: "EKSEMPLAR_ARCHIVE",
    status: "SUCCESS",
    entity: "EksemplarBuku",
    entityId: id
  });
  const data = await prisma.eksemplarBuku.findUnique({ where: { id } });
  return c.json({ message: "Eksemplar berhasil diarsipkan.", data });
});

// Pulihkan dari arsip (ADMIN)
eksemplar.patch("/restore/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid, harus berupa angka." }, 400);

  const result = await prisma.eksemplarBuku.updateMany({
    where: { id, isArchived: true },
    data: { isArchived: false, status: "TERSEDIA" }
  });

  if (result.count === 0) {
    const exists = await prisma.eksemplarBuku.findUnique({ where: { id } });
    if (!exists) {
      return c.json({ message: `Eksemplar dengan ID ${id} tidak ditemukan.` }, 404);
    }
    return c.json({ message: "Eksemplar tidak dalam arsip." }, 409);
  }

  await audit(c, {
    action: "EKSEMPLAR_RESTORE",
    status: "SUCCESS",
    entity: "EksemplarBuku",
    entityId: id
  });
  const data = await prisma.eksemplarBuku.findUnique({ where: { id } });
  return c.json({ message: "Eksemplar berhasil dipulihkan.", data });
});

export default eksemplar;
