import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import prisma from "../db";
import { audit } from "../lib/audit";
import { parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";
import userOnly from "../Middleware/userOnly";

// Catatan: accessValidation dipasang untuk /peminjaman/* di index.ts.
const peminjaman = new Hono();

const MAX_PINJAMAN_AKTIF = 5; // batas pinjaman aktif per user (cegah penyalahgunaan)
const MIN_HARI_PINJAM = 1;
const MAX_HARI_PINJAM = 14;
const MS_PER_HARI = 24 * 60 * 60 * 1000;

const includeDetail = {
  user: { select: { name: true, email: true } },
  eksemplar: {
    select: {
      kodeEksemplar: true,
      buku: { select: { judul: true, pengarang: true, penerbit: true } }
    }
  }
} as const;

function hitungTanggalKembali(body: any, now: Date): { tanggalKembali?: Date; durasiHari?: number; error?: string } {
  const rawDurasi = body?.durasiHari;
  if (rawDurasi !== undefined && rawDurasi !== null && rawDurasi !== "") {
    const durasi = Number(rawDurasi);
    if (!Number.isInteger(durasi) || durasi < MIN_HARI_PINJAM || durasi > MAX_HARI_PINJAM) {
      return {
        error: `durasiHari harus bilangan bulat antara ${MIN_HARI_PINJAM} sampai ${MAX_HARI_PINJAM} hari`
      };
    }
    return {
      durasiHari: durasi,
      tanggalKembali: new Date(now.getTime() + durasi * MS_PER_HARI)
    };
  }

  if (!body?.tanggalKembali) {
    return { error: "durasiHari atau tanggalKembali wajib diisi" };
  }

  const tanggalKembali = new Date(body.tanggalKembali);
  if (isNaN(tanggalKembali.getTime())) {
    return { error: "tanggalKembali wajib diisi dengan format tanggal yang valid" };
  }

  const diffHari = Math.ceil((tanggalKembali.getTime() - now.getTime()) / MS_PER_HARI);
  if (diffHari < MIN_HARI_PINJAM || diffHari > MAX_HARI_PINJAM) {
    return {
      error: `Durasi peminjaman harus ${MIN_HARI_PINJAM} sampai ${MAX_HARI_PINJAM} hari dari sekarang`
    };
  }

  return { durasiHari: diffHari, tanggalKembali };
}

// USER mengajukan peminjaman
peminjaman.post("/", userOnly, async (c) => {
  const user = c.get("user");
  const body = await c.req.json().catch(() => null);
  const eksemplarId = parseId(body?.eksemplarId);
  if (!eksemplarId) {
    return c.json({ message: "eksemplarId tidak valid" }, 400);
  }

  const now = new Date();
  const parsed = hitungTanggalKembali(body, now);
  if (parsed.error || !parsed.tanggalKembali) {
    return c.json({ message: parsed.error ?? "Data durasi tidak valid" }, 400);
  }
  const tanggalKembali = parsed.tanggalKembali;

  const eksemplar = await prisma.eksemplarBuku.findUnique({ where: { id: eksemplarId } });
  if (!eksemplar || eksemplar.isArchived || eksemplar.status !== "TERSEDIA") {
    await audit(c, {
      action: "PEMINJAMAN_REQUEST",
      status: "DENIED",
      entity: "EksemplarBuku",
      entityId: eksemplarId,
      metadata: { reason: "unavailable" }
    });
    return c.json({ message: "Eksemplar tidak tersedia" }, 400);
  }

  const [duplikat, aktif, telat] = await Promise.all([
    prisma.peminjaman.findFirst({
      where: { userId: user.id, eksemplarId, status: { in: ["PENDING", "DIPINJAM"] } }
    }),
    prisma.peminjaman.count({
      where: { userId: user.id, status: { in: ["PENDING", "DIPINJAM", "PENDING_KEMBALI"] } }
    }),
    prisma.peminjaman.count({
      where: {
        userId: user.id,
        status: "DIPINJAM",
        tanggalKembali: { lt: now }
      }
    })
  ]);

  if (telat > 0) {
    await audit(c, {
      action: "PEMINJAMAN_REQUEST",
      status: "DENIED",
      entity: "Peminjaman",
      metadata: { eksemplarId, reason: "overdue_loan", telat }
    });
    return c.json(
      { message: "Selesaikan atau kembalikan dulu pinjaman yang sudah melewati jatuh tempo" },
      400
    );
  }

  if (duplikat) {
    await audit(c, {
      action: "PEMINJAMAN_REQUEST",
      status: "DENIED",
      entity: "Peminjaman",
      metadata: { eksemplarId, reason: "duplicate_active_loan" }
    });
    return c.json(
      { message: "Anda sudah memiliki permintaan aktif atau sedang meminjam eksemplar ini" },
      400
    );
  }

  if (aktif >= MAX_PINJAMAN_AKTIF) {
    await audit(c, {
      action: "PEMINJAMAN_REQUEST",
      status: "DENIED",
      entity: "Peminjaman",
      metadata: { eksemplarId, reason: "max_active_loans", aktif }
    });
    return c.json(
      { message: `Maksimal ${MAX_PINJAMAN_AKTIF} peminjaman aktif per user` },
      400
    );
  }

  const created = await prisma.peminjaman.create({
    data: { userId: user.id, eksemplarId, tanggalKembali }
  });

  await audit(c, {
    action: "PEMINJAMAN_REQUEST",
    status: "SUCCESS",
    entity: "Peminjaman",
    entityId: created.id,
    metadata: { eksemplarId, durasiHari: parsed.durasiHari, tanggalKembali: tanggalKembali.toISOString() }
  });

  return c.json(
    {
      message: "Permintaan peminjaman terkirim",
      data: { ...created, durasiHari: parsed.durasiHari }
    },
    201
  );
});

// Riwayat: ADMIN melihat semua, USER hanya miliknya
peminjaman.get("/riwayat", async (c) => {
  const user = c.get("user");
  const data = await prisma.peminjaman.findMany({
    where: user.role === "ADMIN" ? {} : { userId: user.id },
    include: includeDetail,
    orderBy: { createdAt: "desc" }
  });
  return c.json({ data });
});

// Daftar permintaan pinjam & kembali yang menunggu (ADMIN)
peminjaman.get("/permintaan", adminOnly, async (c) => {
  const [peminjamanPending, pengembalianPending] = await Promise.all([
    prisma.peminjaman.findMany({
      where: { status: "PENDING" },
      include: includeDetail,
      orderBy: { createdAt: "desc" }
    }),
    prisma.peminjaman.findMany({
      where: { status: "PENDING_KEMBALI" },
      include: includeDetail,
      orderBy: { createdAt: "desc" }
    })
  ]);
  return c.json({ peminjamanPending, pengembalianPending });
});

// ADMIN mengonfirmasi peminjaman (atomik + validasi jatuh tempo masih valid)
peminjaman.put("/konfirmasi/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid" }, 400);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const pinjam = await tx.peminjaman.findUnique({ where: { id } });
      if (!pinjam) {
        throw new HTTPException(404, { message: "Data peminjaman tidak ditemukan" });
      }

      if (pinjam.tanggalKembali.getTime() <= Date.now()) {
        throw new HTTPException(400, {
          message: "Tanggal kembali permintaan sudah lewat; minta user mengajukan ulang"
        });
      }

      const p = await tx.peminjaman.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "DIPINJAM" }
      });
      if (p.count === 0) {
        throw new HTTPException(409, { message: "Peminjaman tidak dalam status PENDING" });
      }

      const e = await tx.eksemplarBuku.updateMany({
        where: { id: pinjam.eksemplarId, status: "TERSEDIA", isArchived: false },
        data: { status: "DIPINJAM" }
      });
      if (e.count === 0) {
        throw new HTTPException(409, { message: "Eksemplar sudah tidak tersedia" });
      }

      // Permintaan lain untuk eksemplar yang sama otomatis ditolak.
      await tx.peminjaman.updateMany({
        where: { eksemplarId: pinjam.eksemplarId, status: "PENDING", NOT: { id } },
        data: { status: "DITOLAK" }
      });

      return tx.peminjaman.findUnique({ where: { id } });
    });

    await audit(c, {
      action: "PEMINJAMAN_APPROVE",
      status: "SUCCESS",
      entity: "Peminjaman",
      entityId: id
    });
    return c.json({ message: "Peminjaman dikonfirmasi", data: updated });
  } catch (err) {
    if (err instanceof HTTPException) {
      await audit(c, {
        action: "PEMINJAMAN_APPROVE",
        status: err.status === 409 ? "DENIED" : "FAILURE",
        entity: "Peminjaman",
        entityId: id,
        metadata: { reason: err.message }
      });
    }
    throw err;
  }
});

