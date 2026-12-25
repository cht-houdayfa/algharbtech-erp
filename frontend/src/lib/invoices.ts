import "server-only";
import type { Locale } from "@/i18n/config";
import { invoiceDomain, invoiceStatus, type InvoiceStatus, MOVE_TYPES, PAGE_SIZE, type InvoiceFilter, type MoveKind } from "./invoice-query";
import { odoo, odooConfigured } from "./odoo";

export type InvoiceListRow = {
  id: number; number: string; customer: string; date: string | null; due: string | null;
  total: number; residual: number; status: InvoiceStatus; refund: boolean;
  /** Currency of the amounts above: MAD, or the foreign currency the invoice is issued in. */
  currency: string;
};
export type InvoiceList = { source: "odoo" | "demo"; rows: InvoiceListRow[]; total: number };

export type InvoiceLine = { kind: "product" | "section" | "note"; name: string; qty: number; price: number; taxes: string; subtotal: number };
export type InvoicePayment = {
  date: string; journal: string; ref: string;
  /** In the document's currency; an exchange difference (gap of a foreign document paid in dirhams) is in MAD. */
  amount: number; exchange?: boolean;
};
export type InvoiceDetail = {
  source: "odoo" | "demo";
  id: number; number: string; state: "draft" | "posted"; status: InvoiceStatus; refund: boolean;
  customer: string; ice: string | null; date: string | null; due: string | null; ref: string | null;
  untaxed: number; tax: number; total: number; residual: number;
  currency: string;
  /** For an invoice in a foreign currency: its total in dirhams, at the rate of its date. */
  totalMad: number;
  lines: InvoiceLine[]; payments: InvoicePayment[];
};
/** What can still be corrected on an invoice and what was; on a credit note, the invoice it corrects. Amounts include tax. */
export type CreditInfo = {
  can_credit: boolean; left: number; paid: number; school?: boolean;
  lines: { id: number; name: string; total: number; left: number; student?: string }[];
  credits: { id: number; name: string; date: string; total: number; residual: number; reason: string; by: string }[];
  original: { id: number; name: string } | null; reason: string; rest: "keep" | "refund" | null; by: string;
};
export type Journal = { id: number; name: string; type: "bank" | "cash" };

type Many2one = [number, string] | false;
type Move = {
  id: number; name: string | false; partner_id: Many2one; invoice_date: string | false; invoice_date_due: string | false;
  amount_total: number; amount_residual: number; payment_state: string; state: string; move_type: string;
  currency_id?: Many2one;
};
type MoveDetail = Move & {
  amount_untaxed: number; amount_tax: number; ref: string | false; amount_total_signed: number;
  invoice_payments_widget: { content?: { date: string; journal_name: string; ref: string; amount: number; is_exchange?: boolean }[] } | false;
};
type MoveLine = { name: string | false; quantity: number; price_unit: number; price_subtotal: number; tax_ids: number[]; display_type: string };

const LIST_FIELDS = ["name", "partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_residual",
  "payment_state", "state", "move_type", "currency_id"];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const label = (name: string | false) => (name && name !== "/" ? name : "");

function row(m: Move, today: string): InvoiceListRow {
  const refund = m.move_type.endsWith("_refund");
  const sign = refund ? -1 : 1;
  return {
    id: m.id, number: label(m.name), customer: m.partner_id ? m.partner_id[1] : "—",
    date: m.invoice_date || null, due: m.invoice_date_due || null,
    total: sign * m.amount_total, residual: m.state === "posted" ? sign * m.amount_residual : 0,
    status: invoiceStatus(m, today), refund, currency: m.currency_id ? m.currency_id[1] : "MAD",
  };
}

