import { describe, expect, it } from "vitest";
import { parseWarehouseCode, parseWarehouseId, readTransferLines } from "./warehouse-query";

describe("warehouses", () => {
  it("reads transfer lines", () => {
    const raw = JSON.stringify([{ productId: 4, description: "Huile", qty: "20" }, { description: "", qty: 0 }, { productId: 5, description: "Thé", qty: "0" }]);
    expect(readTransferLines(raw)).toEqual({ lines: [{ product_id: 4, qty: 20 }] });
    expect(readTransferLines(JSON.stringify([{ description: "texte libre", qty: 2 }]))).toEqual({ error: "product" });
    expect(readTransferLines(JSON.stringify([{ productId: 4, description: "x", qty: "-1" }]))).toEqual({ error: "qty" });
    expect(readTransferLines("[]")).toEqual({ error: "empty" });
    expect(readTransferLines("oops")).toEqual({ error: "empty" });
  });
  it("reads codes and ids", () => {
    expect(parseWarehouseCode(" tng ")).toBe("TNG");
    expect(parseWarehouseCode("TANGER")).toBeNull();
    expect(parseWarehouseCode("T-1")).toBeNull();
    expect(parseWarehouseId("3")).toBe(3);
    expect(parseWarehouseId("")).toBeNull();
  });
});
