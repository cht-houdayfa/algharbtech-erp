import "server-only";
import type { Locale } from "@/i18n/config";
import type { Adjustment, IsCategory } from "./corporate-tax-query";
import { odoo, odooConfigured } from "./odoo";

// Corporate income tax returns, served by the algharb_corporate_tax_ma addon.

const MODEL = "algharb.corporate.tax";

export type IsRow = {
  id: number; year: number; date_from: string; date_to: string; state: "draft" | "computed" | "posted";
  accounting_result: number; taxable_profit: number; tax_due: number; css_amount: number; total_to_pay: number;
  cm_applies: boolean; deadline: string;
};
export type IsOverview = { source: "odoo" | "demo"; suggested: string; closings: string[]; returns: IsRow[]; can_edit: boolean };
export type IsDetail = IsRow & {
  source: "odoo" | "demo"; company: string; category: IsCategory; cm_reduced: boolean; cm_exempt: boolean;
  reintegrations: number; deductions: number; losses_carried: number; turnover_base: number; instalments_paid: number;
  tax_loss: number; is_rate: number; is_amount: number; cm_amount: number; css_rate: number; balance: number; move: string;
  adjustments: (Adjustment & { id: number })[]; instalments: { sequence: number; date_due: string; amount: number }[];
  can_edit: boolean;
};

export async function getIsOverview(locale: Locale, key: string | null): Promise<IsOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<IsOverview, "source">>(key, MODEL, "algharb_is_list", {}, locale)) };
}

export async function getIsReturn(locale: Locale, key: string | null, id: number): Promise<IsDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<IsDetail, "source">>(key, MODEL, "algharb_is_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const demoRow: IsRow = {
  id: 1, year: 2025, date_from: "2025-01-01", date_to: "2025-12-31", state: "computed", accounting_result: 248000,
  taxable_profit: 260000, tax_due: 52000, css_amount: 0, total_to_pay: 12000, cm_applies: false, deadline: "2026-03-31",
};
const DEMO_OVERVIEW: IsOverview = {
  source: "demo", suggested: "2025-12-31", closings: ["2026-12-31", "2025-12-31", "2024-12-31", "2023-12-31"],
  returns: [demoRow], can_edit: true,
};
const DEMO_DETAIL: IsDetail = {
  ...demoRow, source: "demo", company: "Atlas Distribution SARL", category: "standard", cm_reduced: false, cm_exempt: false,
  reintegrations: 12000, deductions: 0, losses_carried: 0, turnover_base: 2480000, instalments_paid: 40000, tax_loss: 0,
  is_rate: 20, is_amount: 52000, cm_amount: 6200, css_rate: 0, balance: 12000, move: "",
  adjustments: [{ id: 1, kind: "add", name: "Amendes et pénalités", amount: 12000 }],
  instalments: [1, 2, 3, 4].map((i) => ({ sequence: i, date_due: `2026-${String(i * 3).padStart(2, "0")}-${i === 1 || i === 4 ? 31 : 30}`, amount: 13000 })),
  can_edit: true,
};
