// Pure helpers for the payroll declarations screens (CNSS Damancom file, annual IR 9421).

/** The AFFEBDS pre-established file from Damancom: a small text file. */
export const MAX_PREETABLI_BYTES = 2 * 1024 * 1024;

export function acceptedPreetabli(name: string, size: number) {
  return size > 0 && size <= MAX_PREETABLI_BYTES && /\.txt$/i.test(name);
}

/** Years an annual declaration can be prepared for: last year first, back five years, and the current year. */
export function declarationYears(today = new Date(), back = 5) {
  const current = today.getFullYear();
  return [current - 1, current, ...Array.from({ length: back - 1 }, (_, i) => current - 2 - i)];
}

export function parseYear(value: unknown, today = new Date()): number | null {
  const s = String(value ?? "").trim();
  if (!/^\d{4}$/.test(s)) return null;
  const year = Number(s);
  return year >= 2000 && year <= today.getFullYear() ? year : null;
}

/** "2026-11-01" → { year: 2026, month: 11 }. */
export function monthOf(isoDate: string | false) {
  const match = isoDate ? /^(\d{4})-(\d{2})/.exec(isoDate) : null;
  return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
}

/** The CNSS keeps names in capital Latin letters, without accents: the same rule as the Odoo file writer. */
export function cnssName(value: string) {
  const ascii = value.normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
  return ascii.toUpperCase().split(/\s+/).filter(Boolean).join(" ").slice(0, 60);
}

export function cleanCin(value: string) {
  return value.replace(/\s/g, "").toUpperCase().slice(0, 8);
}

export function validCin(value: string) {
  return value === "" || /^[A-Z]{1,2}\d{1,6}$/.test(value);
}
