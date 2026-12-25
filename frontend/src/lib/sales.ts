import "server-only";
import type { Locale } from "@/i18n/config";
import { invoiceStatus, type InvoiceStatus } from "./invoice-query";
import { PAGE_SIZE } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";
import {
  saleDomain, saleInvoiceStatus, saleStatus, type SaleFilter, type SaleInvoiceStatus, type SaleStatus,
} from "./sale-query";

export type SaleRow = {
  id: number; number: string; customer: string; date: string | null; total: number;
  /** Currency of the amounts: MAD, or the foreign currency of an export or import order. */
  currency: string;
  status: SaleStatus; invoiceStatus: SaleInvoiceStatus;
};
export type SaleList = { source: "odoo" | "demo"; rows: SaleRow[]; total: number };
export type SaleLine = { kind: "product" | "section" | "note"; name: string; qty: number; price: number; taxes: string; subtotal: number };
export type SaleInvoice = { id: number; number: string; total: number; status: InvoiceStatus };
export type DeliveryLine = { product: string; qty: number; done: number; available: number; uom: string };
export type Delivery = { id: number; name: string; state: string; date: string | false; lines: DeliveryLine[] };
export type SaleDetail = SaleRow & {
  source: "odoo" | "demo"; ice: string | null; validity: string | null; ref: string | null;
  untaxed: number; tax: number; lines: SaleLine[]; invoices: SaleInvoice[]; deliveries: Delivery[];
};

/** Deliveries come from the algharb_sale_stock_ma bridge; without the stock app installed there are none. */
async function deliveries(key: string, id: number, locale: Locale): Promise<Delivery[]> {
  try {
    return await odoo<Delivery[]>(key, "sale.order", "algharb_deliveries", { ids: [id] }, locale);
  } catch {
    return [];
  }
}

type Many2one = [number, string] | false;
type Order = {
  id: number; name: string; partner_id: Many2one; date_order: string | false; amount_total: number; currency_id?: Many2one;
  state: string; invoice_status: string;
};
type OrderDetail = Order & {
  amount_untaxed: number; amount_tax: number; validity_date: string | false; client_order_ref: string | false; invoice_ids: number[];
};
type OrderLine = { name: string; product_uom_qty: number; price_unit: number; price_subtotal: number; tax_ids: number[]; display_type: string | false };
type Move = {
  id: number; name: string | false; amount_total: number; state: string; payment_state: string; invoice_date_due: string | false;
};

const LIST_FIELDS = ["name", "partner_id", "date_order", "amount_total", "state", "invoice_status", "currency_id"];
const iso = (d: Date) => d.toISOString().slice(0, 10);

function row(o: Order): SaleRow {
  return {
    id: o.id, number: o.name, customer: o.partner_id ? o.partner_id[1] : "—",
    date: o.date_order ? o.date_order.slice(0, 10) : null, total: o.amount_total, currency: o.currency_id ? o.currency_id[1] : "MAD",
    status: saleStatus(o.state), invoiceStatus: saleInvoiceStatus(o.invoice_status),
  };
}

export async function listOrders(locale: Locale, key: string | null, filter: SaleFilter, query: string, page: number): Promise<SaleList> {
  if (!odooConfigured() || !key) return demoList(filter, query, page);
  const domain = saleDomain(filter, query);
  const [rows, total] = await Promise.all([
    odoo<Order[]>(key, "sale.order", "search_read", {
      domain, fields: LIST_FIELDS, order: "date_order desc, id desc", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
    }, locale),
    odoo<number>(key, "sale.order", "search_count", { domain }),
  ]);
  return { source: "odoo", rows: rows.map(row), total };
}

