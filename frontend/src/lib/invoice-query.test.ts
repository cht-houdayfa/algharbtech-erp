import { describe, expect, it } from "vitest";
import { invoiceDomain, listHref, parseFilter, parsePage } from "./invoice-query";

const TODAY = "2026-12-07";
const BASE = [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "!=", "cancel"]];

describe("invoice list query", () => {
  it("lists every sale document except cancelled ones", () => {
    expect(invoiceDomain("all", "", TODAY)).toEqual(BASE);
  });

  it("splits open invoices into on time and overdue", () => {
    const open = [["state", "=", "posted"], ["payment_state", "not in", ["paid", "in_payment"]]];
    expect(invoiceDomain("overdue", "", TODAY)).toEqual([...BASE, ...open, ["invoice_date_due", "<", TODAY]]);
    expect(invoiceDomain("sent", "", TODAY)).toEqual([
      ...BASE, ...open, "|", ["invoice_date_due", "=", false], ["invoice_date_due", ">=", TODAY],
    ]);
  });

  it("searches number, customer and reference", () => {
    expect(invoiceDomain("draft", "  Atlas ", TODAY)).toEqual([
      ...BASE, ["state", "=", "draft"],
      "|", "|", ["name", "ilike", "Atlas"], ["partner_id.name", "ilike", "Atlas"], ["ref", "ilike", "Atlas"],
    ]);
  });

  it("lists vendor bills and their credit notes for purchases", () => {
    expect(invoiceDomain("paid", "", TODAY, "purchase")).toEqual([
      ["move_type", "in", ["in_invoice", "in_refund"]], ["state", "!=", "cancel"],
      ["state", "=", "posted"], ["payment_state", "in", ["paid", "in_payment"]],
    ]);
  });

  it("ignores unknown filters and bad pages", () => {
    expect(parseFilter("hacked")).toBe("all");
    expect(parseFilter("paid")).toBe("paid");
    expect(parsePage("3")).toBe(3);
    expect(parsePage(["2", "5"])).toBe(2);
    for (const bad of [undefined, "0", "-1", "1.5", "x"]) expect(parsePage(bad)).toBe(1);
  });

  it("builds list links", () => {
    expect(listHref("/fr/invoices", {})).toBe("/fr/invoices");
    expect(listHref("/fr/invoices", { filter: "all", page: 1 })).toBe("/fr/invoices");
    expect(listHref("/ar/invoices", { filter: "overdue", q: "سوق", page: 2 })).toBe(
      "/ar/invoices?filter=overdue&q=%D8%B3%D9%88%D9%82&page=2",
    );
  });
});
