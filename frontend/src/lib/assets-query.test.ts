import { describe, expect, it } from "vitest";
import { coefficient, parseAsset, parseDisposal, parseYears, yearlyRate, type AssetValues } from "./assets-query";

const base: AssetValues = {
  name: "Camion Isuzu", category: "6", acquisition: "2024-01-10", gross: "300 000", years: "5", method: "linear",
  opening: "2025-12-31", openingDepreciation: "120000",
};

describe("fixed assets form", () => {
  it("knows the declining-balance coefficients", () => {
    expect([2, 3, 4, 5, 6, 7, 10].map(coefficient)).toEqual([null, 1.5, 1.5, 2, 2, 3, 3]);
    expect(yearlyRate(5, "linear")).toBe(20);
    expect(yearlyRate(5, "degressive")).toBe(40);
    expect(yearlyRate(10, "degressive")).toBe(30);
    expect(yearlyRate(2, "degressive")).toBeNull();
  });
  it("reads the useful life", () => {
    expect(parseYears("5")).toBe(5);
    for (const bad of ["0", "101", "2.5", "", "x"]) expect(parseYears(bad)).toBeNull();
  });
  it("parses an asset brought over from earlier books", () => {
    expect(parseAsset(base, "2026-12-09")).toEqual({
      name: "Camion Isuzu", category_id: 6, acquisition_date: "2024-01-10", gross: 300000, years: 5, method: "linear",
      opening_date: "2025-12-31", opening_depreciation: 120000,
    });
    expect(parseAsset({ ...base, opening: "", openingDepreciation: "" }, "2026-12-09")).toMatchObject({ opening_date: false, opening_depreciation: 0 });
  });
  it("refuses bad input", () => {
    const today = "2026-12-09";
    expect(parseAsset({ ...base, name: "" }, today)).toEqual({ error: "name" });
    expect(parseAsset({ ...base, category: "" }, today)).toEqual({ error: "category" });
    expect(parseAsset({ ...base, acquisition: "2027-01-01" }, today)).toEqual({ error: "acquisition" });
    expect(parseAsset({ ...base, gross: "0" }, today)).toEqual({ error: "gross" });
    expect(parseAsset({ ...base, years: "0" }, today)).toEqual({ error: "years" });
    expect(parseAsset({ ...base, years: "2", method: "degressive" }, today)).toEqual({ error: "method" });
    expect(parseAsset({ ...base, opening: "2023-12-31" }, today)).toEqual({ error: "opening" });
    expect(parseAsset({ ...base, openingDepreciation: "400000" }, today)).toEqual({ error: "openingDepreciation" });
  });
  it("parses a disposal", () => {
    expect(parseDisposal("2026-12-01", "190 000", "2026-12-09")).toEqual({ date: "2026-12-01", price: 190000 });
    expect(parseDisposal("2026-12-01", "", "2026-12-09")).toEqual({ date: "2026-12-01", price: 0 });
    expect(parseDisposal("2026-12-10", "0", "2026-12-09")).toEqual({ error: "date" });
    expect(parseDisposal("2026-12-01", "-5", "2026-12-09")).toEqual({ error: "price" });
  });
});