export async function getOrder(locale: Locale, key: string | null, id: number, now = new Date()): Promise<SaleDetail | null> {
  if (!odooConfigured() || !key) return demoDetail(id);
  const [order] = await odoo<OrderDetail[]>(key, "sale.order", "search_read", {
    domain: [["id", "=", id]],
    fields: [...LIST_FIELDS, "amount_untaxed", "amount_tax", "validity_date", "client_order_ref", "invoice_ids"],
    limit: 1,
  }, locale);
  if (!order) return null;
  const [lines, partner, moves, shipped] = await Promise.all([
    odoo<OrderLine[]>(key, "sale.order.line", "search_read", {
      domain: [["order_id", "=", id]],
      fields: ["name", "product_uom_qty", "price_unit", "price_subtotal", "tax_ids", "display_type"],
      order: "sequence, id",
    }, locale),
    order.partner_id
      ? odoo<{ ma_ice: string | false }[]>(key, "res.partner", "read", { ids: [order.partner_id[0]], fields: ["ma_ice"] })
      : Promise.resolve([]),
    order.invoice_ids.length
      ? odoo<Move[]>(key, "account.move", "read", {
        ids: order.invoice_ids, fields: ["name", "amount_total", "state", "payment_state", "invoice_date_due", "move_type"],
      })
      : Promise.resolve([]),
    order.state === "sale" ? deliveries(key, id, locale) : Promise.resolve([]),
  ]);
  const taxIds = [...new Set(lines.flatMap((l) => l.tax_ids))];
  const taxes = taxIds.length
    ? await odoo<{ id: number; name: string; amount: number; amount_type: string }[]>(
      key, "account.tax", "read", { ids: taxIds, fields: ["name", "amount", "amount_type"] }, locale)
    : [];
  const taxName = new Map(taxes.map((t) => [t.id, t.amount_type === "percent" ? `${t.amount}%` : t.name]));
  const today = iso(now);
  return {
    ...row(order), source: "odoo", ice: partner[0]?.ma_ice || null,
    validity: order.validity_date || null, ref: order.client_order_ref || null,
    untaxed: order.amount_untaxed, tax: order.amount_tax,
    lines: lines.map((l) => ({
      kind: l.display_type === "line_section" ? "section" : l.display_type === "line_note" ? "note" : "product",
      name: l.name, qty: l.product_uom_qty, price: l.price_unit, subtotal: l.price_subtotal,
      taxes: l.tax_ids.map((t) => taxName.get(t) ?? "").filter(Boolean).join(", "),
    })),
    invoices: moves.filter((m) => m.state !== "cancel").map((m) => ({
      id: m.id, number: m.name && m.name !== "/" ? m.name : "", total: m.amount_total, status: invoiceStatus(m, today),
    })),
    deliveries: shipped,
  };
}

// ------------------------------------------------------------------ demo data
const DEMO: (Order & { lines: [string, number, number, number][] })[] = [
  { id: 1, name: "S00007", partner_id: [1, "Souk Pro SARL"], date_order: "2026-12-06 10:00:00", amount_total: 54000,
    state: "sent", invoice_status: "no", lines: [["Paramétrage ERP (jours)", 10, 4500, 0.2]] },
  { id: 2, name: "S00006", partner_id: [2, "Oasis Agro SA"], date_order: "2026-12-03 09:00:00", amount_total: 126000,
    state: "sale", invoice_status: "to invoice", lines: [["Licence ERP annuelle", 1, 105000, 0.2]] },
  { id: 3, name: "S00005", partner_id: [3, "Atlas Logistique"], date_order: "2026-11-20 15:00:00", amount_total: 18240,
    state: "sale", invoice_status: "invoiced", lines: [["Paramétrage paie", 4, 3800, 0.2]] },
  { id: 4, name: "S00004", partner_id: [4, "Riad Fès Hôtel"], date_order: "2026-11-18 11:00:00", amount_total: 9350,
    state: "draft", invoice_status: "no", lines: [["Formation (jours)", 2, 4250, 0.1]] },
];

function demoList(filter: SaleFilter, query: string, page: number): SaleList {
  const q = query.trim().toLowerCase();
  const rows = DEMO.map(row)
    .filter((r) => filter === "all" ? r.status !== "cancel"
      : filter === "quotation" ? r.status === "quotation" || r.status === "sent"
      : filter === "order" ? r.status === "order"
      : r.status === "order" && r.invoiceStatus === "toInvoice")
    .filter((r) => !q || `${r.number} ${r.customer}`.toLowerCase().includes(q));
  return { source: "demo", rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length };
}

function demoDetail(id: number): SaleDetail | null {
  const o = DEMO.find((d) => d.id === id);
  if (!o) return null;
  const lines = o.lines.map(([name, qty, price, vat]) => ({
    kind: "product" as const, name, qty, price, subtotal: qty * price, taxes: `${vat * 100}%`,
  }));
  const untaxed = lines.reduce((s, l) => s + l.subtotal, 0);
  return {
    ...row(o), source: "demo", ice: "001525478000042", validity: null, ref: null,
    untaxed, tax: o.amount_total - untaxed, lines,
    invoices: o.invoice_status === "invoiced" ? [{ id: 3, number: "FAC/2026/0410", total: o.amount_total, status: "overdue" }] : [],
    deliveries: [],
  };
}
