import "server-only";
import type { Locale } from "@/i18n/config";
import { invoiceStatus, type InvoiceStatus } from "./invoice-query";
import { PAGE_SIZE } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";
import {
  poBillStatus, poDomain, poReceiptStatus, poStatus,
  type PoBillStatus, type PoFilter, type PoReceiptStatus, type PoStatus,
} from "./purchase-query";

export type PoRow = {
  id: number; number: string; supplier: string; date: string | null; total: number;
  /** Currency of the amounts: MAD, or the foreign currency of an export or import order. */
  currency: string;
  status: PoStatus; receiptStatus: PoReceiptStatus; billStatus: PoBillStatus;
};
export type PoList = { source: "odoo" | "demo"; rows: PoRow[]; total: number };
export type PoLine = {
  kind: "product" | "section" | "note"; name: string; qty: number; received: number; billed: number;
  price: number; taxes: string; subtotal: number;
};
export type PoBill = { id: number; number: string; ref: string | null; total: number; status: InvoiceStatus };
export type ReceiptLine = { product: string; qty: number; done: number; uom: string };
export type Receipt = { id: number; name: string; state: string; date: string | false; lines: ReceiptLine[] };
export type PoDetail = PoRow & {
  source: "odoo" | "demo"; ice: string | null; ref: string | null; expected: string | null;
  untaxed: number; tax: number; lines: PoLine[]; bills: PoBill[]; receipts: Receipt[];
};

type Many2one = [number, string] | false;
type Order = {
  id: number; name: string; partner_id: Many2one; date_order: string | false; amount_total: number; currency_id?: Many2one;
  state: string; invoice_status: string; receipt_status: string | false;
};
type OrderDetail = Order & {
  amount_untaxed: number; amount_tax: number; partner_ref: string | false; date_planned: string | false; invoice_ids: number[];
};
type OrderLine = {
  name: string; product_qty: number; qty_received: number; qty_invoiced: number; price_unit: number;
  price_subtotal: number; tax_ids: number[]; display_type: string | false;
};
type Move = {
  id: number; name: string | false; ref: string | false; amount_total: number; state: string; payment_state: string;
  invoice_date_due: string | false;
};

const LIST_FIELDS = ["name", "partner_id", "date_order", "amount_total", "state", "invoice_status", "receipt_status", "currency_id"];
const iso = (d: Date) => d.toISOString().slice(0, 10);

function row(o: Order): PoRow {
  return {
    id: o.id, number: o.name, supplier: o.partner_id ? o.partner_id[1] : "—",
    date: o.date_order ? o.date_order.slice(0, 10) : null, total: o.amount_total, currency: o.currency_id ? o.currency_id[1] : "MAD", status: poStatus(o.state),
    receiptStatus: o.state === "purchase" ? poReceiptStatus(o.receipt_status) : "none",
    billStatus: poBillStatus(o.invoice_status),
  };
}

export async function listPurchaseOrders(
  locale: Locale, key: string | null, filter: PoFilter, query: string, page: number,
): Promise<PoList> {
  if (!odooConfigured() || !key) return demoList(filter, query, page);
  const domain = poDomain(filter, query);
  const [rows, total] = await Promise.all([
    odoo<Order[]>(key, "purchase.order", "search_read", {
      domain, fields: LIST_FIELDS, order: "date_order desc, id desc", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
    }, locale),
    odoo<number>(key, "purchase.order", "search_count", { domain }),
  ]);
  return { source: "odoo", rows: rows.map(row), total };
}

