import { describe, expect, it } from "vitest";
import { employeeHref, parseEmployeeSearch, sheetCsv } from "./employee-query";

describe("parseEmployeeSearch", () => {
  it("reads the filters and the page", () => {
    expect(parseEmployeeSearch({ q: " sara ", dept: "4", hours: "default", phone: "on", nocode: "1", page: "3" }))
      .toEqual({ filters: { q: "sara", department_id: 4, schedule: "default", phone: "on", no_code: true }, page: 3 });
  });
  it("reads the account state", () => {
    expect(parseEmployeeSearch({ account: "invited" }).filters).toEqual({ account: "invited" });
    expect(parseEmployeeSearch({ account: "boss" }).filters).toEqual({});
  });
  it("ignores what it does not know", () => {
    expect(parseEmployeeSearch({ dept: "x", hours: "-1", phone: "yes", page: "0" })).toEqual({ filters: {}, page: 1 });
  });
});

describe("employeeHref", () => {
  it("leaves out empty filters and the first page", () => {
    expect(employeeHref("/ar/e", {})).toBe("/ar/e");
    expect(employeeHref("/ar/e", { q: "a b", no_code: true }, 2)).toBe("/ar/e?q=a+b&nocode=1&page=2");
  });
});

describe("sheetCsv", () => {
  it("keeps first zeros and disarms formulas", () => {
    expect(sheetCsv([["0662000001", "=1+1", "a;b"]])).toBe('\uFEFF="0662000001";\'=1+1;"a;b"\r\n');
  });
});
