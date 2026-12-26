// Pure helpers for the Settings screen: reading the company form and the roles of a user.

export const TEXT_FIELDS = [
  "name", "ma_legal_form", "street", "street2", "city", "zip", "phone", "email", "website",
  "ma_dgi_commune_code", "ma_representative_last_name", "ma_representative_first_name", "ma_representative_cin",
] as const;
export const ID_FIELDS = ["ma_ice", "ma_if", "ma_rc", "ma_tp", "ma_cnss"] as const;
export const SELECT_FIELDS = ["ma_vat_regime", "ma_vat_periodicity"] as const;
export type CompanyField = (typeof TEXT_FIELDS)[number] | (typeof ID_FIELDS)[number] | (typeof SELECT_FIELDS)[number] | "ma_capital";

export const ROLE_KEYS = ["admin", "accountant", "sales", "purchase", "cashier", "stock", "hr", "school_director", "school_secretary"] as const;
export type Role = (typeof ROLE_KEYS)[number];

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Reads the company form. Only fields that Odoo offers (`known`) are sent; identifiers lose their spaces. */
export function parseCompanyForm(get: (name: string) => unknown, known: readonly string[]) {
  const values: Partial<Record<CompanyField, string | number>> = {};
  const invalid: CompanyField[] = [];
  const has = (k: string) => known.includes(k) && get(k) !== null && get(k) !== undefined;
  for (const key of [...TEXT_FIELDS, ...SELECT_FIELDS]) {
    if (has(key)) values[key] = String(get(key)).trim().slice(0, 200);
  }
  for (const key of ID_FIELDS) {
    if (has(key)) values[key] = String(get(key)).replace(/\s/g, "").slice(0, 40);
  }
  if (has("ma_capital")) {
    const raw = String(get("ma_capital")).replace(/\s/g, "").replace(",", ".");
    const n = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0) invalid.push("ma_capital");
    else values.ma_capital = n;
  }
  if ("name" in values && !values.name) invalid.push("name");
  if (values.email && !EMAIL.test(String(values.email))) invalid.push("email");
  if (values.ma_ice && !/^\d{15}$/.test(String(values.ma_ice))) invalid.push("ma_ice");
  for (const key of ["ma_if", "ma_cnss"] as const) {
    if (values[key] && !/^\d+$/.test(String(values[key]))) invalid.push(key);
  }
  return { values, invalid };
}

/** The roles ticked in a form, limited to those the company has. */
export function parseRoles(all: unknown[], available: readonly string[]): Role[] {
  const picked = all.map(String).filter((r): r is Role => (ROLE_KEYS as readonly string[]).includes(r) && available.includes(r));
  return [...new Set(picked)];
}

export function validEmail(value: string) {
  return EMAIL.test(value);
}
