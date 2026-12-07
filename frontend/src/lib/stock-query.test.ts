import { describe, expect, it } from "vitest";
import { parseQty, parseStockFilter } from "./stock-query";

describe("inventory query", () => {
  it("keeps known filters only", () => {
    expect(parseStockFilter("low")).toBe("low");
    expect(parseStockFilter("x")).toBe("all");
  });

  it("reads quantities typed with a comma or a dot", () => {
    expect(parseQty("12,5")).toBe(12.5);
    expect(parseQty("0")).toBe(0);
    expect(parseQty("")).toBeNull();
    expect(parseQty("-3")).toBeNull();
    expect(parseQty("abc")).toBeNull();
  });
});