export async function getPurchaseOrder(locale: Locale, key: string | null, id: number, now = new Date()): Promise<PoDetail | null> {
  if (!odooConfigured() || !key) return demoDetail(id);
  const [order] = await odoo<OrderDetail[]>(key, "purchase.order", "search_read", {
    domain: [["id", "=", id]],
    fields: [...LIST_FIELDS, "amount_untaxed", "amount_tax", "partner_ref", "date_planned", "invoice_ids"],
    limit: 1,
  }, locale);
  if (!order) return null;
  const [lines, partner, moves, receipts] = await Promise.all([
    odoo<OrderLine[]>(key, "purchase.order.line", "search_read", {
      domain: [["order_id", "=", id]],
      fields: ["name", "product_qty", "qty_received", "qty_invoiced", "price_unit", "price_subtotal", "tax_ids", "display_type"],
      order: "sequence, id",
    }, locale),
    order.partner_id
      ? odoo<{ ma_ice: string | false }[]>(key, "res.partner", "read", { ids: [order.partner_id[0]], fields: ["ma_ice"] })
      : Promise.resolve([]),
    order.invoice_ids.length
      ? odoo<Move[]>(key, "account.move", "read", {
        ids: order.invoice_ids, fields: ["name", "ref", "amount_total", "state", "payment_state", "invoice_date_due", "move_type"],
      })
      : Promise.resolve([]),
    order.state === "purchase"
      ? odoo<Receipt[]>(key, "purchase.order", "algharb_receipts", { ids: [id] }, locale)
      : Promise.resolve([]),
  ]);
  const taxIds = [...new Set(lines.flatMap((l) => l.tax_ids))];
  const taxes = taxIds.length
    ? await odoo<{ id: number; name: string; amount: number; amount_type: string }[]>(
      key, "account.tax", "read", { ids: taxIds, fields: ["name", "amount", "amount_type"] }, locale)
    : [];
  const taxName = new Map(taxes.map((t) => [t.id, t.amount_type === "percent" ? `${t.amount}%` : t.name]));
  const today = iso(now);
  return {
    ...row(order), source: "odoo", ice: partner[0]?.ma_ice || null, ref: order.partner_ref || null,
    expected: order.date_planned ? order.date_planned.slice(0, 10) : null,
    untaxed: order.amount_untaxed, tax: order.amount_tax,
    lines: lines.map((l) => ({
      kind: l.display_type === "line_section" ? "section" : l.display_type === "line_note" ? "note" : "product",
      name: l.name, qty: l.product_qty, received: l.qty_received, billed: l.qty_invoiced,
      price: l.price_unit, subtotal: l.price_subtotal,
      taxes: l.tax_ids.map((t) => taxName.get(t) ?? "").filter(Boolean).join(", "),
    })),
    bills: moves.filter((m) => m.state !== "cancel").map((m) => ({
      id: m.id, number: m.name && m.name !== "/" ? m.name : "", ref: m.ref || null, total: m.amount_total,
      status: invoiceStatus(m, today),
    })),
    receipts,
  };
}

// ------------------------------------------------------------------ demo data
const DEMO: (Order & { lines: [string, number, number, number][] })[] = [
  { id: 1, name: "P00004", partner_id: [1, "Atlas Fournitures SARL"], date_order: "2026-12-06 10:00:00", amount_total: 7200,
    state: "draft", invoice_status: "no", receipt_status: false, lines: [["Carton 40x30", 500, 12, 0.2]] },
  { id: 2, name: "P00003", partner_id: [2, "Maghreb Emballage"], date_order: "2026-12-02 09:00:00", amount_total: 14400,
    state: "purchase", invoice_status: "no", receipt_status: "pending", lines: [["Film étirable", 120, 100, 0.2]] },
  { id: 3, name: "P00002", partner_id: [3, "Sahara Transport"], date_order: "2026-11-25 15:00:00", amount_total: 3300,
    state: "purchase", invoice_status: "to invoice", receipt_status: "full", lines: [["Transport Casablanca", 1, 3000, 0.1]] },
];

function demoList(filter: PoFilter, query: string, page: number): PoList {
  const q = query.trim().toLowerCase();
  const rows = DEMO.map(row)
    .filter((r) => filter === "all" ? r.status !== "cancel"
      : filter === "rfq" ? ["rfq", "sent", "toApprove"].includes(r.status)
      : filter === "order" ? r.status === "order"
      : filter === "toReceive" ? r.status === "order" && (r.receiptStatus === "pending" || r.receiptStatus === "partial")
      : r.status === "order" && r.billStatus === "toBill")
    .filter((r) => !q || `${r.number} ${r.supplier}`.toLowerCase().includes(q));
  return { source: "demo", rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length };
}

function demoDetail(id: number): PoDetail | null {
  const o = DEMO.find((d) => d.id === id);
  if (!o) return null;
  const received = o.receipt_status === "full";
  const lines = o.lines.map(([name, qty, price, vat]) => ({
    kind: "product" as const, name, qty, received: received ? qty : 0, billed: 0, price, subtotal: qty * price,
    taxes: `${vat * 100}%`,
  }));
  const untaxed = lines.reduce((s, l) => s + l.subtotal, 0);
  return {
    ...row(o), source: "demo", ice: "002233445000067", ref: null, expected: null,
    untaxed, tax: o.amount_total - untaxed, lines, bills: [], receipts: [],
  };
}

export type CustomsClearance = {
  bill_id: number; bill: string; dum: string; date: string; duty: number; vat: number; total: number;
  payment_state: string; landed_cost: string | false;
};
export type CustomsOverview = { can_clear: boolean; suggested_value: number; clearances: CustomsClearance[] };

/** Customs clearances (DUM) of an import order; null when the customs module is not installed. */
export async function getCustomsOverview(locale: Locale, key: string | null, id: number): Promise<CustomsOverview | null> {
  if (!key) return null;
  try {
    return await odoo<CustomsOverview>(key, "purchase.order", "algharb_customs_overview", { ids: [id] }, locale);
  } catch {
    return null;
  }
}
