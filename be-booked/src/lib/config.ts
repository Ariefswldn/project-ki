// Konfigurasi terpusat. Dibaca saat dipanggil (lazy) agar .env sudah termuat.
const DEFAULT_ORIGINS = ["http://localhost:5173", "https://fend-buku.vercel.app"];

export const isProduction = () => process.env.NODE_ENV === "production";

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error("JWT_SECRET belum diset");
  return secret;
}

/** Kode rahasia admin. null = pendaftaran ADMIN dinonaktifkan. */
export function getAdminSecret(): string | null {
  const s = process.env.ADMIN_SECRET?.trim();
  return s ? s : null;
}

export function getAllowedOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS;
  if (!raw) return DEFAULT_ORIGINS;
  return raw.split(",").map((o) => o.trim()).filter(Boolean);
}

// Saat development, izinkan frontend lokal di port berapa pun.
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/;

/** Cek origin terhadap allowlist (+ origin lokal di luar production). */
export function isAllowedOrigin(origin: string): boolean {
  if (getAllowedOrigins().includes(origin)) return true;
  return !isProduction() && LOCAL_ORIGIN_RE.test(origin);
}

export const JWT_ISSUER = "booknest-api";
export const JWT_EXPIRES_SECONDS = 60 * 60; // 1 jam (cookie disamakan)
export const BCRYPT_ROUNDS = 12;
export const AUTH_COOKIE = "token";
