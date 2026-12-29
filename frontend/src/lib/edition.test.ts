import { describe, expect, it } from "vitest";
import { editionNav, editionQuick, isGroceryEdition, isSchoolEdition } from "./edition";

describe("edition", () => {
  it("shows everything by default", () => {
    expect(isSchoolEdition("")).toBe(false);
    expect(editionNav("")).toContain("sales");
    expect(editionQuick("")[0][0]).toBe("dashboard");
  });
  it("shows only the school screens in the schools edition", () => {
    expect(isSchoolEdition("school")).toBe(true);
    expect(editionNav("school")).toEqual(["school", "invoices", "collection", "attendance", "selfService", "payroll", "settings"]);
    expect(editionQuick("school").map(([k]) => k)).not.toContain("dashboard");
  });
  it("shows only what a grocery needs in the grocery edition", () => {
    expect(isGroceryEdition("grocery")).toBe(true);
    expect(isSchoolEdition("grocery")).toBe(false);
    expect(editionNav("grocery")).toEqual(["dashboard", "pos", "debts", "inventory", "purchases", "invoices", "import", "settings"]);
    expect(editionQuick("grocery").every(([k]) => editionNav("grocery").includes(k))).toBe(true);
  });
});
