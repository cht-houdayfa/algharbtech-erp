import { describe, expect, it } from "vitest";
import { creditNotePath, fefo, operationsPath, parseQty, parseStatus, readLots, readQuantities, readReturn, readReturnLots, remaining, serialEntries } from "./operations-query";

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
    expect(operationsPath("internal")).toBe("/inventory/transfers");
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
  it("reads lots typed on tracked lines", () => {
    const raw = JSON.stringify({ "7": [{ name: " L1 ", qty: "30", expiry: "2027-02-01" }, { name: "", qty: 0 }], "8": [{ lot_id: 4, qty: 2 }], "9": [{ lot_id: 1, qty: 1 }] });
    expect(readLots(raw, [7, 8])).toEqual({ lots: { "7": [{ name: "L1", qty: 30, expiry: "2027-02-01" }], "8": [{ lot_id: 4, qty: 2 }] } });
    expect(readLots(JSON.stringify({ "7": [{ name: "", qty: 1 }] }), [7])).toEqual({ error: "lot", move: 7 });
    expect(readLots(JSON.stringify({ "7": [{ name: "L", qty: 1, expiry: "01/02/2027" }] }), [7])).toEqual({ error: "expiry", move: 7 });
    expect(readLots(JSON.stringify({ "7": [{ name: "L", qty: "-1" }] }), [7])).toEqual({ error: "qty", move: 7 });
    expect(readLots("not json", [7])).toEqual({ lots: {} });
  });
  it("splits serial numbers and picks lots first to expire", () => {
    expect(serialEntries("SN-1\nSN-2, SN-1\n\n", "")).toEqual([{ name: "SN-1", qty: 1, expiry: "" }, { name: "SN-2", qty: 1, expiry: "" }]);
    expect(fefo([{ lot_id: 1, qty: 5, expired: true }, { lot_id: 2, qty: 5 }, { lot_id: 3, qty: 30 }], 8)).toEqual({ 2: 5, 3: 3 });
  });
  it("reads lots to return", () => {
    const f = form({ lotlines: "7:4:5,7:5:3", lot_7_4: "2", lot_7_5: "0" });
    expect(readReturnLots(f)).toEqual({ lots: { "7": { "4": 2 } } });
    expect(readReturnLots(form({ lotlines: "7:4:5", lot_7_4: "6" }))).toEqual({ error: "tooMuch", move: 7 });
  });
});
