import { describe, expect, it } from "vitest";
import { creditNotePath, operationsPath, parseQty, parseStatus, readQuantities, readReturn, remaining } from "./operations-query";

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};

describe("receipts and deliveries", () => {
  it("parses statuses and paths", () => {
    expect(parseStatus("done")).toBe("done");
    expect(parseStatus("x")).toBe("todo");
    expect(operationsPath("incoming")).toBe("/inventory/receipts");
    expect(operationsPath("outgoing")).toBe("/inventory/deliveries");
  });
  it("reads quantities", () => {
    expect(parseQty("1 200,5")).toBe(1200.5);
    expect(parseQty("")).toBe(0);
    for (const bad of ["-1", "a", "1.2345"]) expect(parseQty(bad)).toBeNull();
    expect(readQuantities(form({ qty_7: "60", qty_8: "0" }), [7, 8])).toEqual({ quantities: { "7": 60 } });
    expect(readQuantities(form({ qty_7: "0" }), [7])).toEqual({ error: "empty" });
    expect(readQuantities(form({ qty_7: "x" }), [7])).toEqual({ error: "qty", move: 7 });
    // A field for a move that is not on the operation is ignored.
    expect(readQuantities(form({ qty_7: "5", qty_99: "3" }), [7])).toEqual({ quantities: { "7": 5 } });
  });
  it("computes what remains", () => {
    expect(remaining([{ move_id: 7, ordered: 100 }, { move_id: 8, ordered: 50 }], { "7": 60 })).toBe(90);
    expect(remaining([{ move_id: 7, ordered: 10 }], { "7": 12 })).toBe(0);
  });
  it("reads returned quantities and links credit notes", () => {
    const lines = [{ move_id: 7, returnable: 80 }, { move_id: 8, returnable: 0 }];
    expect(readReturn(form({ qty_7: "5" }), lines)).toEqual({ quantities: { "7": 5 } });
    expect(readReturn(form({ qty_7: "81" }), lines)).toEqual({ error: "tooMuch", move: 7 });
    expect(readReturn(form({ qty_8: "1" }), lines)).toEqual({ error: "tooMuch", move: 8 });
    expect(readReturn(form({}), lines)).toEqual({ error: "empty" });
    expect(creditNotePath({ id: 4, move_type: "out_refund" })).toBe("/invoices/4");
    expect(creditNotePath({ id: 5, move_type: "in_refund" })).toBe("/purchases/5");
  });
});
