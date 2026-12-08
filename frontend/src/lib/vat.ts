import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";
import type { PAYMENT_MODES } from "./vat-query";

// VAT returns, served by the algharb_vat_ma addon (accounting administrators prepare, readers see).

const MODEL = "algharb.vat.return";

export type VatRow = {
  id: number; name: string; year: number; period: number; periodicity: "monthly" | "quarterly"; regime: "cash" | "accrual";
  state: "draft" | "computed" | "done"; date_from: string; date_to: string; deadline: string;
  collected: number; deductible: number; previous_credit: number; due: number; credit: number; prorata: number;
};
export type VatOverview = {
  source: "odoo" | "demo"; regime: "cash" | "accrual"; periodicity: "monthly" | "quarterly";
  suggested: { year: number; period: number; id: number | false }; returns: VatRow[]; can_edit: boolean;
};
export type VatDeduction = {
  id: number; supplier: string; partner_id: number; if: string; ice: string; number: string; invoice_date: string | false;
  payment_date: string | false; mode: (typeof PAYMENT_MODES)[number]; rate: number; base: number; tax: number;
};
export type VatDetail = VatRow & {
  source: "odoo" | "demo"; collected_lines: { rate: number; base: number; tax: number }[]; deductions: VatDeduction[];
  missing_ids: string[]; has_edi: boolean; edi_filename: string; can_edit: boolean;
};

export async function getVatOverview(locale: Locale, key: string | null): Promise<VatOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  const data = await odoo<Omit<VatOverview, "source">>(key, MODEL, "algharb_vat_overview", {}, locale);
  return { source: "odoo", ...data };
}

export async function getVatReturn(locale: Locale, key: string | null, id: number): Promise<VatDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  const data = await odoo<Omit<VatDetail, "source">>(key, MODEL, "algharb_vat_detail", { ids: [id] }, locale);
  return { source: "odoo", ...data };
}

// ------------------------------------------------------------------ demo data
const demoRow: VatRow = {
  id: 1, name: "TVA 2026-11", year: 2026, period: 11, periodicity: "monthly", regime: "cash", state: "computed",
  date_from: "2026-11-01", date_to: "2026-11-30", deadline: "2026-12-31", collected: 18400, deductible: 6250,
  previous_credit: 0, due: 12150, credit: 0, prorata: 100,
};
const DEMO_OVERVIEW: VatOverview = {
  source: "demo", regime: "cash", periodicity: "monthly", suggested: { year: 2026, period: 11, id: 1 }, can_edit: true,
  returns: [demoRow, { ...demoRow, id: 2, name: "TVA 2026-10", period: 10, state: "done", date_from: "2026-10-01",
    date_to: "2026-10-31", deadline: "2026-11-30", collected: 15200, deductible: 9800, due: 5400 }],
};
const DEMO_DETAIL: VatDetail = {
  ...demoRow, source: "demo", has_edi: false, edi_filename: "", can_edit: true, missing_ids: [],
  collected_lines: [{ rate: 20, base: 82000, tax: 16400 }, { rate: 10, base: 20000, tax: 2000 }],
  deductions: [
    { id: 1, supplier: "Souss Fournitures SARL", partner_id: 9, if: "1234567", ice: "001525874000045", number: "FS-118",
      invoice_date: "2026-11-03", payment_date: "2026-11-20", mode: "transfer", rate: 20, base: 25000, tax: 5000 },
    { id: 2, supplier: "Maroc Telecom", partner_id: 10, if: "1003389", ice: "001523487000088", number: "MT-2026-11",
      invoice_date: "2026-11-05", payment_date: "2026-11-15", mode: "direct_debit", rate: 20, base: 6250, tax: 1250 },
  ],
};
