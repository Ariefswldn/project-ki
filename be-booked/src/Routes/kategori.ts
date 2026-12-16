import { Hono } from "hono";
import prisma from "../db";
import { audit } from "../lib/audit";
import { cleanString, parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

const kategori = new Hono();

function namaSudahAda(nama: string, exceptId?: number) {
  return prisma.kategori.findFirst({
    where: {
      nama: { equals: nama, mode: "insensitive" },
      ...(exceptId ? { NOT: { id: exceptId } } : {})
    }
  });
}

// membuat kategori (ADMIN)
kategori.post("/", adminOnly, async (c) => {
  const body = await c.req.json().catch(() => null);
  const nama = cleanString(body?.nama, 100);
  if (!nama) {
    return c.json({ message: "Nama kategori wajib diisi (maks 100 karakter)" }, 400);
  }
  if (await namaSudahAda(nama)) {
    return c.json({ message: "Kategori sudah ada" }, 409);
  }

  const dataKategori = await prisma.kategori.create({ data: { nama } });
  await audit(c, {
    action: "KATEGORI_CREATE",
    status: "SUCCESS",
    entity: "Kategori",
    entityId: dataKategori.id,
    metadata: { nama }
  });
  return c.json({ message: "berhasil membuat kategori", data: dataKategori }, 201);
});

// melihat semua kategori
kategori.get("/", async (c) => {
  const dataKategori = await prisma.kategori.findMany({ orderBy: { id: "asc" } });
  return c.json({ message: "berhasil mendapatkan semua kategori", data: dataKategori });
});

// melihat kategori berdasarkan id
kategori.get("/:kategoriId", async (c) => {
  const kategoriId = parseId(c.req.param("kategoriId"));
  if (!kategoriId) return c.json({ message: "ID kategori tidak valid" }, 400);

  const dataKategori = await prisma.kategori.findUnique({ where: { id: kategoriId } });
  if (!dataKategori) {
    return c.json({ message: "Kategori tidak ditemukan" }, 404);
  }
  return c.json({ message: "berhasil mendapatkan kategori", data: dataKategori });
});

// mengupdate kategori (ADMIN)
kategori.put("/:kategoriId", adminOnly, async (c) => {
  const kategoriId = parseId(c.req.param("kategoriId"));
  if (!kategoriId) return c.json({ message: "ID kategori tidak valid" }, 400);

  const body = await c.req.json().catch(() => null);
  const nama = cleanString(body?.nama, 100);
  if (!nama) {
    return c.json({ message: "Nama kategori wajib diisi (maks 100 karakter)" }, 400);
  }

  const lama = await prisma.kategori.findUnique({ where: { id: kategoriId } });
  if (!lama) {
    return c.json({ message: "Kategori tidak ditemukan" }, 404);
  }
  if (await namaSudahAda(nama, kategoriId)) {
    return c.json({ message: "Kategori sudah ada" }, 409);
  }

  const dataKategori = await prisma.kategori.update({
    where: { id: kategoriId },
    data: { nama }
  });
  await audit(c, {
    action: "KATEGORI_UPDATE",
    status: "SUCCESS",
    entity: "Kategori",
    entityId: kategoriId,
    metadata: { from: lama.nama, to: nama }
  });
  return c.json({ message: "berhasil mengupdate kategori", data: dataKategori });
});

export default kategori;
