// Pure helpers for the inventory list. No server-only code.
import { pick } from "./invoice-query";

export const STOCK_FILTERS = ["all", "low", "out"] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
export type StockStatus = "ok" | "low" | "out";

export const parseStockFilter = (value: unknown): StockFilter => pick(STOCK_FILTERS, value);

/** Reads a quantity typed in a form: a finite number of zero or more, else null. */
export function parseQty(value: unknown): number | null {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
