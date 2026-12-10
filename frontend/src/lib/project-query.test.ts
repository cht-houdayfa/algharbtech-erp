import { describe, expect, it } from "vitest";
import { budgetUse, formatHours, isLate, parseHours } from "./project-query";

describe("project helpers", () => {
  it("reads hours", () => {
    expect(parseHours("1,5")).toBe(1.5);
    expect(parseHours("1:30")).toBe(1.5);
    expect(parseHours("")).toBe(0);
    expect(parseHours("-2")).toBeNull();
    expect(parseHours("1:75")).toBeNull();
  });
  it("shows hours", () => {
    expect(formatHours(7.5)).toBe("7 h 30");
    expect(formatHours(13)).toBe("13 h");
  });
  it("measures the budget", () => {
    expect(budgetUse(13, 40)).toEqual({ share: 13 / 40, over: false });
    expect(budgetUse(45, 40).over).toBe(true);
    expect(budgetUse(5, 0).share).toBeNull();
  });
  it("flags late tasks", () => {
    expect(isLate("2026-12-01", false, "2026-12-10")).toBe(true);
    expect(isLate("2026-12-01", true, "2026-12-10")).toBe(false);
    expect(isLate(false, false, "2026-12-10")).toBe(false);
  });
});
