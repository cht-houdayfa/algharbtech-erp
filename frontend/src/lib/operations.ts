import "server-only";
import type { Locale } from "@/i18n/config";
import { PAGE_SIZE } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";
import type { OperationKind, OperationStatus } from "./operations-query";

// Receipts and deliveries, served by the algharb_stock_ma addon.

const MODEL = "stock.picking";

export type OperationState = "draft" | "waiting" | "confirmed" | "assigned" | "done" | "cancel";
export type OperationRow = {
  id: number; name: string; kind: OperationKind; state: OperationState; partner: string | false; origin: string | false;
  scheduled: string | false; done_at: string | false; backorder_of: { id: number; name: string } | false;
  return_of: { id: number; name: string } | false; line_count: number; warehouse: string | false; to_warehouse: string | false;
};
export type OperationList = { source: "odoo" | "demo"; rows: OperationRow[]; total: number; waiting: Record<OperationKind, number> };
export type OperationLine = {
  move_id: number; product: string; uom: string; ordered: number; done: number; available: number; tracked: boolean; returnable: number;
  tracking: Tracking; use_expiry: boolean; lots: LotLine[]; available_lots: AvailableLot[]; returnable_lots: LotLine[];
};
export type Tracking = "none" | "lot" | "serial";
export type LotLine = { lot_id: number; name: string; qty: number; expiry: string | false };
export type AvailableLot = LotLine & { expired: boolean };
export type CreditNoteRef = { id: number; name: string | false; move_type: "out_refund" | "in_refund" };
export type OperationDetail = OperationRow & {
  source: "odoo" | "demo"; can_validate: boolean; backorders: { id: number; name: string; state: OperationState }[]; lines: OperationLine[];
  returns: { id: number; name: string; state: OperationState }[]; credit_note: CreditNoteRef | false; can_credit_note: boolean; can_return: boolean;
};

export async function listOperations(locale: Locale, key: string | null, kind: OperationKind, status: OperationStatus, q: string, page: number): Promise<OperationList> {
  if (!odooConfigured() || !key) {
    const rows = DEMO_ROWS.filter((r) => r.kind === kind && (status === "all" || (status === "done") === (r.state === "done")));
    return { source: "demo", rows, total: rows.length, waiting: { incoming: 1, outgoing: 1, internal: 0 } };
  }
  const data = await odoo<Omit<OperationList, "source">>(key, MODEL, "algharb_operations", {
    kind, status, query: q.slice(0, 100), offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE,
  }, locale);
  return { source: "odoo", ...data };
}

export async function getOperation(locale: Locale, key: string | null, id: number): Promise<OperationDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id], ["picking_type_code", "in", ["incoming", "outgoing", "internal"]]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<OperationDetail, "source">>(key, MODEL, "algharb_picking_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const DEMO_ROWS: OperationRow[] = [
  { id: 1, name: "WH/IN/00007", kind: "incoming", state: "assigned", partner: "Coopérative Al Baraka", origin: "P00012",
    scheduled: "2026-12-10 09:00:00", done_at: false, backorder_of: false, return_of: false, line_count: 2, warehouse: "WH", to_warehouse: "WH" },
  { id: 2, name: "WH/OUT/00015", kind: "outgoing", state: "assigned", partner: "Hypermarché Al Amal", origin: "S00021",
    scheduled: "2026-12-11 09:00:00", done_at: false, backorder_of: false, return_of: false, line_count: 1, warehouse: "WH", to_warehouse: false },
];
const DEMO_DETAIL: OperationDetail = {
  ...DEMO_ROWS[0], source: "demo", can_validate: true, backorders: [], returns: [], credit_note: false, can_credit_note: false, can_return: false,
  lines: [
    { move_id: 1, product: "[HUI-1L] Huile d'olive extra vierge 1L", uom: "Unités", ordered: 100, done: 0, available: 140, tracked: false, returnable: 0, tracking: "none", use_expiry: false, lots: [], available_lots: [], returnable_lots: [] },
    { move_id: 2, product: "[THE-500] Thé vert Gunpowder 500g", uom: "Unités", ordered: 50, done: 0, available: 18, tracked: false, returnable: 0, tracking: "none", use_expiry: false, lots: [], available_lots: [], returnable_lots: [] },
  ],
};
