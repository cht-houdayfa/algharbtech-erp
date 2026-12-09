import { describe, expect, it } from "vitest";
import { parseAmount, parseIsForm } from "./corporate-tax-query";

const form = (values: Record<string, string>) => (name: string) => values[name];

describe("corporate tax form", () => {
  it("reads amounts with a comma or spaces", () => {
    expect(parseAmount("12 500,50")).toBe(12500.5);
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("-3")).toBeNull();
    expect(parseAmount("1.234")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
  it("reads options and adjustments, dropping blank rows", () => {
    const { values, invalid } = parseIsForm(form({
      category: "standard", cm_reduced: "on", losses_carried: "10000", instalments_paid: "",
      adjustments: JSON.stringify([{ kind: "add", name: " Amendes ", amount: "5 000" }, { kind: "deduct", name: "", amount: "" }]),
    }));
    expect(invalid).toEqual([]);
    expect(values).toEqual({
      category: "standard", cm_reduced: true, cm_exempt: false, losses_carried: 10000, instalments_paid: 0,
      adjustments: [{ kind: "add", name: "Amendes", amount: 5000 }],
    });
  });
  it("flags bad values", () => {
    const { values, invalid } = parseIsForm(form({
      category: "other", losses_carried: "-1",
      adjustments: JSON.stringify([{ kind: "add", name: "Sans montant", amount: "" }, { kind: "add", name: "", amount: "50" }]),
    }));
    expect(values).toBeNull();
    expect(invalid).toEqual(["category", "losses_carried", "adjustment-0", "adjustment-1"]);
    expect(parseIsForm(form({ adjustments: "{" })).invalid).toEqual(["adjustments"]);
  });
});
