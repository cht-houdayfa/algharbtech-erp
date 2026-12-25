// Pure helpers for the invoice list: filters, Odoo domains and paging. No server-only code.

export const INVOICE_FILTERS = ["all", "draft", "sent", "overdue", "paid"] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];
export const PAGE_SIZE = 20;

/** Customer invoices (sale) or vendor bills (purchase), each with its credit notes. */
export type MoveKind = "sale" | "purchase";
export const MOVE_TYPES: Record<MoveKind, string[]> = {
  sale: ["out_invoice", "out_refund"],
  purchase: ["in_invoice", "in_refund"],
};

type Leaf = [string, string, unknown];
export type Domain = (Leaf | "|" | "&")[];

const PAID = ["paid", "in_payment"];

/** "corrected": settled by a credit note. "credit": a credit note with an amount still to use or give back. */
export type InvoiceStatus = "paid" | "sent" | "draft" | "overdue" | "corrected" | "credit";

export function invoiceStatus(
  m: { state: string; payment_state: string; invoice_date_due: string | false; move_type?: string }, today: string,
): InvoiceStatus {
  if (m.state === "draft") return "draft";
  if (PAID.includes(m.payment_state)) return "paid";
  if (m.payment_state === "reversed") return "corrected";
  if (m.move_type?.endsWith("_refund")) return "credit";
  if (m.invoice_date_due && m.invoice_date_due < today) return "overdue";
  return "sent";
}

/** The lines and amounts (tax included) ticked in the correction form; null when one is missing. */
export function creditLines(form: FormData): { id: number; amount: number }[] | null {
  const rows = form.getAll("line").map((v) => ({ id: Number(v), amount: Number(form.get(`amount_${v}`)) }));
  return rows.length > 0 && rows.every((r) => Number.isInteger(r.id) && r.amount > 0) ? rows : null;
}

export function parseFilter(value: unknown): InvoiceFilter {
  return pick(INVOICE_FILTERS, value);
}

/** The value if it is one of the allowed filters, else the first one ("all"). */
export function pick<T extends string>(allowed: readonly T[], value: unknown): T {
  return allowed.includes(value as T) ? (value as T) : allowed[0];
}

export function parsePage(value: unknown): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Odoo domain for invoices or bills, with their credit notes, matching a filter and a search text. */
export function invoiceDomain(filter: InvoiceFilter, query: string, today: string, kind: MoveKind = "sale"): Domain {
  const domain: Domain = [["move_type", "in", MOVE_TYPES[kind]], ["state", "!=", "cancel"]];
  // Credit notes are never late, and an invoice settled by one is no longer due.
  const open: Domain = [["move_type", "=", MOVE_TYPES[kind][0]], ["state", "=", "posted"], ["payment_state", "not in", [...PAID, "reversed"]]];
  switch (filter) {
    case "draft":
      domain.push(["state", "=", "draft"]);
      break;
    case "paid":
      domain.push(["state", "=", "posted"], ["payment_state", "in", PAID]);
      break;
    case "overdue":
      domain.push(...open, ["invoice_date_due", "<", today]);
      break;
    case "sent":
      domain.push(...open, "|", ["invoice_date_due", "=", false], ["invoice_date_due", ">=", today]);
      break;
  }
  const q = query.trim().slice(0, 100);
  if (q) domain.push("|", "|", ["name", "ilike", q], ["partner_id.name", "ilike", q], ["ref", "ilike", q]);
  return domain;
}

/** Link to the list keeping the other parameters; page 1 and the "all" filter are left out. */
export function listHref(base: string, params: { filter?: string; q?: string; page?: number }) {
  const sp = new URLSearchParams();
  if (params.filter && params.filter !== "all") sp.set("filter", params.filter);
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}
