import { describe, expect, it } from "vitest";
import { installmentCount, parseAmount, parseInputs, parsePercent, parsePeriod, percentValue, periodKey, shiftPeriod } from "./payroll-query";

describe("payroll period", () => {
  it("reads the month from the URL, else the current month", () => {
    expect(parsePeriod("2026-11")).toEqual({ year: 2026, month: 11 });
    expect(parsePeriod("2026-13", new Date(2026, 4, 3))).toEqual({ year: 2026, month: 5 });
    expect(parsePeriod(undefined, new Date(2027, 0, 9))).toEqual({ year: 2027, month: 1 });
  });

  it("moves across years", () => {
    expect(periodKey(shiftPeriod({ year: 2026, month: 1 }, -1))).toBe("2025-12");
    expect(periodKey(shiftPeriod({ year: 2026, month: 12 }, 1))).toBe("2027-01");
  });

  it("parses the payslip inputs", () => {
    const form: Record<string, string> = { bonuses: "1 500,50", overtime_hours_25: "8", dependents: "2.5", cnss_days: "30", sick_hours: "" };
    const { values, invalid } = parseInputs((k) => form[k]);
    expect(values).toEqual({ bonuses: 1500.5, overtime_hours_25: 8 });
    expect(invalid).toEqual(["dependents", "cnss_days"]);
  });
});

describe("payroll deductions", () => {
  it("reads CIMR rates as percentages", () => {
    const form: Record<string, string> = { cimr_rate: "6", cimr_employer_rate: "7,8", mutual_employee: "120" };
    const { values, invalid } = parseInputs((k) => form[k]);
    expect(values).toEqual({ cimr_rate: 0.06, cimr_employer_rate: 0.078, mutual_employee: 120 });
    expect(invalid).toEqual([]);
    expect(parseInputs((k) => ({ cimr_rate: "45" } as Record<string, string>)[k]).invalid).toEqual(["cimr_rate"]);
    expect(percentValue(0.078)).toBe("7.8");
  });

  it("parses amounts and percentages", () => {
    expect(parseAmount("1 250,5")).toBe(1250.5);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("-3")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parsePercent("6")).toBe(0.06);
    expect(parsePercent("31")).toBeNull();
  });

  it("counts the instalments of an advance", () => {
    expect(installmentCount(2500, 1000)).toBe(3);
    expect(installmentCount(3000, 1000)).toBe(3);
    expect(installmentCount(1000, 0)).toBe(0);
  });
});
