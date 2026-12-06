import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

export type InvoiceStatus = "paid" | "sent" | "draft" | "overdue";
export type InvoiceRow = { id: number; number: string; customer: string; date: string; amount: number; status: InvoiceStatus };
export type Dashboard = {
  source: "odoo" | "demo";
  revenue: number;
  receivables: number;
  outputVat: number;
  employees: number;
  invoices: InvoiceRow[];
};

type Move = {
  id: number;
  name: string | false;
  partner_id: [number, string] | false;
  invoice_date: string | false;
  invoice_date_due: string | false;
  amount_total: number;
  amount_untaxed_signed: number;
  amount_tax_signed: number;
  amount_residual_signed: number;
  payment_state: string;
  state: string;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function invoiceStatus(m: Pick<Move, "state" | "payment_state" | "invoice_date_due">, today: string): InvoiceStatus {
  if (m.state === "draft") return "draft";
  if (m.payment_state === "paid" || m.payment_state === "in_payment") return "paid";
  if (m.invoice_date_due && m.invoice_date_due < today) return "overdue";
  return "sent";
}

const demo: Dashboard = {
  source: "demo",
  revenue: 842300,
  receivables: 193840,
  outputVat: 61250,
  employees: 37,
  invoices: [
    { id: 1, number: "FAC-2026-0412", customer: "Souk Pro SARL", date: "2026-12-04", amount: 48600, status: "sent" },
    { id: 2, number: "FAC-2026-0411", customer: "Oasis Agro SA", date: "2026-12-02", amount: 126000, status: "paid" },
    { id: 3, number: "FAC-2026-0410", customer: "Atlas Logistique", date: "2026-11-21", amount: 18240, status: "overdue" },
    { id: 4, number: "FAC-2026-0409", customer: "Riad Fès Hôtel", date: "2026-11-18", amount: 9350, status: "draft" },
  ],
};

const MOVE_FIELDS = [
  "name", "partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_untaxed_signed",
  "amount_tax_signed", "amount_residual_signed", "payment_state", "state",
];
const SALES = [["move_type", "in", ["out_invoice", "out_refund"]]];

export async function getDashboard(locale: Locale, key: string | null, now = new Date()): Promise<Dashboard> {
  if (!odooConfigured() || !key) return demo;
  const today = iso(now);
  const monthStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
  const posted = [...SALES, ["state", "=", "posted"]];

  const [recent, month, open, employees] = await Promise.all([
    odoo<Move[]>(key, "account.move", "search_read", {
      domain: [...SALES, ["state", "!=", "cancel"]], fields: MOVE_FIELDS, order: "invoice_date desc, id desc", limit: 6,
    }, locale),
    odoo<Move[]>(key, "account.move", "search_read", { domain: [...posted, ["invoice_date", ">=", monthStart]], fields: MOVE_FIELDS }, locale),
    odoo<Move[]>(key, "account.move", "search_read", { domain: [...posted, ["amount_residual", "!=", 0]], fields: MOVE_FIELDS }, locale),
    odoo<number>(key, "hr.employee", "search_count", { domain: [] }).catch(() => 0),
  ]);
  const sum = (rows: Move[], f: keyof Move) => rows.reduce((s, r) => s + Number(r[f] || 0), 0);

  return {
    source: "odoo",
    revenue: sum(month, "amount_untaxed_signed"),
    outputVat: sum(month, "amount_tax_signed"),
    receivables: sum(open, "amount_residual_signed"),
    employees,
    invoices: recent.map((m) => ({
      id: m.id,
      number: m.name && m.name !== "/" ? m.name : "—",
      customer: m.partner_id ? m.partner_id[1] : "—",
      date: m.invoice_date || today,
      amount: m.amount_total,
      status: invoiceStatus(m, today),
    })),
  };
}

/** Moroccan fiscal deadlines that follow from a given day. */
export function upcomingDeadlines(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const cnss = new Date(Date.UTC(y, m, 10));
  if (now.getUTCDate() > 10) cnss.setUTCMonth(m + 1);
  const endOfMonth = new Date(Date.UTC(y, m + 1, 0));
  return { cnss: iso(cnss), ir: iso(endOfMonth), vat: iso(endOfMonth) };
}
