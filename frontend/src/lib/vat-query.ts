// Pure helpers for the VAT screens.

export const PAYMENT_MODES = ["transfer", "check", "cash", "bill", "direct_debit", "compensation", "other"] as const;

/** "2026-11" or "2026-T4" from the URL / a form; null when it is not a period. */
export function parseVatPeriod(value: unknown, quarterly: boolean): { year: number; period: number } | null {
  const m = typeof value === "string" ? /^(\d{4})-(T?)(\d{1,2})$/.exec(value.trim()) : null;
  if (!m || (m[2] === "T") !== quarterly) return null;
  const year = Number(m[1]), period = Number(m[3]);
  if (year < 2000 || year > 2100 || period < 1 || period > (quarterly ? 4 : 12)) return null;
  return { year, period };
}

export function vatPeriodKey(year: number, period: number, quarterly: boolean) {
  return quarterly ? `${year}-T${period}` : `${year}-${String(period).padStart(2, "0")}`;
}

/** The last periods (most recent first), for the period picker: 12 months or 8 quarters. */
export function recentPeriods(today: Date, quarterly: boolean, count = quarterly ? 8 : 12) {
  const out: { year: number; period: number }[] = [];
  let year = today.getFullYear();
  let period = quarterly ? Math.floor(today.getMonth() / 3) + 1 : today.getMonth() + 1;
  for (let i = 0; i < count; i++) {
    out.push({ year, period });
    period -= 1;
    if (period === 0) { year -= 1; period = quarterly ? 4 : 12; }
  }
  return out;
}

/** Reads the corrections form: previous credit (≥ 0, comma accepted) and prorata (integer 0–100). */
export function parseCorrections(get: (k: string) => unknown) {
  const invalid: string[] = [];
  const raw = String(get("previous_credit") ?? "").replace(/\s/g, "").replace(",", ".");
  const previous = raw === "" ? 0 : Number(raw);
  if (!Number.isFinite(previous) || previous < 0) invalid.push("previous_credit");
  const prorata = Number(String(get("prorata") ?? "").trim());
  if (!Number.isInteger(prorata) || prorata < 0 || prorata > 100) invalid.push("prorata");
  return { values: { previous_credit: previous, prorata }, invalid };
}
