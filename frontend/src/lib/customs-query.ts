// Form parsing for the customs clearance (DUM) of an import order (pure, tested without Odoo).

export const IMPORT_VAT_RATES = [20, 10, 0] as const;

export type CustomsValues = { dum: string; date: string; value: string; duty: string; fees: string; vat: string };
export type CustomsInput = { dum: string; date: string; value: number; duty: number; fees: number; vatRate: number };
export type CustomsError = "dum" | "date" | "value" | "duty" | "fees" | "vat" | "empty";

/** An amount in dirhams typed with a comma or a point and optional spaces; empty is 0. Null if invalid. */
export function parseAmount(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(/[\s  ]/g, "").replace(",", ".");
  if (!text) return 0;
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) return null;
  return Number(text);
}

export function customsValues(form: FormData): CustomsValues {
  const get = (k: string) => String(form.get(k) ?? "").slice(0, 40);
  return { dum: get("dum").trim(), date: get("date"), value: get("value"), duty: get("duty"), fees: get("fees"), vat: get("vat") };
}

export function parseCustoms(v: CustomsValues, today: string): CustomsInput | { error: CustomsError } {
  if (!v.dum || v.dum.length > 32) return { error: "dum" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || Number.isNaN(Date.parse(v.date)) || v.date > today) return { error: "date" };
  const value = parseAmount(v.value);
  if (!value) return { error: "value" };
  const duty = parseAmount(v.duty);
  if (duty === null) return { error: "duty" };
  const fees = parseAmount(v.fees);
  if (fees === null) return { error: "fees" };
  const vatRate = Number(v.vat);
  if (!(IMPORT_VAT_RATES as readonly number[]).includes(vatRate) || v.vat.trim() === "") return { error: "vat" };
  if (!duty && !fees && !vatRate) return { error: "empty" };
  return { dum: v.dum, date: v.date, value, duty, fees, vatRate };
}

/** Import VAT on (customs value + duty), as the bill to customs will carry it. */
export function importVat(value: number, duty: number, rate: number) {
  return Math.round((value + duty) * rate) / 100;
}
