// Form parsing for the collection screens (pure, tested without Odoo).

export const BUCKETS = ["current", "d1_30", "d31_60", "d61_90", "d90_plus"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Ageing bracket opened on the overview (?bucket=…), or null. */
export function parseBucket(value: unknown): Bucket | null {
  return BUCKETS.find((b) => b === value) ?? null;
}

export function parseLevel(value: unknown): 1 | 2 | 3 | null {
  const n = Number(String(value ?? "").trim());
  return n === 1 || n === 2 || n === 3 ? n : null;
}

/** Promised payment date: empty clears it, otherwise an ISO day from today to four months ahead. */
export function parsePromise(value: unknown, today: string): string | "" | null {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) return null;
  const max = new Date(Date.parse(today) + 120 * 86400000).toISOString().slice(0, 10);
  return text >= today && text <= max ? text : null;
}

/** Reminder calendar: three increasing whole numbers of days, the first at least 1. */
export function parseLevelDays(values: unknown[]): [number, number, number] | null {
  if (values.length !== 3) return null;
  const days = values.map((v) => String(v ?? "").trim());
  if (!days.every((d) => /^\d{1,3}$/.test(d))) return null;
  const [a, b, c] = days.map(Number);
  return a >= 1 && b > a && c > b ? [a, b, c] : null;
}
