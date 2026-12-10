import { describe, expect, it } from "vitest";
import { readReplenishLines } from "./replenish-query";

describe("replenishment", () => {
  it("reads the chosen rows", () => {
    const raw = JSON.stringify([
      { id: 3, selected: true, qty: "120", supplierId: "9" },
      { id: 4, selected: false, qty: "", supplierId: "" },
      { id: 5, selected: true, qty: "12,5", supplierId: 7 },
    ]);
    expect(readReplenishLines(raw)).toEqual({ lines: [{ id: 3, qty: 120, supplier_id: 9 }, { id: 5, qty: 12.5, supplier_id: 7 }] });
  });
  it("refuses missing quantities and suppliers", () => {
    expect(readReplenishLines(JSON.stringify([{ id: 3, selected: true, qty: "0", supplierId: 9 }]))).toEqual({ error: "qty" });
    expect(readReplenishLines(JSON.stringify([{ id: 3, selected: true, qty: "5", supplierId: "" }]))).toEqual({ error: "supplier" });
    expect(readReplenishLines(JSON.stringify([{ id: 3, selected: false, qty: "5", supplierId: 9 }]))).toEqual({ error: "empty" });
    expect(readReplenishLines("oops")).toEqual({ error: "empty" });
  });
});
