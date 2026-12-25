import { describe, expect, it } from "vitest";
import { creditLines, invoiceDomain, invoiceStatus, listHref, parseFilter, parsePage } from "./invoice-query";

const TODAY = "2026-12-07";
const BASE = [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "!=", "cancel"]];

describe("invoice list query", () => {
  it("lists every sale document except cancelled ones", () => {
    expect(invoiceDomain("all", "", TODAY)).toEqual(BASE);
  });

  it("splits open invoices into on time and overdue, without credit notes nor corrected invoices", () => {
    const open = [["move_type", "=", "out_invoice"], ["state", "=", "posted"], ["payment_state", "not in", ["paid", "in_payment", "reversed"]]];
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

  it("gives each document its status", () => {
    const status = (payment_state: string, move_type = "out_invoice", state = "posted") =>
      invoiceStatus({ state, payment_state, move_type, invoice_date_due: "2026-12-01" }, TODAY);
    expect(status("not_paid", "out_invoice", "draft")).toBe("draft");
    expect(status("paid")).toBe("paid");
    expect(status("partial")).toBe("overdue");
    expect(status("reversed")).toBe("corrected");
    expect(status("not_paid", "out_refund")).toBe("credit");
    expect(status("paid", "out_refund")).toBe("paid");
  });

  it("reads the lines chosen for a correction", () => {
    const form = new FormData();
    for (const [k, v] of [["line", "4"], ["amount_4", "120.50"], ["line", "7"], ["amount_7", "80"], ["amount_9", "5"]]) form.append(k, v);
    expect(creditLines(form)).toEqual([{ id: 4, amount: 120.5 }, { id: 7, amount: 80 }]);
    form.set("amount_7", "0");
    expect(creditLines(form)).toBeNull();
    expect(creditLines(new FormData())).toBeNull();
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
