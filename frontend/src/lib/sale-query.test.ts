import { describe, expect, it } from "vitest";
import { parseSaleFilter, saleDomain, saleInvoiceStatus, saleStatus } from "./sale-query";

describe("sales list query", () => {
  it("hides cancelled orders by default", () => {
    expect(saleDomain("all", "")).toEqual([["state", "!=", "cancel"]]);
  });

  it("filters quotations, orders and orders to invoice", () => {
    expect(saleDomain("quotation", "")).toEqual([["state", "in", ["draft", "sent"]]]);
    expect(saleDomain("order", "")).toEqual([["state", "=", "sale"]]);
    expect(saleDomain("toInvoice", "")).toEqual([["state", "=", "sale"], ["invoice_status", "=", "to invoice"]]);
  });

  it("searches number, customer and customer reference", () => {
    expect(saleDomain("order", " S00012 ")).toEqual([
      ["state", "=", "sale"],
      "|", "|", ["name", "ilike", "S00012"], ["partner_id.name", "ilike", "S00012"], ["client_order_ref", "ilike", "S00012"],
    ]);
  });

  it("maps Odoo states", () => {
    expect(parseSaleFilter("toInvoice")).toBe("toInvoice");
    expect(parseSaleFilter("x")).toBe("all");
    expect(["draft", "sent", "sale", "cancel"].map(saleStatus)).toEqual(["quotation", "sent", "order", "cancel"]);
    expect(["to invoice", "invoiced", "no"].map(saleInvoiceStatus)).toEqual(["toInvoice", "invoiced", "no"]);
  });
});
