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
  "employer_total", "total_cost", "elements_taxable", "elements_exempt", "exempt_total", "cnss_base", "pay_total",
  "cimr_employee", "cimr_employer", "repayment_total", "expense_total",
] as const;
export type ElementKind = "taxable" | "exempt";
export type PayrollElement = {
  id: number; name: string; code: string; kind: ElementKind; per_day: boolean;
  ir_cap: number | null; cnss_cap: number | null; active: boolean;
};
export type SlipLine = {
  id: number; element_id: number; element: string; kind: ElementKind; per_day: boolean; amount: number; days: number;
  ir_exempt: number; ir_excess: number; cnss_excess: number;
};
export type Repayment = { id: number; advance_id: number; kind: AdvanceKind; date: string; amount: number; remaining: number };
export type SlipDetail = SlipRow & {
  source: "odoo" | "demo"; date_from: string; date_to: string; cin: string; cnss_number: string; department: string;
  seniority_rate: number; employee_id: number; inputs: Record<SlipInput, number>;
  amounts: Record<(typeof AMOUNTS)[number], number>;
  lines: SlipLine[]; repayments: Repayment[]; elements: PayrollElement[];
  overtime: { id: number; date: string; hours_25: number; hours_50: number; hours_100: number }[];
};

export type AdvanceKind = "advance" | "loan";
export type Advance = {
  id: number; employee_id: number; employee: string; kind: AdvanceKind; date: string; start_month: string;
  amount: number; installment: number; repaid: number; remaining: number; state: "running" | "done"; note: string;
  paid_entry: string | false;
};
export type AdvanceList = {
  source: "odoo" | "demo"; rows: Advance[]; can_pay: boolean;
  totals: { remaining: number; count: number; monthly: number };
};
export type ScheduleRow = { month: string; amount: number; state: "draft" | "done" | "planned"; payslip_id: number | false };
export type AdvanceDetail = Advance & { source: "odoo" | "demo"; schedule: ScheduleRow[] };
export type PayrollEmployee = {
  id: number; name: string; job: string; wage: number; cimr_rate: number; recurring: number; advances: number;
  phone?: string; license_state?: LicenseState;
};
export type LicenseState = "" | "valid" | "soon" | "expired";
/** The employee's file: identity, job, contract, pay, bank account and driving license (HR managers only). */
export type EmployeeFile = {
  id: number; name: string; job: string; phone: string; email: string; cin: string; cnss: string; hire_date: string;
  contract_type_id: number | false; wage: number; rib: string; marital: "single" | "married" | "cohabitant" | "widower" | "divorced";
  children: number; license_number: string; license_expiry: string; license_state: LicenseState; active: boolean;
};
export type ContractType = { id: number; name: string };
export type EmployeeProfile = {
  source: "odoo" | "demo"; id: number; name: string; job: string; wage: number; seniority_date: string | false;
  cimr_rate: number; cimr_employer_rate: number; mutual_employee: number; mutual_employer: number;
  recurring: { id: number; element_id: number; element: string; kind: ElementKind; amount: number }[];
  advances: Advance[]; elements: PayrollElement[];
};
export type Journal = { id: number; name: string; type: "bank" | "cash" };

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

export async function getElements(locale: Locale, key: string | null): Promise<{ source: "odoo" | "demo"; rows: PayrollElement[] }> {
  if (!odooConfigured() || !key) return { source: "demo", rows: DEMO_ELEMENTS };
  return { source: "odoo", rows: await odoo<PayrollElement[]>(key, "algharb.payroll.element", "algharb_elements", {}, locale) };
}

export async function getAdvances(locale: Locale, key: string | null, status: "running" | "done" | "all"): Promise<AdvanceList> {
  if (!odooConfigured() || !key) {
    const rows = DEMO_ADVANCES.filter((a) => status === "all" || a.state === status);
    return { source: "demo", rows, can_pay: true, totals: { remaining: 3500, count: 2, monthly: 1500 } };
  }
  const data = await odoo<Omit<AdvanceList, "source">>(key, "algharb.salary.advance", "algharb_advances", { status }, locale);
  return { source: "odoo", ...data };
}

