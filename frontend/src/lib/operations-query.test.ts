import { describe, expect, it } from "vitest";
import { operationsPath, parseQty, parseStatus, readQuantities, remaining } from "./operations-query";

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
});
