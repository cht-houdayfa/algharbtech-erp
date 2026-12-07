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
  const open: Domain = [["state", "=", "posted"], ["payment_state", "not in", PAID]];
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
