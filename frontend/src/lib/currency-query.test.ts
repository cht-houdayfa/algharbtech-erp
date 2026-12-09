import { describe, expect, it } from "vitest";
import { parseCurrencyCode, parseRate, parseRateDay, toMAD } from "./currency-query";

describe("exchange rate forms", () => {
  it("reads rates with a comma or a point", () => {
    expect(parseRate("10,7542")).toBe(10.7542);
    expect(parseRate(" 0.0602 ")).toBe(0.0602);
    expect(parseRate("1 234,5")).toBe(1234.5);
    for (const bad of ["", "abc", "0", "-3", "1e3", "1000000", "1.1234567"]) expect(parseRate(bad)).toBeNull();
  });
  it("accepts past days only", () => {
    expect(parseRateDay("", "2026-12-09")).toBe("");
    expect(parseRateDay("2026-12-08", "2026-12-09")).toBe("2026-12-08");
    expect(parseRateDay("2026-12-10", "2026-12-09")).toBeNull();
    expect(parseRateDay("09/12/2026", "2026-12-09")).toBeNull();
  });
  it("reads currency codes and converts", () => {
    expect(parseCurrencyCode("eur")).toBe("EUR");
    expect(parseCurrencyCode("EURO")).toBeNull();
    expect(toMAD(1200, 10.7542)).toBe(12905.04);
  });
});
