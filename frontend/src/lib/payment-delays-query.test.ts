import { describe, expect, it } from "vitest";
import { parseFiledDate, parseQuarter, parseRate } from "./payment-delays-query";

describe("payment delays forms", () => {
  it("reads a quarter", () => {
    expect(parseQuarter("2026-3")).toEqual({ year: 2026, quarter: 3 });
    expect(parseQuarter("2026-5")).toBeNull();
    expect(parseQuarter("26-1")).toBeNull();
    expect(parseQuarter(null)).toBeNull();
  });
  it("reads the policy rate with a comma or a percent sign", () => {
    expect(parseRate("2,25")).toBe(2.25);
    expect(parseRate("2.5 %")).toBe(2.5);
    expect(parseRate("0")).toBeNull();
    expect(parseRate("25")).toBeNull();
    expect(parseRate("2.255")).toBeNull();
    expect(parseRate("abc")).toBeNull();
  });
  it("reads a filing date that is not in the future", () => {
    expect(parseFiledDate("2026-10-20", "2026-12-09")).toBe("2026-10-20");
    expect(parseFiledDate("2026-12-10", "2026-12-09")).toBeNull();
    expect(parseFiledDate("20/10/2026", "2026-12-09")).toBeNull();
  });
});
