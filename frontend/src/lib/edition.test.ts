import { describe, expect, it } from "vitest";
import { editionNav, editionQuick, isSchoolEdition } from "./edition";

describe("edition", () => {
  it("shows everything by default", () => {
    expect(isSchoolEdition("")).toBe(false);
    expect(editionNav("")).toContain("sales");
    expect(editionQuick("")[0][0]).toBe("dashboard");
  });
  it("shows only the school screens in the schools edition", () => {
    expect(isSchoolEdition("school")).toBe(true);
    expect(editionNav("school")).toEqual(["school", "invoices", "collection", "payroll", "settings"]);
    expect(editionQuick("school").map(([k]) => k)).not.toContain("dashboard");
  });
});
