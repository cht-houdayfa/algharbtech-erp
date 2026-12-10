import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";
import { PAGE_SIZE } from "./invoice-query";
import type { MrpStatus } from "./mrp-query";

// Manufacturing, served by the algharb_mrp_ma addon (Odoo's Manufacturing). No demo data: it needs Odoo.

export type ProductRef = { id: number; name: string; code: string; tracking?: "none" | "lot" | "serial" };
export type ProductionState = "draft" | "confirmed" | "progress" | "to_close" | "done" | "cancel";
export type ProductionStatus = ProductionState | "ready" | "waiting";
export type ProductionRow = {
  id: number; name: string; state: ProductionState; status: ProductionStatus; product: ProductRef;
  qty: number; produced: number; uom: string; warehouse: string; date: string | false; lots: string[]; origin: string;
};
export type AvailableLot = { lot_id: number; name: string; qty: number; expiry: string | false; expired: boolean };
export type Component = {
  move_id: number; product: ProductRef; needed: number; uom: string; consumed: number; available: number | null; short: number;
  lots: { name: string; qty: number; expiry: string | false }[]; available_lots: AvailableLot[]; unit_cost: number;
};
export type Production = ProductionRow & {
  bom: { id: number; name: string } | false; tracking: "none" | "lot" | "serial"; use_expiry: boolean;
  components: Component[]; extra_cost: number; estimated_cost: number; estimated_unit_cost: number;
  cost: number | false; unit_cost: number | false; lot_details: { name: string; expiry: string | false }[];
  related: { id: number; name: string; state: ProductionState }[]; can_produce: boolean; currency: string;
};
export type BomRow = {
  id: number; code: string; product: ProductRef; qty: number; uom: string; components: number; unit_cost: number; price: number;
};
export type Bom = BomRow & {
  lines: { id: number; product: ProductRef; qty: number; uom: string; unit_cost: number; cost: number }[];
  active: boolean; total_cost: number; productions: number; open_productions: number; can_manage: boolean; currency: string;
};

export function listProductions(locale: Locale, key: string, status: MrpStatus, query: string, page: number) {
  return odoo<{ rows: ProductionRow[]; total: number }>(key, "mrp.production", "algharb_productions", {
    status, query, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE,
  }, locale);
}

export function getProduction(locale: Locale, key: string, id: number) {
  return odoo<Production>(key, "mrp.production", "algharb_production_detail", { ids: [id] }, locale);
}

export function listBoms(locale: Locale, key: string, query = "") {
  return odoo<{ rows: BomRow[]; total: number; can_manage: boolean; currency: string }>(key, "mrp.bom", "algharb_boms", { query, limit: 200 }, locale);
}

export function getBom(locale: Locale, key: string, id: number) {
  return odoo<Bom>(key, "mrp.bom", "algharb_bom_detail", { ids: [id] }, locale);
}
