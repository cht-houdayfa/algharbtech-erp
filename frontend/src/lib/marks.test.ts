import { describe, expect, it } from "vitest";
import { formatCell, formatLogCode, parseCell } from "./marks";

describe("marks typing", () => {
  it("reads numbers on the level's scale", () => {
    expect(parseCell("12,5", 20)).toEqual({ status: "given", mark: 12.5, makeup: null });
    expect(parseCell(" 7.25 ", 10)).toEqual({ status: "given", mark: 7.25, makeup: null });
    expect(parseCell("11", 10)).toBe("invalid");
    expect(parseCell("", 20)).toBeNull();
    expect(parseCell("12.555", 20)).toBe("invalid");
  });
  it("reads absences, make-up tests and exemptions in three languages", () => {
    expect(parseCell("abs", 20)).toEqual({ status: "absent", mark: null, makeup: null });
    expect(parseCell("غ 13", 20)).toEqual({ status: "absent", mark: null, makeup: 13 });
    expect(parseCell("ABS:9,5", 10)).toEqual({ status: "absent", mark: null, makeup: 9.5 });
    expect(parseCell("abs 25", 20)).toBe("invalid");
    expect(parseCell("disp", 20)).toEqual({ status: "exempt", mark: null, makeup: null });
    expect(parseCell("م", 20)).toEqual({ status: "exempt", mark: null, makeup: null });
    expect(parseCell("x", 20)).toBe("invalid");
  });
  it("writes cells and log values back", () => {
    expect(formatCell({ status: "absent", mark: null, makeup: 11 }, "ar")).toBe("غ 11");
    expect(formatCell({ status: "exempt", mark: null, makeup: null }, "fr")).toBe("disp");
    expect(formatCell({ status: "given", mark: 14.5, makeup: null }, "en")).toBe("14.5");
    expect(formatCell(null, "en")).toBe("");
    expect(formatLogCode("abs:11", 10, "fr")).toBe("abs 5.5");
    expect(formatLogCode("15", 10, "en")).toBe("7.5");
    expect(formatLogCode("", 20, "ar")).toBe("—");
  });
});
