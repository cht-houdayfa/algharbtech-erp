import { describe, expect, it } from "vitest";
import { barcodeVariants, onceShown } from "./barcode";

describe("barcodeVariants", () => {
  it("treats UPC-A and its 13-digit form as one article", () => {
    expect(barcodeVariants("036000291452")).toEqual(["036000291452", "0036000291452"]);
    expect(barcodeVariants("0036000291452")).toEqual(["0036000291452", "036000291452"]);
  });
  it("leaves other codes alone", () => {
    expect(barcodeVariants("6111234567890")).toEqual(["6111234567890"]);
    expect(barcodeVariants("LOT-12")).toEqual(["LOT-12"]);
  });
});

describe("onceShown", () => {
  it("counts an article once while it stays in view, even with a missed frame", () => {
    const isNew = onceShown(900);
    expect(isNew("A", 0)).toBe(true);
    expect(isNew("A", 200)).toBe(false);
    expect(isNew(null, 400)).toBe(false);
    expect(isNew("A", 1000)).toBe(false);
    expect(isNew("A", 1800)).toBe(false);
  });
  it("counts it again after it has gone, and another one at once", () => {
    const isNew = onceShown(900);
    expect(isNew("A", 0)).toBe(true);
    expect(isNew("B", 100)).toBe(true);
    expect(isNew(null, 1200)).toBe(false);
    expect(isNew("A", 1300)).toBe(true);
  });
});
