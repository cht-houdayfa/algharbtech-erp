import { describe, expect, it } from "vitest";
import { parseInputs, parsePeriod, periodKey, shiftPeriod } from "./payroll-query";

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
