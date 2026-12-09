import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Quarterly payment delays declarations (law 69-21), served by the algharb_payment_delays_ma addon.

const MODEL = "algharb.payment.delay";

export type PdState = "draft" | "computed" | "filed";
export type PdRow = {
  id: number; year: number; quarter: number; date_from: string; date_to: string; deadline: string; state: PdState;
  filed_date: string | false; line_count: number; total_paid_late: number; total_unpaid: number; total_fine: number;
  declaration_required: boolean;
};
export type PdOverview = {
  source: "odoo" | "demo"; quarters: { year: number; quarter: number; date_to: string }[]; declarations: PdRow[];
  policy_rate: number; can_edit: boolean;
};
export type PdLine = {
  id: number; move_id: number; partner: string; ice: string; reference: string; invoice_date: string; due_date: string;
  amount_total: number; paid_in_term: number; paid_late: number; unpaid: number; months_late: number;
  fine_total: number; fine_previous: number; fine: number; disputed: boolean;
};
export type PdDetail = PdRow & {
  source: "odoo" | "demo"; company: string; policy_rate: number; turnover_previous: number; declaration_required: boolean;
  total_amount: number; lines: PdLine[]; can_edit: boolean;
};

export async function getPdOverview(locale: Locale, key: string | null): Promise<PdOverview> {
  if (!odooConfigured() || !key) return DEMO_OVERVIEW;
  return { source: "odoo", ...(await odoo<Omit<PdOverview, "source">>(key, MODEL, "algharb_pd_list", {}, locale)) };
}

export async function getPdDeclaration(locale: Locale, key: string | null, id: number): Promise<PdDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  return { source: "odoo", ...(await odoo<Omit<PdDetail, "source">>(key, MODEL, "algharb_pd_detail", { ids: [id] }, locale)) };
}

// ------------------------------------------------------------------ demo data
const demoRow: PdRow = {
  id: 1, year: 2026, quarter: 3, date_from: "2026-07-01", date_to: "2026-09-30", deadline: "2026-10-31", state: "computed",
  filed_date: false, line_count: 2, total_paid_late: 24000, total_unpaid: 15000, total_fine: 1336.5, declaration_required: true,
};
const DEMO_OVERVIEW: PdOverview = {
  source: "demo",
  quarters: [
    { year: 2026, quarter: 3, date_to: "2026-09-30" }, { year: 2026, quarter: 2, date_to: "2026-06-30" },
    { year: 2026, quarter: 1, date_to: "2026-03-31" }, { year: 2025, quarter: 4, date_to: "2025-12-31" },
  ],
  declarations: [demoRow], policy_rate: 2.25, can_edit: true,
};
const DEMO_DETAIL: PdDetail = {
  ...demoRow, source: "demo", company: "Atlas Distribution SARL", policy_rate: 2.25, turnover_previous: 4800000, total_amount: 39000,
  lines: [
    { id: 1, move_id: 1, partner: "Fournisseur Atlas SARL", ice: "002345678000012", reference: "FA-2026-118", invoice_date: "2026-05-01",
      due_date: "2026-06-30", amount_total: 15000, paid_in_term: 0, paid_late: 0, unpaid: 15000, months_late: 3,
      fine_total: 592.5, fine_previous: 0, fine: 592.5, disputed: false },
    { id: 2, move_id: 2, partner: "Transports Souss", ice: "001122334000056", reference: "TS/0457", invoice_date: "2026-06-01",
      due_date: "2026-07-31", amount_total: 24000, paid_in_term: 0, paid_late: 24000, unpaid: 0, months_late: 2,
      fine_total: 744, fine_previous: 0, fine: 744, disputed: false },
  ],
  can_edit: true,
};
