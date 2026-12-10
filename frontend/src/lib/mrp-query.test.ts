import { describe, expect, it } from "vitest";
import { margin, parseMrpStatus, parseNumber, productionTone } from "./mrp-query";

describe("manufacturing helpers", () => {
  it("reads the list status", () => {
    expect(parseMrpStatus("done")).toBe("done");
    expect(parseMrpStatus("x")).toBe("todo");
    expect(parseMrpStatus(undefined)).toBe("todo");
  });
  it("reads quantities and costs", () => {
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber("")).toBe(0);
    expect(parseNumber("-3")).toBeNull();
    expect(parseNumber("1 000")).toBe(1000);
  });
  it("computes the margin", () => {
    expect(margin(75, 45.5)).toEqual({ amount: 29.5, rate: 29.5 / 75 });
    expect(margin(0, 10).rate).toBeNull();
  });
  it("tones the badge", () => {
    expect(productionTone("waiting")).toBe("warning");
    expect(productionTone("done")).toBe("success");
  });
});
