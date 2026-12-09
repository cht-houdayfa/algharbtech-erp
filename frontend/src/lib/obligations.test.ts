import { describe, expect, it } from "vitest";
import { buildObligations, type ObligationInputs } from "./obligations";

const none: ObligationInputs = { vat: null, cnss: null, payroll: null, isReturn: null, ir9421: null };

describe("dashboard obligations", () => {
  it("shows the payment delays declaration of the last quarter", () => {
    const row = { id: 5, year: 2026, quarter: 3, state: "computed", total_fine: 744, declaration_required: true };
    expect(buildObligations({ ...none, paymentDelays: [] }, "2026-10-12")).toEqual([
      { key: "paymentDelays", due: "2026-10-31", status: "todo", amount: undefined, href: "/payment-delays", period: "2026-Q3" },
    ]);
    expect(buildObligations({ ...none, paymentDelays: [row] }, "2026-12-09")[0]).toMatchObject(
      { key: "paymentDelays", status: "overdue", amount: 744, href: "/payment-delays/5" });
    expect(buildObligations({ ...none, paymentDelays: [{ ...row, state: "filed" }] }, "2026-12-09")).toEqual([]);
    expect(buildObligations({ ...none, paymentDelays: [{ ...row, declaration_required: false }] }, "2026-12-09")).toEqual([]);
    expect(buildObligations({ ...none, paymentDelays: [] }, "2027-01-20")[0]).toMatchObject({ due: "2027-01-31", period: "2026-Q4" });
  });

  it("leaves out what the user cannot read", () => {
    expect(buildObligations(none, "2026-12-09")).toEqual([]);
  });

  it("builds the month's items with their status, overdue first", () => {
    const items = buildObligations({
      vat: { periodicity: "monthly", suggested: { year: 2026, period: 11, id: 4 }, returns: [{ id: 4, state: "computed", deadline: "2026-12-31", due: 2200 }] },
      cnss: [{ month: "2026-11-01", state: "generated", id: 7 }, { month: "2026-10-01", state: "loaded", id: 6 }],
      payroll: { counts: { draft: 1, done: 2, to_create: 0 }, totalIr: 634.87 },
      isReturn: { id: 3, instalments: [{ date_due: "2026-03-31", amount: 100 }, { date_due: "2026-12-31", amount: 2274.53 }] },
      ir9421: [],
    }, "2026-12-11");
    expect(items.map((i) => [i.key, i.status, i.due, i.href])).toEqual([
      ["vat", "todo", "2026-12-31", "/vat/4"],
      ["payroll", "todo", "2026-12-31", "/payroll?period=2026-11"],
      ["isInstalment", "upcoming", "2026-12-31", "/corporate-tax/3"],
      ["cnss", "done", "2026-12-10", "/payroll/cnss/7"],
    ]);
    expect(items.find((i) => i.key === "vat")?.amount).toBe(2200);
  });

  it("flags a missed CNSS declaration and computes deadlines without a return", () => {
    const items = buildObligations({
      ...none,
      vat: { periodicity: "quarterly", suggested: { year: 2026, period: 4, id: false }, returns: [] },
      cnss: [],
    }, "2027-01-12");
    expect(items.map((i) => [i.key, i.status, i.due, i.period])).toEqual([
      ["cnss", "overdue", "2027-01-10", "2026-12"],
      ["vat", "todo", "2027-01-31", "2026-Q4"],
    ]);
  });

  it("shows the annual salaries declaration in January and February", () => {
    const jan = buildObligations({ ...none, ir9421: [{ year: 2026, state: "computed", id: 2 }] }, "2027-01-15");
    expect(jan).toEqual([{ key: "ir9421", due: "2027-02-28", status: "todo", href: "/payroll/ir/2", period: "2026" }]);
    expect(buildObligations({ ...none, ir9421: [] }, "2027-03-02")[0].status).toBe("overdue");
    expect(buildObligations({ ...none, ir9421: [{ year: 2026, state: "generated", id: 2 }] }, "2027-03-02")).toEqual([]);
    expect(buildObligations({ ...none, ir9421: [] }, "2027-06-02")).toEqual([]);
  });
});
