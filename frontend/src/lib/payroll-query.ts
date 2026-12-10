// Pure helpers for the payroll screens: the month shown, as "YYYY-MM" in the URL.

import { localeMeta, type Locale } from "@/i18n/config";

export type Period = { year: number; month: number };

export function parsePeriod(value: unknown, today = new Date()): Period {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})$/.exec(value) : null;
  if (match) {
    const year = Number(match[1]), month = Number(match[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return { year, month };
  }
  return { year: today.getFullYear(), month: today.getMonth() + 1 };
}

export function shiftPeriod({ year, month }: Period, delta: number): Period {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function periodKey({ year, month }: Period) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function monthLabel(period: Period, locale: Locale) {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, { month: "long", year: "numeric", numberingSystem: "latn" })
    .format(new Date(period.year, period.month - 1, 1));
}

/** The variable elements an HR manager can change on a draft payslip. */
export const SLIP_INPUTS = [
  "base_salary", "overtime_hours_25", "overtime_hours_50", "overtime_hours_100", "bonuses", "allowances_exempt",
  "paid_leave_days", "unpaid_hours", "sick_hours", "dependents", "cnss_days", "cimr_rate", "cimr_employer_rate",
  "mutual_employee", "mutual_employer",
] as const;
export type SlipInput = (typeof SLIP_INPUTS)[number];

/** Rates typed as percentages (6 for 6 %) and stored in Odoo as shares (0.06). */
export const PERCENT_INPUTS: ReadonlySet<string> = new Set(["cimr_rate", "cimr_employer_rate"]);
export const MAX_CIMR_PERCENT = 30;

/** A rate from Odoo shown as a percentage, without float noise: 0.078 -> "7.8". */
export function percentValue(share: number) {
  return String(Math.round(share * 10000) / 100);
}

/** A non-negative amount typed with a comma or a dot and spaces; null when empty or invalid. */
export function parseAmount(value: unknown): number | null {
  const raw = String(value ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** A percentage typed by the user (0 to max) as a share; null when empty or invalid. */
export function parsePercent(value: unknown, max = MAX_CIMR_PERCENT): number | null {
  const n = parseAmount(value);
  return n === null || n > max ? null : Math.round(n * 100) / 10000;
}

/** Months needed to repay an advance at a monthly instalment (the last one may be smaller). */
export function installmentCount(amount: number, installment: number) {
  if (!(amount > 0) || !(installment > 0)) return 0;
  return Math.ceil(Math.round((amount / installment) * 1000) / 1000);
}

/** Reads the form: numbers with a comma or a dot, never negative; integers for dependents and days. */
export function parseInputs(get: (name: string) => unknown): { values: Partial<Record<SlipInput, number>>; invalid: SlipInput[] } {
  const values: Partial<Record<SlipInput, number>> = {};
  const invalid: SlipInput[] = [];
  for (const key of SLIP_INPUTS) {
    const raw = String(get(key) ?? "").replace(/\s/g, "").replace(",", ".");
    if (raw === "") continue;
    if (PERCENT_INPUTS.has(key)) {
      const share = parsePercent(raw);
      if (share === null) invalid.push(key);
      else values[key] = share;
      continue;
    }
    const n = Number(raw);
    const integer = key === "dependents" || key === "cnss_days";
    if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n)) || (key === "cnss_days" && n > 26) || (key === "dependents" && n > 6)) {
      invalid.push(key);
    } else values[key] = n;
  }
  return { values, invalid };
}