// ADMIN menolak peminjaman (hanya yang PENDING)
peminjaman.put("/tolak/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid" }, 400);

  const result = await prisma.peminjaman.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "DITOLAK" }
  });
  if (result.count === 0) {
    const exists = await prisma.peminjaman.findUnique({ where: { id } });
    if (!exists) return c.json({ message: "Data peminjaman tidak ditemukan" }, 404);
    return c.json({ message: "Tidak bisa menolak peminjaman" }, 400);
  }

  await audit(c, {
    action: "PEMINJAMAN_REJECT",
    status: "SUCCESS",
    entity: "Peminjaman",
    entityId: id
  });
  const updated = await prisma.peminjaman.findUnique({ where: { id } });
  return c.json({ message: "Peminjaman ditolak", data: updated });
});

// USER mengajukan pengembalian (hanya miliknya sendiri)
peminjaman.put("/kembalikan/:id", userOnly, async (c) => {
  const user = c.get("user");
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid" }, 400);

  const pinjam = await prisma.peminjaman.findUnique({
    where: { id },
    select: { userId: true, status: true }
  });

  if (!pinjam || pinjam.userId !== user.id) {
    await audit(c, {
      action: "PEMINJAMAN_RETURN_REQUEST",
      status: "DENIED",
      entity: "Peminjaman",
      entityId: id
    });
    return c.json({ message: "Tidak diizinkan mengembalikan" }, 403);
  }

  const result = await prisma.peminjaman.updateMany({
    where: { id, userId: user.id, status: "DIPINJAM" },
    data: { status: "PENDING_KEMBALI" }
  });
  if (result.count === 0) {
    return c.json({ message: "Peminjaman ini tidak bisa dikembalikan" }, 400);
  }

  await audit(c, {
    action: "PEMINJAMAN_RETURN_REQUEST",
    status: "SUCCESS",
    entity: "Peminjaman",
    entityId: id
  });
  const updated = await prisma.peminjaman.findUnique({ where: { id } });
  return c.json({ message: "Permintaan pengembalian dikirim", data: updated });
});

