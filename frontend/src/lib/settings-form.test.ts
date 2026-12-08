import { describe, expect, it } from "vitest";
import { parseCompanyForm, parseRoles } from "./settings-form";

const form = (data: Record<string, string>) => (k: string) => (k in data ? data[k] : null);
const known = ["name", "city", "email", "ma_capital", "ma_ice", "ma_if", "ma_cnss", "ma_vat_regime"];

describe("parseCompanyForm", () => {
  it("cleans values and keeps only fields Odoo offers", () => {
    const { values, invalid } = parseCompanyForm(
      form({ name: " Souk Pro ", city: "Rabat", ma_ice: "001 234 567 000 089", ma_capital: "100 000,50", ma_rc: "123", ma_vat_regime: "cash" }), known);
    expect(invalid).toEqual([]);
    expect(values).toEqual({ name: "Souk Pro", city: "Rabat", ma_ice: "001234567000089", ma_capital: 100000.5, ma_vat_regime: "cash" });
  });
  it("flags wrong identifiers, email, capital and an empty name", () => {
    const { invalid } = parseCompanyForm(form({ name: " ", email: "x@", ma_ice: "123", ma_if: "12A", ma_cnss: "77-1", ma_capital: "-5" }), known);
    expect(invalid.sort()).toEqual(["email", "ma_capital", "ma_cnss", "ma_ice", "ma_if", "name"]);
  });
});

describe("parseRoles", () => {
  it("keeps known, available roles once", () => {
    expect(parseRoles(["sales", "admin", "sales", "root", "hr"], ["admin", "sales", "stock"])).toEqual(["sales", "admin"]);
  });
});
