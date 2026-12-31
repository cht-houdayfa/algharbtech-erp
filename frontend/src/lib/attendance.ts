import "server-only";
import type { Locale } from "@/i18n/config";
import { EMPLOYEE_PAGE_SIZE, type EmployeeFilters } from "./employee-query";
import { odoo } from "./odoo";

// Attendance screens and the phone clock page, served by the algharb_attendance_ma addon.

export type Status = "present" | "incomplete" | "absent" | "off" | "holiday" | "leave" | "expected";
export type Features = { devices: boolean; mobile: boolean };
export type DayRow = {
  date: string; status: Status; first_in: string; last_out: string; worked: number; late: number; early: number;
  extra: number; missing: number; scheduled: number;
};
export type Overview = {
  date: string; today: string; rows: (DayRow & { employee_id: number; employee: string; job: string })[];
  features: Features; unknown: { code: string; count: number }[]; pending: number; has_schedule: boolean;
  employees: { id: number; name: string }[];
};
export type MonthRow = {
  employee_id: number; employee: string; present: number; absent: number; incomplete: number; late_days: number;
  late: number; early: number; worked: number; extra: number;
};
export type Reading = { id: number; time: string; date: string; origin: Origin; direction: "" | "in" | "out"; site: string; distance: number };
export type Origin = "file" | "device" | "phone" | "correction";
export type EmployeeMonth = { employee: { id: number; name: string }; days: (DayRow & { punches: Reading[] })[] };
export type Correction = {
  id: number; employee_id: number; employee: string; kind: "add" | "void"; at: string; direction: "" | "in" | "out";
  reason: string; state: "requested" | "approved" | "rejected"; requested_by: string; decided_by: string;
};
export type Schedule = { id: number; name: string; start: number; end: number; break: number; grace: number; days: number[]; default: boolean };
export type EmployeeRow = {
  id: number; name: string; job: string; department: string; schedule_id: number | false; codes: string[];
  mobile: boolean; phone_registered: boolean;
};
export type Employees = {
  rows: EmployeeRow[]; total: number; page: number; page_size: number;
  counts: { all: number; no_code: number; mobile: number };
  features: Features; schedules: Schedule[]; departments: { id: number; name: string }[];
};
export type Setup = {
  features: Features; schedules: Schedule[];
  sites: { id: number; name: string; latitude: number; longitude: number; radius: number }[];
  sources: { id: number; name: string; last_seen: string | null }[];
};
export type ClockInfo = {
  name: string; company: string; enabled: boolean; consent: boolean; other_phone: boolean; months: number;
  punches: { time: string; direction: "" | "in" | "out" }[]; next: "in" | "out"; requests: Correction[];
};

const MODEL = "algharb.attendance";
const call = <T>(key: string, method: string, params: Record<string, unknown>, locale: Locale) =>
  odoo<T>(key, MODEL, method, params, locale);

export const getOverview = (key: string, locale: Locale, date?: string) => call<Overview>(key, "algharb_day", { date: date ?? null }, locale);
export const getMonth = (key: string, locale: Locale, year: number, month: number) =>
  call<{ rows: MonthRow[] }>(key, "algharb_month", { year, month }, locale);
export const getEmployeeMonth = (key: string, locale: Locale, employee_id: number, year: number, month: number) =>
  call<EmployeeMonth>(key, "algharb_employee_month", { employee_id, year, month }, locale);
export const getCorrections = (key: string, locale: Locale) => call<{ rows: Correction[] }>(key, "algharb_corrections", {}, locale);
export const getEmployees = (key: string, locale: Locale, filters: EmployeeFilters, page: number) =>
  call<Employees>(key, "algharb_employees", { filters, page, limit: EMPLOYEE_PAGE_SIZE }, locale);
export const getSetup = (key: string, locale: Locale) => call<Setup>(key, "algharb_setup", {}, locale);
export const getClockInfo = (key: string, locale: Locale, phone_id = "") =>
  odoo<ClockInfo>(key, "algharb.attendance.clock", "algharb_info", { phone_id }, locale);
