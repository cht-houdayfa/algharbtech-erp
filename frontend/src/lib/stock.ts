import "server-only";
import type { Locale } from "@/i18n/config";
import { PAGE_SIZE } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";
import type { LotFilter, LotStatus, StockFilter, StockStatus, Tracking } from "./stock-query";

// Inventory screens, served by the algharb_stock_ma addon (Odoo's own stock underneath).

export type StockRow = {
  id: number; name: string; code: string; barcode: string; uom: string; weighed?: boolean; category: string; shelf?: string; image?: number | false;
  qty: number; forecast: number; min_qty: number; price: number; cost: number; value: number; status: StockStatus;
  tracking: Tracking; use_expiry: boolean; expiry_days: number; alert_days: number;
};
export type ProductLot = { id: number; name: string; qty: number; expiry: string | false; status: LotStatus };
export type LotRow = {
  id: number; name: string; product_id: number; product: string; tracking: Tracking; qty: number; uom: string;
  expiry: string | false; alert: string | false; status: LotStatus;
};
export type LotList = { source: "odoo" | "demo"; rows: LotRow[]; total: number; totals: { count: number; expired: number; expiring: number } };
export type StockTotals = { count: number; value: number; low: number; out: number };
export type StockList = { source: "odoo" | "demo"; rows: StockRow[]; total: number; totals: StockTotals };
export type StockMove = { date: string; reference: string; kind: "in" | "out" | "inventory" | "internal"; qty: number; from: string; to: string };
export type WarehouseStock = { id: number; name: string; code: string; qty: number; forecast: number };
export type StockDetail = StockRow & { source: "odoo" | "demo"; taxes: number[]; moves: StockMove[]; lots: ProductLot[]; warehouses: WarehouseStock[] };

const MODEL = "product.product";

export async function listStock(
  locale: Locale, key: string | null, filter: StockFilter, query: string, page: number, warehouse: number | null = null,
): Promise<StockList> {
  if (!odooConfigured() || !key) return demoList(filter, query, page);
  const data = await odoo<Omit<StockList, "source">>(key, MODEL, "algharb_stock_list", {
    stock_filter: filter, query, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE, warehouse_id: warehouse ?? false,
  }, locale);
  return { source: "odoo", ...data };
}

export async function getStockProduct(locale: Locale, key: string | null, id: number): Promise<StockDetail | null> {
  if (!odooConfigured() || !key) {
    const row = DEMO.find((r) => r.id === id);
    return row ? { ...row, source: "demo", taxes: [20], lots: [], warehouses: [], moves: [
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

export async function listLots(locale: Locale, key: string | null, filter: LotFilter, query: string, page: number): Promise<LotList> {
  if (!odooConfigured() || !key) {
    const rows = DEMO_LOTS.filter((r) => filter === "all" || r.status === filter);
    return { source: "demo", rows, total: rows.length, totals: { count: DEMO_LOTS.length, expired: 1, expiring: 1 } };
  }
  const data = await odoo<Omit<LotList, "source">>(key, "stock.lot", "algharb_lots", {
    lot_filter: filter, query: query.slice(0, 100), offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE,
  }, locale);
  return { source: "odoo", ...data };
}

/** The till's categories, to suggest in the product form; none without the till. */
export async function listShelves(locale: Locale, key: string | null): Promise<string[]> {
  if (!odooConfigured() || !key) return [];
  try {
    return await odoo<string[]>(key, MODEL, "algharb_shelves", {}, locale);
  } catch {
    return []; // no till installed: the field is simply without suggestions
  }
}

// ------------------------------------------------------------------ demo data
const DEMO_LOTS: LotRow[] = [
  { id: 1, name: "L2611-07", product_id: 9, product: "[LAIT-1L] Lait UHT 1L", tracking: "lot", qty: 48, uom: "Unités",
    expiry: "2026-12-05 12:00:00", alert: "2026-11-25 12:00:00", status: "expired" },
  { id: 2, name: "L2612-02", product_id: 9, product: "[LAIT-1L] Lait UHT 1L", tracking: "lot", qty: 240, uom: "Unités",
    expiry: "2026-12-15 12:00:00", alert: "2026-12-05 12:00:00", status: "expiring" },
];
const demoRow = (id: number, name: string, code: string, qty: number, min_qty: number, cost: number, price: number): StockRow => ({
  id, name, code, barcode: "", uom: "Unités", category: "All", qty, forecast: qty, min_qty, price, cost,
  value: Math.max(qty, 0) * cost, status: qty <= 0 ? "out" : qty <= min_qty ? "low" : "ok",
  tracking: "none", use_expiry: false, expiry_days: 0, alert_days: 0,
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
