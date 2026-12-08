import { describe, expect, it } from "vitest";
import { parseCorrections, parseVatPeriod, recentPeriods, vatPeriodKey } from "./vat-query";

describe("VAT periods", () => {
  it("parses months and quarters", () => {
    expect(parseVatPeriod("2026-11", false)).toEqual({ year: 2026, period: 11 });
    expect(parseVatPeriod("2026-T4", true)).toEqual({ year: 2026, period: 4 });
    expect(parseVatPeriod("2026-T4", false)).toBeNull();
    expect(parseVatPeriod("2026-13", false)).toBeNull();
    expect(parseVatPeriod("2026-T5", true)).toBeNull();
  });
  it("lists recent periods across the year", () => {
    expect(recentPeriods(new Date(2026, 1, 8), false, 3)).toEqual([{ year: 2026, period: 2 }, { year: 2026, period: 1 }, { year: 2025, period: 12 }]);
    expect(recentPeriods(new Date(2026, 1, 8), true, 2)).toEqual([{ year: 2026, period: 1 }, { year: 2025, period: 4 }]);
    expect(vatPeriodKey(2026, 3, false)).toBe("2026-03");
    expect(vatPeriodKey(2026, 3, true)).toBe("2026-T3");
  });
});

describe("parseCorrections", () => {
  it("accepts a comma and refuses bad values", () => {
    expect(parseCorrections((k) => ({ previous_credit: "1 250,50", prorata: "80" })[k])).toEqual({ values: { previous_credit: 1250.5, prorata: 80 }, invalid: [] });
    expect(parseCorrections((k) => ({ previous_credit: "-1", prorata: "101" })[k]).invalid).toEqual(["previous_credit", "prorata"]);
  });
});
