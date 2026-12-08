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
  "paid_leave_days", "unpaid_hours", "sick_hours", "dependents", "cnss_days",
] as const;
export type SlipInput = (typeof SLIP_INPUTS)[number];

/** Reads the form: numbers with a comma or a dot, never negative; integers for dependents and days. */
export function parseInputs(get: (name: string) => unknown): { values: Partial<Record<SlipInput, number>>; invalid: SlipInput[] } {
  const values: Partial<Record<SlipInput, number>> = {};
  const invalid: SlipInput[] = [];
  for (const key of SLIP_INPUTS) {
    const raw = String(get(key) ?? "").replace(/\s/g, "").replace(",", ".");
    if (raw === "") continue;
    const n = Number(raw);
    const integer = key === "dependents" || key === "cnss_days";
    if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n)) || (key === "cnss_days" && n > 26) || (key === "dependents" && n > 6)) {
      invalid.push(key);
    } else values[key] = n;
  }
  return { values, invalid };
}
