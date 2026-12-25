import { describe, expect, it } from "vitest";
import { parseBucket, parseLevel, parseLevelDays, parsePromise } from "./collection-query";

describe("collection forms", () => {
  it("reads a reminder level", () => {
    expect(parseLevel("2")).toBe(2);
    expect(parseLevel("4")).toBeNull();
    expect(parseLevel("")).toBeNull();
  });
  it("reads the ageing bracket opened", () => {
    expect(parseBucket("d1_30")).toBe("d1_30");
    expect(parseBucket("d90_plus")).toBe("d90_plus");
    expect(parseBucket("d120")).toBeNull();
    expect(parseBucket(["current"])).toBeNull();
    expect(parseBucket(undefined)).toBeNull();
  });
  it("reads a promised date", () => {
    expect(parsePromise("", "2026-12-09")).toBe("");
    expect(parsePromise("2026-12-20", "2026-12-09")).toBe("2026-12-20");
    expect(parsePromise("2026-12-01", "2026-12-09")).toBeNull();
    expect(parsePromise("2027-06-01", "2026-12-09")).toBeNull();
    expect(parsePromise("20/12/2026", "2026-12-09")).toBeNull();
  });
  it("reads the reminder calendar", () => {
    expect(parseLevelDays(["7", "30", "60"])).toEqual([7, 30, 60]);
    expect(parseLevelDays(["0", "30", "60"])).toBeNull();
    expect(parseLevelDays(["7", "7", "60"])).toBeNull();
    expect(parseLevelDays(["7", "x", "60"])).toBeNull();
    expect(parseLevelDays(["7", "30"])).toBeNull();
  });
});
