import { describe, expect, it } from "vitest";
import { importVat, parseAmount, parseCustoms, type CustomsValues } from "./customs-query";

const base: CustomsValues = { dum: "301-2026-004512", date: "2026-12-09", value: "10 000", duty: "1000,50", fees: "", vat: "20" };

describe("customs clearance form", () => {
  it("reads amounts with spaces and commas", () => {
    expect(parseAmount("10 000,5")).toBe(10000.5);
    expect(parseAmount("")).toBe(0);
    for (const bad of ["abc", "-3", "1.234", "1e3"]) expect(parseAmount(bad)).toBeNull();
  });
  it("parses a clearance", () => {
    expect(parseCustoms(base, "2026-12-09")).toEqual({
      dum: "301-2026-004512", date: "2026-12-09", value: 10000, duty: 1000.5, fees: 0, vatRate: 20,
    });
  });
  it("refuses bad input", () => {
    expect(parseCustoms({ ...base, dum: "" }, "2026-12-09")).toEqual({ error: "dum" });
    expect(parseCustoms({ ...base, date: "2026-12-10" }, "2026-12-09")).toEqual({ error: "date" });
    expect(parseCustoms({ ...base, value: "0" }, "2026-12-09")).toEqual({ error: "value" });
    expect(parseCustoms({ ...base, duty: "x" }, "2026-12-09")).toEqual({ error: "duty" });
    expect(parseCustoms({ ...base, vat: "7" }, "2026-12-09")).toEqual({ error: "vat" });
    expect(parseCustoms({ ...base, duty: "", vat: "0" }, "2026-12-09")).toEqual({ error: "empty" });
  });
  it("computes the import VAT on value plus duty", () => {
    expect(importVat(10000, 1000, 20)).toBe(2200);
    expect(importVat(5000, 0, 10)).toBe(500);
  });
});
