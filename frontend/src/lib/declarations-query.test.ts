import { describe, expect, it } from "vitest";
import { acceptedPreetabli, cleanCin, cnssName, declarationYears, monthOf, parseYear, validCin } from "./declarations-query";

describe("payroll declarations helpers", () => {
  it("accepts the Damancom text file only", () => {
    expect(acceptedPreetabli("AFFEBDS_2468107_202611.txt", 1200)).toBe(true);
    expect(acceptedPreetabli("AFFEBDS.TXT", 1200)).toBe(true);
    expect(acceptedPreetabli("bulletin.pdf", 1200)).toBe(false);
    expect(acceptedPreetabli("a.txt", 0)).toBe(false);
    expect(acceptedPreetabli("a.txt", 3 * 1024 * 1024)).toBe(false);
  });
  it("offers last year first and refuses future years", () => {
    const today = new Date(2026, 11, 8);
    expect(declarationYears(today, 3)).toEqual([2025, 2026, 2024, 2023]);
    expect(parseYear("2025", today)).toBe(2025);
    expect(parseYear("2027", today)).toBeNull();
    expect(parseYear("25", today)).toBeNull();
    expect(parseYear(undefined, today)).toBeNull();
  });
  it("reads the month of a date", () => {
    expect(monthOf("2026-11-01")).toEqual({ year: 2026, month: 11 });
    expect(monthOf(false)).toBeNull();
  });
  it("writes names and CIN the way the CNSS keeps them", () => {
    expect(cnssName("  Saïd   el-Idrissi ")).toBe("SAID EL-IDRISSI");
    expect(cnssName("سارة")).toBe("");
    expect(cleanCin(" ab 12345 ")).toBe("AB12345");
    expect(validCin("AB12345")).toBe(true);
    expect(validCin("")).toBe(true);
    expect(validCin("12345")).toBe(false);
  });
});
