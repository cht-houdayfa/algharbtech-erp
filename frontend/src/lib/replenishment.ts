import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured, OdooError } from "./odoo";

// Replenishment (algharb_purchase_ma) and stock alerts (algharb_stock_ma).

export type ReplenishRow = {
  id: number; product_id: number; product: string; code: string; warehouse_id: number; warehouse: string;
  on_hand: number; forecast: number; min: number; max: number; qty: number; uom: string;
  reason: "min" | "forecast"; supplier_id: number | false; supplier: string; price: number; currency: string;
};
export type Replenishment = { source: "odoo" | "demo"; rows: ReplenishRow[]; suppliers: { id: number; name: string }[] };
export type CreatedOrder = { id: number; name: string; supplier: string; amount: number; currency: string; lines: number };

export async function getReplenishment(locale: Locale, key: string | null, warehouse?: number): Promise<Replenishment> {
  if (!odooConfigured() || !key) return { source: "demo", ...DEMO };
  const data = await odoo<Omit<Replenishment, "source">>(key, "stock.warehouse.orderpoint", "algharb_replenishment",
    warehouse ? { warehouse_id: warehouse } : {}, locale);
  return { source: "odoo", ...data };
}

type LotAlert = { lot: string; product_id: number; product: string; qty: number; uom: string; expiry: string };
type LowAlert = { product_id: number; product: string; warehouse: string; forecast: number; min: number; uom: string };
export type StockAlerts = {
  expired: { count: number; items: LotAlert[] };
  expiring: { count: number; items: LotAlert[] };
  low: { count: number; items: LowAlert[] };
};

/** Stock alerts for the dashboard; null when the user has no inventory access (the card is then hidden). */
export async function getStockAlerts(locale: Locale, key: string | null): Promise<StockAlerts | null> {
  if (!odooConfigured() || !key) return DEMO_ALERTS;
  try {
    return await odoo<StockAlerts>(key, "stock.warehouse", "algharb_stock_alerts", { limit: 3 }, locale);
  } catch (e) {
    // 403: no stock rights; 404: stock is not installed (a school-only company, say)
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) return null;
    throw e;
  }
}

const DEMO: Omit<Replenishment, "source"> = {
  rows: [
    { id: 1, product_id: 1, product: "Huile d'olive 1L", code: "HUI-1L", warehouse_id: 1, warehouse: "Casablanca", on_hand: 12, forecast: 12, min: 50, max: 0, qty: 38, uom: "Unités", reason: "min", supplier_id: 1, supplier: "Huilerie Saïss", price: 60, currency: "MAD" },
  ],
  suppliers: [{ id: 1, name: "Huilerie Saïss" }],
};

const DEMO_ALERTS: StockAlerts = {
  expired: { count: 0, items: [] },
  expiring: { count: 0, items: [] },
  low: { count: 1, items: [{ product_id: 1, product: "Huile d'olive 1L", warehouse: "Casablanca", forecast: 12, min: 50, uom: "Unités" }] },
};