export async function listInvoices(
  locale: Locale, key: string | null, filter: InvoiceFilter, query: string, page: number,
  kind: MoveKind = "sale", now = new Date(),
): Promise<InvoiceList> {
  const today = iso(now);
  if (!odooConfigured() || !key) return demoList(filter, query, page, today, kind);
  const domain = invoiceDomain(filter, query, today, kind);
  const [rows, total] = await Promise.all([
    odoo<Move[]>(key, "account.move", "search_read", {
      domain, fields: LIST_FIELDS, order: "invoice_date desc, id desc", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
    }, locale),
    odoo<number>(key, "account.move", "search_count", { domain }),
  ]);
  return { source: "odoo", rows: rows.map((m) => row(m, today)), total };
}

export async function getInvoice(
  locale: Locale, key: string | null, id: number, kind: MoveKind = "sale", now = new Date(),
): Promise<InvoiceDetail | null> {
  const today = iso(now);
  if (!odooConfigured() || !key) return demoDetail(id, today, kind);
  const [move] = await odoo<MoveDetail[]>(key, "account.move", "search_read", {
    domain: [["id", "=", id], ["move_type", "in", MOVE_TYPES[kind]]],
    fields: [...LIST_FIELDS, "amount_untaxed", "amount_tax", "ref", "invoice_payments_widget", "amount_total_signed"],
    limit: 1,
  }, locale);
  if (!move) return null;
  const [lines, partner] = await Promise.all([
    odoo<MoveLine[]>(key, "account.move.line", "search_read", {
      domain: [["move_id", "=", id], ["display_type", "in", ["product", "line_section", "line_note"]]],
      fields: ["name", "quantity", "price_unit", "price_subtotal", "tax_ids", "display_type"],
      order: "sequence, id",
    }, locale),
    move.partner_id
      ? odoo<{ ma_ice: string | false }[]>(key, "res.partner", "read", { ids: [move.partner_id[0]], fields: ["ma_ice"] })
      : Promise.resolve([]),
  ]);
  const taxIds = [...new Set(lines.flatMap((l) => l.tax_ids))];
  const taxes = taxIds.length
    ? await odoo<{ id: number; name: string; amount: number; amount_type: string }[]>(
      key, "account.tax", "read", { ids: taxIds, fields: ["name", "amount", "amount_type"] }, locale)
    : [];
  // Chart tax names carry internal codes ("80 20%"): show the rate itself when it is a percentage.
  const taxName = new Map(taxes.map((t) => [t.id, t.amount_type === "percent" ? `${t.amount}%` : t.name]));
  const base = row(move, today);
  return {
    ...base, source: "odoo", state: move.state === "draft" ? "draft" : "posted",
    ice: partner[0]?.ma_ice || null, ref: move.ref || null,
    untaxed: move.amount_untaxed, tax: move.amount_tax, total: move.amount_total,
    totalMad: Math.abs(move.amount_total_signed),
    residual: move.state === "posted" ? move.amount_residual : 0,
    lines: lines.map((l) => ({
      kind: l.display_type === "line_section" ? "section" : l.display_type === "line_note" ? "note" : "product",
      name: l.name || "", qty: l.quantity, price: l.price_unit, subtotal: l.price_subtotal,
      taxes: l.tax_ids.map((t) => taxName.get(t) ?? "").filter(Boolean).join(", "),
    })),
    payments: (move.invoice_payments_widget ? move.invoice_payments_widget.content ?? [] : []).map((p) => ({
      date: p.date, journal: p.journal_name, ref: p.ref, amount: p.amount, exchange: Boolean(p.is_exchange),
    })),
  };
}

export const getCreditInfo = (locale: Locale, key: string, id: number) =>
  odoo<CreditInfo>(key, "account.move", "algharb_credit_info", { ids: [id] }, locale);

export async function paymentJournals(key: string | null): Promise<Journal[]> {
  if (!odooConfigured() || !key) return [{ id: 1, name: "Banque", type: "bank" }, { id: 2, name: "Caisse", type: "cash" }];
  return odoo<Journal[]>(key, "account.journal", "search_read", {
    domain: [["type", "in", ["bank", "cash"]]], fields: ["name", "type"], order: "sequence, id",
  });
}

