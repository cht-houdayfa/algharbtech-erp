// Pure helpers for the sales list. No server-only code.
import { pick, type Domain } from "./invoice-query";

export const SALE_FILTERS = ["all", "quotation", "order", "toInvoice"] as const;
export type SaleFilter = (typeof SALE_FILTERS)[number];
export type SaleStatus = "quotation" | "sent" | "order" | "cancel";
export type SaleInvoiceStatus = "toInvoice" | "invoiced" | "upselling" | "no";

export const parseSaleFilter = (value: unknown): SaleFilter => pick(SALE_FILTERS, value);

/** Odoo domain for quotations and sales orders matching a filter and a search text. */
export function saleDomain(filter: SaleFilter, query: string): Domain {
  const domain: Domain = [];
  switch (filter) {
    case "quotation":
      domain.push(["state", "in", ["draft", "sent"]]);
      break;
    case "order":
      domain.push(["state", "=", "sale"]);
      break;
    case "toInvoice":
      domain.push(["state", "=", "sale"], ["invoice_status", "=", "to invoice"]);
      break;
    default:
      domain.push(["state", "!=", "cancel"]);
  }
  const q = query.trim().slice(0, 100);
  if (q) domain.push("|", "|", ["name", "ilike", q], ["partner_id.name", "ilike", q], ["client_order_ref", "ilike", q]);
  return domain;
}

export function saleStatus(state: string): SaleStatus {
  return state === "sale" ? "order" : state === "sent" ? "sent" : state === "cancel" ? "cancel" : "quotation";
}

export function saleInvoiceStatus(status: string): SaleInvoiceStatus {
  return status === "to invoice" ? "toInvoice" : status === "invoiced" ? "invoiced" : status === "upselling" ? "upselling" : "no";
}
