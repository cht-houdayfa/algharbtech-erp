import { describe, expect, it } from "vitest";
import { duration, hourToTime, timeToHour } from "./attendance-format";

describe("attendance formats", () => {
  it("writes minutes as hours", () => {
    expect([duration(95), duration(0), duration(600)]).toEqual(["1:35", "", "10:00"]);
  });
  it("converts hours and times both ways", () => {
    expect([hourToTime(8.5), hourToTime(22)]).toEqual(["08:30", "22:00"]);
    expect(timeToHour("17:45")).toBe(17.75);
    expect(timeToHour("25:00")).toBeNaN();
  });
});
