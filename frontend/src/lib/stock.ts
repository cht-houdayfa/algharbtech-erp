import "server-only";
import type { Locale } from "@/i18n/config";
import { PAGE_SIZE } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";
import type { StockFilter, StockStatus } from "./stock-query";

// Inventory screens, served by the algharb_stock_ma addon (Odoo's own stock underneath).

export type StockRow = {
  id: number; name: string; code: string; barcode: string; uom: string; category: string;
  qty: number; forecast: number; min_qty: number; price: number; cost: number; value: number; status: StockStatus;
};
export type StockTotals = { count: number; value: number; low: number; out: number };
export type StockList = { source: "odoo" | "demo"; rows: StockRow[]; total: number; totals: StockTotals };
export type StockMove = { date: string; reference: string; kind: "in" | "out" | "inventory" | "internal"; qty: number; from: string; to: string };
export type StockDetail = StockRow & { source: "odoo" | "demo"; taxes: number[]; moves: StockMove[] };

const MODEL = "product.product";

export async function listStock(
  locale: Locale, key: string | null, filter: StockFilter, query: string, page: number,
): Promise<StockList> {
  if (!odooConfigured() || !key) return demoList(filter, query, page);
  const data = await odoo<Omit<StockList, "source">>(key, MODEL, "algharb_stock_list", {
    stock_filter: filter, query, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE,
  }, locale);
  return { source: "odoo", ...data };
}

export async function getStockProduct(locale: Locale, key: string | null, id: number): Promise<StockDetail | null> {
  if (!odooConfigured() || !key) {
    const row = DEMO.find((r) => r.id === id);
    return row ? { ...row, source: "demo", taxes: [20], moves: [
      { date: "2026-12-01 09:00:00", reference: "Quantité mise à jour", kind: "inventory", qty: row.qty, from: "Virtual Locations/Inventory adjustment", to: "WH/Stock" },
    ] } : null;
  }
  const found = await odoo<number[]>(key, MODEL, "search", {
    domain: [["id", "=", id], ["is_storable", "=", true]], limit: 1,
  });
  if (!found.length) return null;
  const detail = await odoo<Omit<StockDetail, "source">>(key, MODEL, "algharb_stock_detail", { ids: [id] }, locale);
  return { source: "odoo", ...detail };
}

// ------------------------------------------------------------------ demo data
const demoRow = (id: number, name: string, code: string, qty: number, min_qty: number, cost: number, price: number): StockRow => ({
  id, name, code, barcode: "", uom: "Unités", category: "All", qty, forecast: qty, min_qty, price, cost,
  value: Math.max(qty, 0) * cost, status: qty <= 0 ? "out" : qty <= min_qty ? "low" : "ok",
});
const DEMO: StockRow[] = [
  demoRow(1, "Huile d'olive extra vierge 1L", "HUI-1L", 140, 40, 58, 85),
  demoRow(2, "Thé vert Gunpowder 500g", "THE-500", 18, 30, 27, 42),
  demoRow(3, "Sucre en pain 2kg", "SUC-2K", 0, 50, 17.5, 24),
  demoRow(4, "Semoule fine 5kg", "SEM-5K", 260, 60, 39, 55),
];

function demoList(filter: StockFilter, query: string, page: number): StockList {
  const q = query.trim().toLowerCase();
  const all = DEMO.filter((r) => !q || `${r.name} ${r.code}`.toLowerCase().includes(q));
  const rows = all.filter((r) => filter === "all" || r.status === filter);
  return {
    source: "demo", rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length,
    totals: {
      count: all.length, value: all.reduce((s, r) => s + r.value, 0),
      low: all.filter((r) => r.status === "low").length, out: all.filter((r) => r.status === "out").length,
    },
  };
}
