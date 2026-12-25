import type { Locale } from "@/i18n/config";
import { odoo } from "@/lib/odoo";

// Teachers paid by the hour (algharb_school_hr_ma). The director only.
export type PayMode = "monthly" | "hourly" | "fees";
export type TeacherPay = { mode: PayMode; rate: number };
export type HoursRow = {
  id: number; teacher_id: number; name: string; month: string; until: string; state: "draft" | "approved"; mode: PayMode;
  rate: number; hours: number; amount: number; ir_rate: number | null; ir_amount: number; net: number; currency: string; payslip_id: number | false;
};
export type HoursLine = {
  id: number; kind: "lesson" | "missed" | "cover" | "extra"; date: string; start: string; end: string; hours: number;
  counted: boolean; class_name: string; subject_name: string; note: string;
};
export type HoursStatement = HoursRow & { lines: HoursLine[] };
export type HoursMonth = { month: string; ir_rate: number | null; rows: HoursRow[] };

const M = "algharb.student";

/** False for anyone but the director, and when the school staff module is not installed. */
export const payEnabled = (locale: Locale, key: string) =>
  odoo<boolean>(key, M, "algharb_school_teacher_pay_enabled", {}, locale).catch(() => false);
export const getTeacherPay = (locale: Locale, key: string, teacherId: number) =>
  odoo<TeacherPay>(key, M, "algharb_school_teacher_pay", { teacher_id: teacherId }, locale).catch(() => null);
export const getHoursMonth = (locale: Locale, key: string, month: string) =>
  odoo<HoursMonth>(key, M, "algharb_school_hours", { month: month || false }, locale);
export const getHoursStatement = (locale: Locale, key: string, teacherId: number, month: string) =>
  odoo<HoursStatement>(key, M, "algharb_school_hours_detail", { teacher_id: teacherId, month: month || false }, locale);
