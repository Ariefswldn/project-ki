/** Mengembalikan integer positif atau null. */
export function parseId(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** String yang sudah di-trim dengan panjang 1..max, atau null. */
export function cleanString(value: unknown, max = 255): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return s.length > 0 && s.length <= max ? s : null;
}
