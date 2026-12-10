import { describe, expect, it } from "vitest";
import { classFill, monthStart, normalizeMassar, parseAmount, parsePercent, paymentTone, shiftMonth, validMassar } from "./school-query";

describe("school helpers", () => {
  it("reads months", () => {
    expect(monthStart("2026-09")).toBe("2026-09-01");
    expect(monthStart("2026-09-17")).toBe("2026-09-01");
    expect(monthStart("2026-13")).toBeNull();
    expect(monthStart("sept")).toBeNull();
    expect(shiftMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftMonth("2027-01-01", -1)).toBe("2026-12-01");
    expect(shiftMonth("2026-09-01", 10)).toBe("2027-07-01");
  });
  it("reads amounts and percentages", () => {
    expect(parseAmount("1 500,50")).toBe(1500.5);
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("-3")).toBeNull();
    expect(parsePercent("50")).toBe(50);
    expect(parsePercent("120")).toBeNull();
  });
  it("checks Massar codes", () => {
    expect(normalizeMassar(" g1345678 90")).toBe("G134567890");
    expect(validMassar("g134567890")).toBe(true);
    expect(validMassar("")).toBe(true);
    expect(validMassar("1234567890")).toBe(false);
  });
  it("fills classes and colours payment states", () => {
    expect(classFill(30, 30)).toEqual({ share: 1, full: true });
    expect(classFill(12, 0)).toEqual({ share: null, full: false });
    expect(paymentTone("partial")).toBe("warning");
    expect(paymentTone("in_payment")).toBe("success");
  });
});