// ADMIN menolak pengembalian: status kembali ke DIPINJAM
peminjaman.put("/tolak-kembali/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid" }, 400);

  const result = await prisma.peminjaman.updateMany({
    where: { id, status: "PENDING_KEMBALI" },
    data: { status: "DIPINJAM" }
  });
  if (result.count === 0) {
    const exists = await prisma.peminjaman.findUnique({ where: { id } });
    if (!exists) return c.json({ message: "Data peminjaman tidak ditemukan" }, 404);
    return c.json({ message: "Tidak ada permintaan pengembalian untuk ditolak" }, 400);
  }

  await audit(c, {
    action: "PEMINJAMAN_RETURN_REJECT",
    status: "SUCCESS",
    entity: "Peminjaman",
    entityId: id
  });
  const updated = await prisma.peminjaman.findUnique({ where: { id } });
  return c.json({ message: "Pengembalian ditolak", data: updated });
});

// ADMIN mengonfirmasi pengembalian (atomik)
peminjaman.put("/konfirmasi-kembali/:id", adminOnly, async (c) => {
  const id = parseId(c.req.param("id"));
  if (!id) return c.json({ message: "ID tidak valid" }, 400);

  const updated = await prisma.$transaction(async (tx) => {
    const pinjam = await tx.peminjaman.findUnique({ where: { id } });
    if (!pinjam) {
      throw new HTTPException(404, { message: "Data peminjaman tidak ditemukan" });
    }

    const p = await tx.peminjaman.updateMany({
      where: { id, status: "PENDING_KEMBALI" },
      data: { status: "SELESAI" }
    });
    if (p.count === 0) {
      throw new HTTPException(400, {
        message: "Status peminjaman tidak valid untuk dikonfirmasi"
      });
    }

    await tx.eksemplarBuku.update({
      where: { id: pinjam.eksemplarId },
      data: { status: "TERSEDIA" }
    });

    return tx.peminjaman.findUnique({ where: { id } });
  });

  await audit(c, {
    action: "PEMINJAMAN_RETURN_APPROVE",
    status: "SUCCESS",
    entity: "Peminjaman",
    entityId: id
  });
  return c.json({ message: "Pengembalian dikonfirmasi", data: updated });
});

export default peminjaman;
