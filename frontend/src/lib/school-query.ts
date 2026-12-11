// Private schools (pure helpers, tested without Odoo).

/** A month typed as YYYY-MM (or a full date): its first day as YYYY-MM-01, or null when invalid. */
export function monthStart(value: unknown): string | null {
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(String(value ?? "").trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

/** The first day of the month `delta` months after a YYYY-MM-01 month. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** An amount typed with a comma or a dot, at most two decimals; null when invalid. Empty is 0. */
export function parseAmount(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!text) return 0;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text);
}

/** A percentage between 0 and 100; null when invalid. Empty is 0. */
export function parsePercent(value: unknown): number | null {
  const n = parseAmount(value);
  return n === null || n > 100 ? null : n;
}

/** Massar codes: a letter and nine digits, spaces ignored, upper-cased. */
export function normalizeMassar(value: unknown): string {
  return String(value ?? "").replace(/\s/g, "").toUpperCase();
}

export function validMassar(value: unknown): boolean {
  const code = normalizeMassar(value);
  return code === "" || /^[A-Z]\d{9}$/.test(code);
}

/** Share of a class's seats taken (0 to 1, null without a capacity) and whether it is full. */
export function classFill(students: number, capacity: number): { share: number | null; full: boolean } {
  if (!capacity) return { share: null, full: false };
  return { share: Math.min(students / capacity, 1), full: students >= capacity };
}

/** Badge tone of an invoice's payment state. */
export function paymentTone(state: string): "success" | "warning" | "danger" | "neutral" {
  if (state === "paid" || state === "in_payment") return "success";
  if (state === "partial") return "warning";
  if (state === "not_paid") return "danger";
  return "neutral";
}

/** Badge tone of each end-of-year decision. */
export const DECISION_TONE = { promoted: "success", repeat: "warning", graduated: "brand", left: "neutral" } as const;