// ------------------------------------------------------------------ demo data
const DEMO: (Move & { lines: [string, number, number, number][]; ice: string })[] = [
  { id: 1, name: "FAC/2026/0412", partner_id: [1, "Souk Pro SARL"], invoice_date: "2026-12-04", invoice_date_due: "2027-01-03",
    amount_total: 48600, amount_residual: 48600, payment_state: "not_paid", state: "posted", move_type: "out_invoice",
    ice: "001525478000042", lines: [["Audit comptable annuel", 1, 30000, 0.2], ["Formation Odoo (jours)", 3, 3500, 0.2]] },
  { id: 2, name: "FAC/2026/0411", partner_id: [2, "Oasis Agro SA"], invoice_date: "2026-12-02", invoice_date_due: "2026-12-31",
    amount_total: 126000, amount_residual: 0, payment_state: "paid", state: "posted", move_type: "out_invoice",
    ice: "002233445000071", lines: [["Licence ERP annuelle", 1, 105000, 0.2]] },
  { id: 3, name: "FAC/2026/0410", partner_id: [3, "Atlas Logistique"], invoice_date: "2026-11-01", invoice_date_due: "2026-11-30",
    amount_total: 18240, amount_residual: 18240, payment_state: "not_paid", state: "posted", move_type: "out_invoice",
    ice: "001987654000013", lines: [["Paramétrage paie", 4, 3800, 0.2]] },
  { id: 4, name: false, partner_id: [4, "Riad Fès Hôtel"], invoice_date: false, invoice_date_due: false,
    amount_total: 9350, amount_residual: 9350, payment_state: "not_paid", state: "draft", move_type: "out_invoice",
    ice: "003141592000065", lines: [["Formation (jours)", 2, 4250, 0.1]] },
  { id: 101, name: "FACF/2026/12/0007", partner_id: [11, "Maroc Bureautique SARL"], invoice_date: "2026-12-03", invoice_date_due: "2027-01-02",
    amount_total: 14400, amount_residual: 14400, payment_state: "not_paid", state: "posted", move_type: "in_invoice",
    ice: "002468135000079", lines: [["Ordinateurs portables", 2, 6000, 0.2]] },
  { id: 102, name: "FACF/2026/11/0031", partner_id: [12, "Casa Télécom"], invoice_date: "2026-11-28", invoice_date_due: "2026-11-28",
    amount_total: 1320, amount_residual: 0, payment_state: "paid", state: "posted", move_type: "in_invoice",
    ice: "001357924000058", lines: [["Abonnement internet", 1, 1100, 0.2]] },
];

function demoList(filter: InvoiceFilter, query: string, page: number, today: string, kind: MoveKind): InvoiceList {
  const q = query.trim().toLowerCase();
  const rows = DEMO.filter((m) => MOVE_TYPES[kind].includes(m.move_type)).map((m) => row(m, today))
    .filter((r) => filter === "all" || r.status === filter)
    .filter((r) => !q || `${r.number} ${r.customer}`.toLowerCase().includes(q));
  return { source: "demo", rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length };
}

function demoDetail(id: number, today: string, kind: MoveKind): InvoiceDetail | null {
  const m = DEMO.find((d) => d.id === id && MOVE_TYPES[kind].includes(d.move_type));
  if (!m) return null;
  const lines = m.lines.map(([name, qty, price, vat]) => ({
    kind: "product" as const, name, qty, price, subtotal: qty * price, taxes: vat ? `TVA ${vat * 100}%` : "Exonéré",
  }));
  const untaxed = lines.reduce((s, l) => s + l.subtotal, 0);
  const paid = m.payment_state === "paid";
  return {
    ...row(m, today), source: "demo", state: m.state === "draft" ? "draft" : "posted", ice: m.ice, ref: null,
    untaxed, tax: m.amount_total - untaxed, total: m.amount_total, totalMad: m.amount_total, residual: m.state === "posted" ? m.amount_residual : 0, lines,
    payments: paid ? [{ date: "2026-12-05", journal: "Banque", ref: "BNK1/2026/00031", amount: m.amount_total }] : [],
  };
}
