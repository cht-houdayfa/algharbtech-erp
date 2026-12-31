import "server-only";
import type { Locale } from "@/i18n/config";
import type { ExpenseCategory } from "./selfservice-codes";
import { odoo } from "./odoo";

// Employee self-service and approval chains, served by algharb_requests_ma and algharb_workflow_ma.

export type RequestState = "pending" | "returned" | "approved" | "rejected" | "cancelled";
export type RequestRow = {
  id: number; name: string; code: string; type: string; employee_id: number; employee: string; state: RequestState;
  date_from: string | null; date_to: string | null; days: number; event: string; note: string; lang: string;
  file_name: string; created: string; waiting_for: string[]; can_refuse: boolean;
  amount: number; months: number; installment: number; hour_from: number; hour_to: number; hours: number;
};
/** What the clock-in records say about a day; worked and extra are in minutes. */
export type Clocked = { first_in: string; last_out: string; worked: number; extra: number | null };
export type MoneyLimits = { advance_max: number; loan_monthly_max: number; repayable: number; running: ("advance" | "loan")[] };
export type MyAdvance = { id: number; kind: "advance" | "loan"; date: string; amount: number; installment: number; repaid: number; remaining: number; state: "running" | "done" };
export type Balance = { balance: number; accrued: number; opening: number; taken: number; pending: number; since: string | null; annual: number };
export type Info = {
  employee: { id: number; name: string; job: string; company: string } | null; balance: Balance | null;
  requests: RequestRow[]; payslips: { id: number; month: string; net: number }[]; types: { code: string; name: string }[];
  to_approve: number; is_hr: boolean; advances: MyAdvance[]; limits: MoneyLimits | null;
};
export type ApproverKind = "manager" | "department" | "hr" | "accounting" | "director" | "user";
export type Detail = RequestRow & {
  steps: { kind: ApproverKind; state: "waiting" | "pending" | "done"; who: string; escalated: boolean; at: string | null }[];
  history: { action: "send" | "approve" | "reject" | "return" | "cancel"; who: string; note: string; at: string }[];
  mine: boolean; can_decide: boolean; lines: ExpenseLine[];
  reimbursement: { month: string | null; paid: boolean } | null;
  overtime: { split: Record<"25" | "50" | "100", number>; clocked: Clocked | null; month: string | null; paid: boolean; removed: boolean } | null;
};
export type ExpenseLine = { id: number; date: string; category: ExpenseCategory; amount: number; note: string; file_name: string };
export type InboxRow = RequestRow & { balance: number | null; away: string[]; clocked: Clocked | null };
export type Substitute = {
  standing: number | false; people: { id: number; name: string }[];
  periods: { id: number; delegate: string; date_from: string; date_to: string }[];
};
export type EmployeeRow = {
  id: number; name: string; job: string; manager_id: number | false; manager: string; phone: string; email: string;
  state: "none" | "invited" | "active"; staff: boolean; login: string; balance: number; since: string | null; hired: string | null;
};
export type ChainStep = { kind: ApproverKind; user_id: number | false; min_days: number; min_amount: number; remind_hours: number };
export type Chains = {
  types: { id: number; code: string; name: string; active: boolean; can_refuse: boolean; steps: ChainStep[] }[];
  users: { id: number; name: string }[]; can_edit: boolean; advance_max_salaries: number; weekly_rest: "4" | "5" | "6";
};
export type Holiday = { id: number; name: string; date: string };

const call = <T>(key: string, locale: Locale, method: string, params: Record<string, unknown> = {}) =>
  odoo<T>(key, "algharb.self", method, params, locale);

export const getInfo = (key: string, locale: Locale) => call<Info>(key, locale, "algharb_info");
export const getDetail = (key: string, locale: Locale, request_id: number) => call<Detail>(key, locale, "algharb_detail", { request_id });
export const getInbox = (key: string, locale: Locale) => call<InboxRow[]>(key, locale, "algharb_inbox");
export const getSubstitute = (key: string, locale: Locale) => call<Substitute>(key, locale, "algharb_substitute");
export const getHrRequests = (key: string, locale: Locale) => call<RequestRow[]>(key, locale, "algharb_hr_requests");
export type HrEmployees = {
  rows: EmployeeRow[]; total: number; page: number; page_size: number; departments: { id: number; name: string }[];
};
export const getHrEmployees = (key: string, locale: Locale, params: { q?: string; department_id?: number; account?: string; page?: number }) =>
  call<HrEmployees>(key, locale, "algharb_hr_employees", params);
export const getChains = (key: string, locale: Locale) => call<Chains>(key, locale, "algharb_hr_types");
export const getHolidays = (key: string, locale: Locale, year: number) => call<Holiday[]>(key, locale, "algharb_hr_holidays", { year });
