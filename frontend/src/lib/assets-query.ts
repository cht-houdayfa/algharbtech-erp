// Form parsing for the fixed assets register (pure, tested without Odoo).
import { parseAmount } from "./customs-query";

export const ASSET_METHODS = ["linear", "degressive"] as const;
export type AssetMethod = (typeof ASSET_METHODS)[number];

export type AssetValues = {
  name: string; category: string; acquisition: string; gross: string; years: string; method: string;
  opening: string; openingDepreciation: string;
};
export type AssetInput = {
  name: string; category_id: number; acquisition_date: string; gross: number; years: number; method: AssetMethod;
  opening_date: string | false; opening_depreciation: number;
};
export type AssetError = "name" | "category" | "acquisition" | "gross" | "years" | "method" | "opening" | "openingDepreciation";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: string) => ISO.test(v) && !Number.isNaN(Date.parse(v));

/** Declining-balance coefficient (CGI art. 10): none under 3 years. */
export function coefficient(years: number): number | null {
  if (years < 3) return null;
  if (years <= 4) return 1.5;
  if (years <= 6) return 2;
  return 3;
}

/** Yearly rate shown next to the useful life, e.g. 20 for 5 years, 40 for 5 years declining. */
export function yearlyRate(years: number, method: AssetMethod): number | null {
  if (!Number.isInteger(years) || years < 1) return null;
  const linear = 100 / years;
  const coef = method === "degressive" ? coefficient(years) : 1;
  return coef === null ? null : Math.round(linear * coef * 100) / 100;
}

export function parseYears(value: unknown): number | null {
  const text = String(value ?? "").trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const years = Number(text);
  return years >= 1 && years <= 100 ? years : null;
}

export function assetValues(form: FormData): AssetValues {
  const get = (k: string, max = 40) => String(form.get(k) ?? "").slice(0, max);
  return {
    name: get("name", 200).trim(), category: get("category"), acquisition: get("acquisition"), gross: get("gross"),
    years: get("years"), method: get("method") || "linear", opening: get("opening"), openingDepreciation: get("opening_depreciation"),
  };
}

/** An asset brought over from earlier books: value, start and the depreciation already booked at a date. */
export function parseAsset(v: AssetValues, today: string): AssetInput | { error: AssetError } {
  if (!v.name) return { error: "name" };
  const category = Number(v.category);
  if (!Number.isInteger(category) || category <= 0) return { error: "category" };
  if (!isDate(v.acquisition) || v.acquisition > today) return { error: "acquisition" };
  const gross = parseAmount(v.gross);
  if (!gross) return { error: "gross" };
  const years = parseYears(v.years);
  if (years === null) return { error: "years" };
  if (!(ASSET_METHODS as readonly string[]).includes(v.method)) return { error: "method" };
  const method = v.method as AssetMethod;
  if (method === "degressive" && coefficient(years) === null) return { error: "method" };
  let opening: string | false = false;
  let openingDepreciation = 0;
  if (v.opening) {
    if (!isDate(v.opening) || v.opening < v.acquisition) return { error: "opening" };
    opening = v.opening;
    const amount = parseAmount(v.openingDepreciation);
    if (amount === null || amount > gross) return { error: "openingDepreciation" };
    openingDepreciation = amount;
  }
  return {
    name: v.name, category_id: category, acquisition_date: v.acquisition, gross, years, method,
    opening_date: opening, opening_depreciation: openingDepreciation,
  };
}

/** A disposal: date (not in the future) and the sale price (0 for scrapping). */
export function parseDisposal(date: string, price: string, today: string): { date: string; price: number } | { error: "date" | "price" } {
  if (!isDate(date) || date > today) return { error: "date" };
  const amount = parseAmount(price);
  if (amount === null) return { error: "price" };
  return { date, price: amount };
}
