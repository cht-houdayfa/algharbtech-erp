// Form parsing for the exchange rates screen (pure, tested without Odoo).

/** Rate in dirhams for one unit: a decimal (comma or point) between 0.0001 and 100,000. */
export function parseRate(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(text)) return null;
  const n = Number(text);
  return n >= 0.0001 && n <= 100000 ? n : null;
}

/** Day of a rate: empty means today; otherwise an ISO day not after today. */
export function parseRateDay(value: unknown, today: string): string | "" | null {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) return null;
  return text <= today ? text : null;
}

export function parseCurrencyCode(value: unknown): string | null {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/** Amount in dirhams of an amount in a currency, at a rate in dirhams per unit, rounded to the centime. */
export function toMAD(amount: number, rate: number) {
  return Math.round(amount * rate * 100) / 100;
}