export async function getAdvance(locale: Locale, key: string | null, id: number): Promise<AdvanceDetail | null> {
  if (!odooConfigured() || !key) {
    const row = DEMO_ADVANCES.find((a) => a.id === id);
    return row ? { ...row, source: "demo", schedule: [
      { month: "2026-12-01", amount: 1000, state: "done", payslip_id: 1 },
      { month: "2027-01-01", amount: 1000, state: "planned", payslip_id: false },
      { month: "2027-02-01", amount: 500, state: "planned", payslip_id: false },
    ] } : null;
  }
  const found = await odoo<number[]>(key, "algharb.salary.advance", "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  const data = await odoo<Omit<AdvanceDetail, "source">>(key, "algharb.salary.advance", "algharb_advance_detail", { ids: [id] }, locale);
  return { source: "odoo", ...data };
}

export async function getPaymentJournals(locale: Locale, key: string | null): Promise<Journal[]> {
  if (!odooConfigured() || !key) return [{ id: 1, name: "Banque", type: "bank" }, { id: 2, name: "Caisse", type: "cash" }];
  return odoo<Journal[]>(key, "algharb.salary.advance", "algharb_payment_journals", {}, locale);
}

export async function getPayrollEmployees(locale: Locale, key: string | null): Promise<PayrollEmployee[]> {
  if (!odooConfigured() || !key) {
    return DEMO_ROWS.map((r) => ({ id: r.id, name: r.employee, job: r.job, wage: r.base_salary, cimr_rate: 0, recurring: 0, advances: 0 }));
  }
  return odoo<PayrollEmployee[]>(key, MODEL, "algharb_payroll_employees", {}, locale);
}

export async function getEmployeeProfile(locale: Locale, key: string | null, id: number): Promise<EmployeeProfile | null> {
  if (!odooConfigured() || !key) {
    const row = DEMO_ROWS.find((r) => r.id === id);
    return row ? {
      source: "demo", id, name: row.employee, job: row.job, wage: row.base_salary, seniority_date: "2021-03-01",
      cimr_rate: 0.06, cimr_employer_rate: 0.078, mutual_employee: 120, mutual_employer: 120,
      recurring: [{ id: 1, element_id: 5, element: "Indemnité de transport (périmètre urbain)", kind: "exempt", amount: 500 }],
      advances: DEMO_ADVANCES.filter((a) => a.employee_id === id), elements: DEMO_ELEMENTS,
    } : null;
  }
  const found = await odoo<number[]>(key, "hr.employee", "search", { domain: [["id", "=", id]], limit: 1 });
  if (!found.length) return null;
  const data = await odoo<Omit<EmployeeProfile, "source">>(key, MODEL, "algharb_employee_profile", { employee_id: id }, locale);
  return { source: "odoo", ...data };
}

export const getEmployeeFile = (locale: Locale, key: string, id: number) =>
  odoo<EmployeeFile>(key, MODEL, "algharb_employee_file", { employee_id: id }, locale);

export const getContractTypes = async (locale: Locale, key: string) =>
  (await odoo<{ contract_types: ContractType[] }>(key, MODEL, "algharb_employee_options", {}, locale)).contract_types;

// ------------------------------------------------------------------ demo data
const DEMO_ELEMENTS: PayrollElement[] = [
  { id: 1, name: "Prime de rendement", code: "PERF", kind: "taxable", per_day: false, ir_cap: null, cnss_cap: null, active: true },
  { id: 2, name: "13e mois", code: "M13", kind: "taxable", per_day: false, ir_cap: null, cnss_cap: null, active: true },
  { id: 5, name: "Indemnité de transport (périmètre urbain)", code: "TRANS", kind: "exempt", per_day: false, ir_cap: 500, cnss_cap: 500, active: true },
  { id: 7, name: "Titres-repas", code: "MEAL", kind: "exempt", per_day: true, ir_cap: 40, cnss_cap: 30, active: true },
  { id: 8, name: "Remboursement de frais justifiés", code: "EXP", kind: "exempt", per_day: false, ir_cap: null, cnss_cap: null, active: true },
];
const DEMO_ADVANCES: Advance[] = [
  { id: 1, employee_id: 1, employee: "Fatima Zahra Alaoui", kind: "loan", date: "2026-11-20", start_month: "2026-12-01", amount: 2500,
    installment: 1000, repaid: 0, remaining: 2500, state: "running", note: "", paid_entry: false },
  { id: 2, employee_id: 2, employee: "Youssef Amrani", kind: "advance", date: "2026-12-05", start_month: "2026-12-01", amount: 1000,
    installment: 500, repaid: 0, remaining: 1000, state: "running", note: "", paid_entry: false },
];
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
  department: "Comptabilité", seniority_rate: 0.05, employee_id: 1,
  inputs: { base_salary: 8500, overtime_hours_25: 0, overtime_hours_50: 0, overtime_hours_100: 0, bonuses: 0, allowances_exempt: 0,
    paid_leave_days: 0, unpaid_hours: 0, sick_hours: 0, dependents: 3, cnss_days: 26, cimr_rate: 0, cimr_employer_rate: 0,
    mutual_employee: 0, mutual_employer: 0 },
  lines: [], repayments: [], overtime: [], elements: DEMO_ELEMENTS,
  amounts: { absence_amount: 0, overtime_amount: 0, seniority_amount: 425, gross: 8925, cnss_employee: 268.8, amo_employee: 201.71,
    frais_pro: 2500, net_taxable: 5954.49, ir: 452.6, net: 8001.89, net_paid: 8001.89, employer_cnss: 538.8, employer_amo: 366.82,
    employer_family: 571.2, employer_tfp: 142.8, employer_total: 1619.62, total_cost: 10544.62, elements_taxable: 0,
    elements_exempt: 0, exempt_total: 0, cnss_base: 8925, pay_total: 8925, cimr_employee: 0, cimr_employer: 0, repayment_total: 0, expense_total: 0 },
};
