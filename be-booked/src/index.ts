import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { timeout } from "hono/timeout";
import prisma from "./db";
import { Prisma } from "./generated/prisma";
import { getClientIp } from "./lib/clientIp";
import { getJwtSecret, isAllowedOrigin, isProduction } from "./lib/config";
import { rateLimit } from "./lib/rateLimit";
import accessValidation from "./Middleware/md";
import { originGuard } from "./Middleware/originGuard";
import "./Middleware/types";

// Routes
import auditRoute from "./Routes/audit";
import buku from "./Routes/buku";
import bukuKategori from "./Routes/bukuKategori";
import eksemplar from "./Routes/eksemplar";
import kategori from "./Routes/kategori";
import login from "./Routes/login";
import logout from "./Routes/logout";
import peminjaman from "./Routes/peminjaman";
import register from "./Routes/register";
import user from "./Routes/user";

// Gagal cepat jika konfigurasi wajib tidak ada.
getJwtSecret();

const app = new Hono();

// ===== ACCOUNTING: request id + access log terstruktur =====
app.use("*", requestId());
app.use("*", async (c, next) => {
  const start = Date.now();
  await next();
  console.log(
    JSON.stringify({
      t: new Date().toISOString(),
      reqId: c.get("requestId"),
      ip: getClientIp(c),
      userId: c.get("user")?.id ?? null,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Date.now() - start
    })
  );
});

// ===== ACCESS CONTROL: header keamanan, CORS, CSRF =====
app.use("*", secureHeaders());
app.use(
  "*",
  cors({
    origin: (origin) => (isAllowedOrigin(origin) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowHeaders: ["Authorization", "Content-Type"],
    exposeHeaders: ["X-Request-Id", "Retry-After"],
    credentials: true,
    maxAge: 600
  })
);
app.use("*", originGuard);

// ===== AVAILABILITY: batas ukuran body, timeout, rate limit =====
app.use(
  "*",
  bodyLimit({
    maxSize: 100 * 1024, // 100 KB
    onError: (c) => c.json({ message: "Ukuran request terlalu besar" }, 413)
  })
);
app.use("*", timeout(15_000));
app.use("*", rateLimit({ name: "global", limit: 300, windowMs: 60_000 }));
app.use("/register/*", rateLimit({ name: "register", limit: 10, windowMs: 60 * 60_000 }));
app.use("/login/*", rateLimit({ name: "login", limit: 30, windowMs: 15 * 60_000 }));

// ===== Public =====
app.get("/", (c) =>
  c.json({ status: "success", message: "WELCOME TO BOOKNEST API 🔥😁" })
);

// Health check untuk load balancer / monitoring
app.get("/health", async (c) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return c.json({ status: "ok", db: "up", uptime: Math.round(process.uptime()) });
  } catch {
    return c.json({ status: "degraded", db: "down" }, 503);
  }
});

app.route("/register", register);
app.route("/login", login);
app.route("/logout", logout);

// ===== AUTHENTICATION wajib untuk semua route di bawah =====
for (const path of [
  "/user",
  "/buku",
  "/kategori",
  "/eksemplarBuku",
  "/peminjaman",
  "/bukuKategori",
  "/audit"
]) {
  app.use(path, accessValidation);
  app.use(`${path}/*`, accessValidation);
}

app.route("/user", user);
app.route("/buku", buku);
app.route("/kategori", kategori);
app.route("/eksemplarBuku", eksemplar);
app.route("/peminjaman", peminjaman);
app.route("/bukuKategori", bukuKategori);
app.route("/audit", auditRoute);

// ===== Error handling terpusat: tidak membocorkan detail internal =====
app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ message: err.message || "Request gagal" }, err.status);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") return c.json({ message: "Data tidak ditemukan" }, 404);
    if (err.code === "P2002") return c.json({ message: "Data sudah ada" }, 409);
    if (err.code === "P2003") return c.json({ message: "Relasi data tidak valid" }, 400);
  }
  if (err instanceof SyntaxError) {
    return c.json({ message: "Body JSON tidak valid" }, 400);
  }
  console.error(
    JSON.stringify({ level: "error", reqId: c.get("requestId"), path: c.req.path, err: String(err) }),
    err
  );
  return c.json(
    { message: "Terjadi kesalahan internal pada server", requestId: c.get("requestId") },
    500
  );
});

// ===== Server + graceful shutdown =====
const port = Number(process.env.PORT) || 3000;
const server = serve({ fetch: app.fetch, port });

console.log(
  `Running on: ${
    isProduction()
      ? "https://be-appbuku-production.up.railway.app"
      : `http://localhost:${port}`
  }`
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} diterima, menutup server...`);
  server.close(async () => {
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  });
  // Paksa keluar jika koneksi tidak selesai dalam 10 detik.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection:", reason);
});

export default app;
