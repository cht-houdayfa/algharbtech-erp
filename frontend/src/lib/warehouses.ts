import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured, OdooError } from "./odoo";

// Warehouses of the company, served by the algharb_stock_ma addon.

export type WarehouseRow = {
  id: number; name: string; code: string; city: string; street: string;
  products: number; value: number; receipts: number; deliveries: number; transfers: number;
};
export type WarehouseList = { source: "odoo" | "demo"; rows: WarehouseRow[]; can_manage: boolean };

export async function listWarehouses(locale: Locale, key: string | null): Promise<WarehouseList> {
  if (!odooConfigured() || !key) return { source: "demo", rows: DEMO, can_manage: true };
  return { source: "odoo", ...(await odoo<Omit<WarehouseList, "source">>(key, "stock.warehouse", "algharb_warehouses", {}, locale)) };
}

/** Warehouses to choose from on forms; none when the user cannot read stock (the choice is then hidden). */
export async function warehouseOptions(locale: Locale, key: string | null): Promise<{ id: number; name: string }[]> {
  try {
    return (await listWarehouses(locale, key)).rows.map((w) => ({ id: w.id, name: w.name }));
  } catch (e) {
    if (e instanceof OdooError && (e.status === 403 || e.status === 401)) return [];
    throw e;
  }
}

const DEMO: WarehouseRow[] = [
  { id: 1, name: "Casablanca", code: "WH", city: "Casablanca", street: "", products: 4, value: 23620, receipts: 1, deliveries: 1, transfers: 0 },
];
