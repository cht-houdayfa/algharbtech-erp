// Form parsing for the payment delays screens (pure, tested without Odoo).

/** "2026-3" -> { year: 2026, quarter: 3 } */
export function parseQuarter(value: unknown): { year: number; quarter: number } | null {
  const m = /^(\d{4})-([1-4])$/.exec(String(value ?? "").trim());
  return m ? { year: Number(m[1]), quarter: Number(m[2]) } : null;
}

/** Policy rate typed as a percentage: "2,25" or "2.25" -> 2.25; between 0 and 20 excluded. */
export function parseRate(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/\s|%/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const rate = Number(text);
  return rate > 0 && rate < 20 ? rate : null;
}

/** Filing date: ISO day, not in the future (Odoo also checks it is after the quarter). */
export function parseFiledDate(value: unknown, today: string): string | null {
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) return null;
  return text <= today ? text : null;
}
