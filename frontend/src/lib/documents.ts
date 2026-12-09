import "server-only";
import { parseCurrencyCode } from "./currency-query";
import { odoo, OdooError } from "./odoo";

// Shared by the invoice and quotation forms: lines typed in the frontend, the customer, the 2026 sale taxes.

export type Nature = "goods" | "services" | "assets";
export type LineInput = {
  description: string; qty: number; price: number; vat: number; nature?: Nature; productId?: number;
  /** Fixed asset category of a vendor bill line booked as a fixed asset. */
  assetCategory?: number;
};
export type DocumentInput = {
  customer: string; ice: string; ref: string; date: string; dueDate: string; post: boolean; lines: LineInput[];
};

const ICE = /^\d{15}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads and checks the form; returns an error key known to the dictionaries, or the input. */
export function readDocumentForm(form: FormData): { error: string } | DocumentInput {
  const customer = String(form.get("customer") ?? "").trim();
  const ice = String(form.get("ice") ?? "").trim();
  const date = String(form.get("date") ?? "");
  const dueDate = String(form.get("dueDate") ?? "");
  const ref = String(form.get("ref") ?? "").trim().slice(0, 64);
  let lines: LineInput[];
  try {
    lines = JSON.parse(String(form.get("lines") ?? "[]"));
  } catch {
    return { error: "lines" };
  }
  if (!customer) return { error: "customer" };
  if (ice && !ICE.test(ice)) return { error: "ice" };
  lines = (Array.isArray(lines) ? lines : [])
    .filter((l) => l?.description?.trim() && Number(l.qty) > 0)
    .map((l) => ({
      ...l,
      productId: Number.isInteger(l.productId) && Number(l.productId) > 0 ? l.productId : undefined,
      assetCategory: l.nature === "assets" && Number.isInteger(l.assetCategory) && Number(l.assetCategory) > 0 ? l.assetCategory : undefined,
    }));
  if (!lines.length) return { error: "lines" };
  return {
    customer, ice, ref, post: form.get("intent") === "post", lines,
    date: DATE.test(date) ? date : "", dueDate: DATE.test(dueDate) ? dueDate : "",
  };
}

/** The partner (customer or supplier) by ICE (or exact company name), created if missing.
 * country: ISO code of a customer abroad (no ICE there), set on a new partner or one without a country. */
/**
 * Currency of a document and, for a foreign currency, the partner's country (customer or supplier
 * abroad: no Moroccan ICE). MAD when nothing valid was sent.
 */
export function readForeign(form: FormData): { currency: string; country: string | null } {
  const currency = parseCurrencyCode(form.get("currency")) ?? "MAD";
  const raw = String(form.get("country") ?? "").trim().toUpperCase();
  return { currency, country: currency !== "MAD" && /^[A-Z]{2}$/.test(raw) ? raw : null };
}

/** Odoo id of an active currency, or null (inactive or unknown code). */
export async function currencyId(key: string, code: string): Promise<number | null> {
  const [id] = await odoo<number[]>(key, "res.currency", "search", { domain: [["name", "=", code]], limit: 1 });
  return id ?? null;
}

export async function customerId(key: string, customer: string, ice: string, country: string | null = null): Promise<number> {
  const found = await odoo<number[]>(key, "res.partner", "search", {
    domain: ice ? [["ma_ice", "=", ice]] : [["name", "=ilike", customer], ["is_company", "=", true]],
    limit: 1,
  });
  const countryId = country
    ? (await odoo<number[]>(key, "res.country", "search", { domain: [["code", "=", country]], limit: 1 }))[0]
    : undefined;
  if (found[0]) {
    if (countryId) {
      const [partner] = await odoo<{ country_id: [number, string] | false }[]>(key, "res.partner", "read", { ids: [found[0]], fields: ["country_id"] });
      if (!partner?.country_id) await odoo(key, "res.partner", "write", { ids: [found[0]], vals: { country_id: countryId } });
    }
    return found[0];
  }
  const [id] = await odoo<number[]>(key, "res.partner", "create", {
    vals_list: [{ name: customer, is_company: true, ...(ice ? { ma_ice: ice } : {}), ...(countryId ? { country_id: countryId } : {}) }],
  });
  return id;
}

/** Maps a VAT rate (0.2, 0.1, 0) to the company's active 2026 sale tax. */
export async function saleTaxes(key: string): Promise<(rate: number) => number> {
  const taxes = await odoo<Record<string, number>>(key, "res.company", "algharb_ma_sale_taxes", { ids: [] });
  return (rate: number) => {
    const id = taxes[String(Math.round(rate * 100))];
    if (!id) throw new OdooError(`No active sale tax for ${rate * 100}%.`);
    return id;
  };
}

/**
 * Maps a bill line (goods, services or fixed assets, rate 0.2 / 0.1 / 0) to the company's Moroccan purchase tax.
 * The nature matters: goods, services and fixed assets land on different lines of the VAT deduction statement.
 * A 0 rate means no VAT on the line.
 */
export async function purchaseTaxes(key: string): Promise<(nature: Nature, rate: number) => number[]> {
  const taxes = await odoo<Record<string, number>>(key, "res.company", "algharb_ma_purchase_taxes", { ids: [] });
  return (nature: Nature, rate: number) => {
    if (!rate) return [];
    const kind = nature === "services" || nature === "assets" ? nature : "goods";
    const id = taxes[`${kind}_${Math.round(rate * 100)}`];
    if (!id) throw new OdooError(`No active purchase tax for ${nature} at ${rate * 100}%.`);
    return [id];
  };
}
