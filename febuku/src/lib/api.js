// Konfigurasi API terpusat. Ganti lewat VITE_API_URL di file .env bila perlu.
export const API_URL = (
  import.meta.env.VITE_API_URL || "https://be-appbuku-production-6cfd.up.railway.app"
).replace(/\/$/, "");

/**
 * fetch ke backend: selalu mengirim cookie (credentials) dan
 * Content-Type JSON bila ada body (backend menolak body non-JSON).
 */
export function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  return fetch(`${API_URL}${path}`, {
    credentials: "include",
    ...options,
    headers,
  });
}

/** Ambil pesan error dari respons backend, termasuk batas rate limit (429). */
export async function readError(res, fallback = "Terjadi kesalahan") {
  let message = fallback;
  try {
    const data = await res.json();
    if (data?.message) message = data.message;
  } catch {
    /* respons bukan JSON */
  }
  if (res.status === 429) {
    const retry = res.headers.get("Retry-After");
    if (retry) message += ` (coba lagi dalam ${Math.ceil(Number(retry) / 60)} menit)`;
  }
  return message;
}

/** Hapus sesi lokal. Cookie token bersifat httpOnly, jadi hanya backend yang bisa menghapusnya. */
export function clearLocalSession() {
  localStorage.removeItem("adminName");
  localStorage.removeItem("userName");
  localStorage.removeItem("role");
}

/** Logout sungguhan: minta backend menghapus cookie + mencatat audit. */
export async function logout() {
  try {
    await apiFetch("/logout", { method: "POST" });
  } catch (err) {
    console.error("Logout gagal dihubungi:", err);
  } finally {
    clearLocalSession();
  }
}

/** Data user yang sedang login, atau null bila belum/tidak lagi login. */
export async function getMe() {
  const res = await apiFetch("/user/me");
  if (!res.ok) return null;
  const body = await res.json();
  return body.data ?? null;
}
