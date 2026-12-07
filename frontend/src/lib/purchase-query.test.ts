import { describe, expect, it } from "vitest";
import { parsePoFilter, poBillStatus, poDomain, poReceiptStatus, poStatus } from "./purchase-query";

describe("purchase orders list query", () => {
  it("hides cancelled orders by default", () => {
    expect(poDomain("all", "")).toEqual([["state", "!=", "cancel"]]);
  });

  it("filters requests for quotation, orders, orders to receive and to bill", () => {
    expect(poDomain("rfq", "")).toEqual([["state", "in", ["draft", "sent", "to approve"]]]);
    expect(poDomain("order", "")).toEqual([["state", "=", "purchase"]]);
    expect(poDomain("toReceive", "")).toEqual([["state", "=", "purchase"], ["receipt_status", "in", ["pending", "partial"]]]);
    expect(poDomain("toBill", "")).toEqual([["state", "=", "purchase"], ["invoice_status", "=", "to invoice"]]);
  });

  it("searches number, supplier and supplier reference", () => {
    expect(poDomain("all", " P00003 ")).toEqual([
      ["state", "!=", "cancel"],
      "|", "|", ["name", "ilike", "P00003"], ["partner_id.name", "ilike", "P00003"], ["partner_ref", "ilike", "P00003"],
    ]);
  });

  it("maps Odoo states", () => {
    expect(parsePoFilter("toBill")).toBe("toBill");
    expect(parsePoFilter("x")).toBe("all");
    expect(["draft", "sent", "to approve", "purchase", "cancel"].map(poStatus)).toEqual(["rfq", "sent", "toApprove", "order", "cancel"]);
    expect((["pending", "partial", "full", false] as (string | false)[]).map(poReceiptStatus)).toEqual(["pending", "partial", "full", "none"]);
    expect(["to invoice", "invoiced", "no"].map(poBillStatus)).toEqual(["toBill", "billed", "no"]);
  });
});
