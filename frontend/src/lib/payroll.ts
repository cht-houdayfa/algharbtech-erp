import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";
import type { Period, SlipInput } from "./payroll-query";

// Payroll screens, served by the algharb_payroll_ma addon (HR managers only).

const MODEL = "algharb.payslip";

export type SlipRow = {
  id: number; employee: string; job: string; state: "draft" | "done"; base_salary: number; gross: number;
  deductions: number; ir: number; net_paid: number; total_cost: number; booked: string | false;
};
export type PayrollMonth = {
  source: "odoo" | "demo";
  date_from: string; date_to: string; rows: SlipRow[];
  totals: { gross: number; cnss_employee: number; amo_employee: number; ir: number; net_paid: number; employer_total: number; total_cost: number };
  counts: { draft: number; done: number; to_create: number };
  missing_wage: string[]; can_book: boolean; to_book: number; entries: string[];
};
export const AMOUNTS = [
  "absence_amount", "overtime_amount", "seniority_amount", "gross", "cnss_employee", "amo_employee", "frais_pro",
  "net_taxable", "ir", "net", "net_paid", "employer_cnss", "employer_amo", "employer_family", "employer_tfp",
  "employer_total", "total_cost",
] as const;
export type SlipDetail = SlipRow & {
  source: "odoo" | "demo"; date_from: string; date_to: string; cin: string; cnss_number: string; department: string;
  seniority_rate: number; inputs: Record<SlipInput, number>; amounts: Record<(typeof AMOUNTS)[number], number>;
};

export async function getPayrollMonth(locale: Locale, key: string | null, period: Period): Promise<PayrollMonth> {
  if (!odooConfigured() || !key) return demoMonth(period);
  const data = await odoo<Omit<PayrollMonth, "source">>(key, MODEL, "algharb_month", period, locale);
  return { source: "odoo", ...data };
}

export async function getPayslip(locale: Locale, key: string | null, id: number): Promise<SlipDetail | null> {
  if (!odooConfigured() || !key) return id === DEMO_DETAIL.id ? DEMO_DETAIL : null;
  const found = await odoo<number[]>(key, MODEL, "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  const data = await odoo<Omit<SlipDetail, "source">>(key, MODEL, "algharb_detail", { ids: [id] }, locale);
  return { source: "odoo", ...data };
}

// ------------------------------------------------------------------ demo data
const demoRow = (id: number, employee: string, job: string, base: number, ir: number): SlipRow => {
  const social = Math.min(base, 6000) * 0.0448 + base * 0.0226;
  return { id, employee, job, state: "draft", base_salary: base, gross: base, deductions: social + ir, ir,
    net_paid: base - social - ir, total_cost: base * 1.2109, booked: false };
};
const DEMO_ROWS = [
  demoRow(1, "Fatima Zahra Alaoui", "Comptable", 8500, 452.6), demoRow(2, "Youssef Amrani", "Commercial", 5200, 93.1),
  demoRow(3, "Souad Bennani", "Directrice administrative", 12000, 1311.4),
];
function demoMonth(period: Period): PayrollMonth {
  const last = new Date(period.year, period.month, 0).getDate();
  const mm = String(period.month).padStart(2, "0");
  const sum = (k: keyof SlipRow) => DEMO_ROWS.reduce((s, r) => s + Number(r[k]), 0);
  return {
    source: "demo", date_from: `${period.year}-${mm}-01`, date_to: `${period.year}-${mm}-${last}`, rows: DEMO_ROWS,
    totals: { gross: sum("gross"), cnss_employee: 0, amo_employee: 0, ir: sum("ir"), net_paid: sum("net_paid"),
      employer_total: sum("total_cost") - sum("gross"), total_cost: sum("total_cost") },
    counts: { draft: 3, done: 0, to_create: 0 }, missing_wage: [], can_book: true, to_book: 0, entries: [],
  };
}
const DEMO_DETAIL: SlipDetail = {
  ...DEMO_ROWS[0], source: "demo", date_from: "2026-12-01", date_to: "2026-12-31", cin: "AB123456", cnss_number: "123456789",
  department: "Comptabilité", seniority_rate: 0.05,
  inputs: { base_salary: 8500, overtime_hours_25: 0, overtime_hours_50: 0, overtime_hours_100: 0, bonuses: 0, allowances_exempt: 0,
    paid_leave_days: 0, unpaid_hours: 0, sick_hours: 0, dependents: 3, cnss_days: 26 },
  amounts: { absence_amount: 0, overtime_amount: 0, seniority_amount: 425, gross: 8925, cnss_employee: 268.8, amo_employee: 201.71,
    frais_pro: 2500, net_taxable: 5954.49, ir: 452.6, net: 8001.89, net_paid: 8001.89, employer_cnss: 538.8, employer_amo: 366.82,
    employer_family: 571.2, employer_tfp: 142.8, employer_total: 1619.62, total_cost: 10544.62 },
};
