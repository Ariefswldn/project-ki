import { Hono } from "hono";
import prisma from "../db";
import { audit } from "../lib/audit";
import { cleanString } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

const buku = new Hono();

const MAX_EKSEMPLAR = 500; // batas agar satu request tidak membebani DB

// membuat buku (ADMIN)
buku.post("/", adminOnly, async (c) => {
  const body = await c.req.json().catch(() => null);
  const judul = cleanString(body?.judul);
  const pengarang = cleanString(body?.pengarang);
  const penerbit = cleanString(body?.penerbit);
  const tahunTerbit = Number(body?.tahunTerbit);
  const jumlahBuku = Number(body?.jumlahBuku);
  const maxTahun = new Date().getFullYear() + 1;

  if (!judul || !pengarang || !penerbit) {
    return c.json(
      { message: "judul, pengarang, dan penerbit wajib diisi (maks 255 karakter)" },
      400
    );
  }
  if (!Number.isInteger(tahunTerbit) || tahunTerbit < 0 || tahunTerbit > maxTahun) {
    return c.json({ message: "Tahun terbit tidak valid" }, 400);
  }
  if (!Number.isInteger(jumlahBuku) || jumlahBuku < 0 || jumlahBuku > MAX_EKSEMPLAR) {
    return c.json(
      { message: `Jumlah buku harus bilangan bulat 0-${MAX_EKSEMPLAR}` },
      400
    );
  }

  // Buku + eksemplar dibuat atomik: gagal satu, batal semua.
  const created = await prisma.$transaction(async (tx) => {
    const b = await tx.buku.create({
      data: { judul, pengarang, penerbit, tahunTerbit, jumlahBuku }
    });
    if (jumlahBuku > 0) {
      await tx.eksemplarBuku.createMany({
        data: Array.from({ length: jumlahBuku }, (_, i) => ({
          kodeEksemplar: `BK-${b.id}-${i + 1}`,
          bukuId: b.id
        }))
      });
    }
    return b;
  });

  await audit(c, {
    action: "BUKU_CREATE",
    status: "SUCCESS",
    entity: "Buku",
    entityId: created.id,
    metadata: { judul, jumlahBuku }
  });

  return c.json(
    { message: "Buku dan eksemplar berhasil dibuat", data: created },
    201
  );
});

// melihat semua buku
buku.get("/", async (c) => {
  const dataBuku = await prisma.buku.findMany({ orderBy: { id: "asc" } });
  if (dataBuku.length === 0) {
    return c.json({ message: "Data buku kosong" }, 404);
  }
  return c.json({ message: "berhasil mendapatkan semua buku", data: dataBuku });
});

export default buku;
