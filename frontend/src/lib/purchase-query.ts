// Pure helpers for the purchase orders list. No server-only code.
import { pick, type Domain } from "./invoice-query";

export const PO_FILTERS = ["all", "rfq", "order", "toReceive", "toBill"] as const;
export type PoFilter = (typeof PO_FILTERS)[number];
export type PoStatus = "rfq" | "sent" | "toApprove" | "order" | "cancel";
export type PoReceiptStatus = "pending" | "partial" | "full" | "none";
export type PoBillStatus = "toBill" | "billed" | "no";

export const parsePoFilter = (value: unknown): PoFilter => pick(PO_FILTERS, value);

/** Odoo domain for requests for quotation and purchase orders matching a filter and a search text. */
export function poDomain(filter: PoFilter, query: string): Domain {
  const domain: Domain = [];
  switch (filter) {
    case "rfq":
      domain.push(["state", "in", ["draft", "sent", "to approve"]]);
      break;
    case "order":
      domain.push(["state", "=", "purchase"]);
      break;
    case "toReceive":
      domain.push(["state", "=", "purchase"], ["receipt_status", "in", ["pending", "partial"]]);
      break;
    case "toBill":
      domain.push(["state", "=", "purchase"], ["invoice_status", "=", "to invoice"]);
      break;
    default:
      domain.push(["state", "!=", "cancel"]);
  }
  const q = query.trim().slice(0, 100);
  if (q) domain.push("|", "|", ["name", "ilike", q], ["partner_id.name", "ilike", q], ["partner_ref", "ilike", q]);
  return domain;
}

export function poStatus(state: string): PoStatus {
  return state === "purchase" ? "order" : state === "sent" ? "sent" : state === "to approve" ? "toApprove"
    : state === "cancel" ? "cancel" : "rfq";
}

export function poReceiptStatus(status: string | false): PoReceiptStatus {
  return status === "pending" || status === "partial" || status === "full" ? status : "none";
}

export function poBillStatus(status: string): PoBillStatus {
  return status === "to invoice" ? "toBill" : status === "invoiced" ? "billed" : "no";
}
