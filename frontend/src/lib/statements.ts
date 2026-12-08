import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Bilan and CPC, served by the algharb_financial_ma addon (accounting readers see, administrators compute).

const MODEL = "algharb.financial.statement";

export type StatementRow = {
  id: number; year: number; date_from: string; date_to: string; state: "draft" | "computed";
  total_assets: number; total_liabilities: number; net_result: number; balanced: boolean; computed_at: string;
};
export type StatementsOverview = {
  source: "odoo" | "demo"; suggested: string; closings: string[]; statements: StatementRow[]; can_edit: boolean;
};
export type StatementLine = {
  key: string; label: string; level: 0 | 1 | 2; has_gross: boolean; gross: number; amortization: number;
  amount: number; amount_previous: number;
};
export type StatementDetail = StatementRow & {
  source: "odoo" | "demo"; previous_date_to: string; company: string; can_edit: boolean;
  sections: { assets: StatementLine[]; liabilities: StatementLine[]; income: StatementLine[] };
  unmapped: { code: string; amount: number }[];
};

export async function getStatements(locale: Locale, key: string | null): Promise<StatementsOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<StatementsOverview, "source">>(key, MODEL, "algharb_fs_list", {}, locale)) };
}

export async function getStatement(locale: Locale, key: string | null, id: number): Promise<StatementDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<StatementDetail, "source">>(key, MODEL, "algharb_fs_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const demoRow: StatementRow = {
  id: 1, year: 2025, date_from: "2025-01-01", date_to: "2025-12-31", state: "computed", total_assets: 1284500,
  total_liabilities: 1284500, net_result: 186400, balanced: true, computed_at: "2026-03-12",
};
const DEMO_OVERVIEW: StatementsOverview = {
  source: "demo", suggested: "2025-12-31", closings: ["2026-12-31", "2025-12-31", "2024-12-31", "2023-12-31"],
  statements: [demoRow], can_edit: true,
};
const L = (key: string, label: string, amount: number, amount_previous: number, level: 0 | 1 | 2 = 1, gross?: number, amortization = 0): StatementLine => ({
  key, label, level, has_gross: gross !== undefined, gross: gross ?? 0, amortization, amount, amount_previous,
});
const DEMO_DETAIL: StatementDetail = {
  ...demoRow, source: "demo", previous_date_to: "2024-12-31", company: "Atlas Distribution SARL", can_edit: true, unmapped: [],
  sections: {
    assets: [
      L("A_COR", "Tangible fixed assets", 320000, 290000, 1, 450000, 130000),
      L("A_TOTAL_I", "Total I - Fixed assets", 320000, 290000, 2, 450000, 130000),
      L("A_STK", "Inventories", 410000, 365000, 1, 410000),
      L("A_CRE", "Current asset receivables", 398500, 341000, 1, 398500),
      L("A_TRE", "Cash", 156000, 98000, 1, 156000),
      L("A_TOTAL", "General total", 1284500, 1094000, 2, 1414500, 130000),
    ],
    liabilities: [
      L("P_CAP", "Share capital", 300000, 300000),
      L("P_RAN", "Retained earnings", 412000, 270000),
      L("P_RNE", "Net result of the year", 186400, 142000),
      L("P_DET", "Current liabilities", 386100, 382000),
      L("P_TOTAL", "General total", 1284500, 1094000, 2),
    ],
    income: [
      L("C_I", "Operating income", 2480000, 2105000),
      L("C_II", "Operating expenses", 2215000, 1902000),
      L("C_III", "Operating result", 265000, 203000, 2),
      L("C_XIII", "Net result", 186400, 142000, 2),
    ],
  },
};
