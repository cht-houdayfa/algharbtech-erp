import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";

// Private schools, served by the algharb_school_ma addon. No demo data: it needs Odoo.

export type Year = { id: number; name: string; date_start: string; date_end: string };
export type Level = { id: number; name: string; cycle: "preschool" | "primary" | "middle" | "high"; sequence: number; tuition: number; registration: number; active: boolean };
export type SchoolClass = { id: number; name: string; year_id: number; year_name: string; level_id: number; level_name: string; capacity: number; teacher: string; students: number };
export type VatChoice = "0" | "10" | "20";
export type SchoolSettings = {
  transport_fee: number; canteen_fee: number; sibling_discount: number; vat_tuition: VatChoice; vat_transport: VatChoice; vat_canteen: VatChoice;
  // With the parents' portal (algharb_school_portal_ma): the school's CMI merchant account (the store key is never sent).
  cmi_client_id?: string; cmi_key_set?: boolean; cmi_live?: boolean;
};
export type ParentAccess = { state: "none" | "invited" | "active" | "revoked"; login: string; last_login: string | null };

export type Overview = {
  year: Year | null; students: number; unassigned: number; families: number; classes: SchoolClass[];
  boys: number; girls: number; transport: number; canteen: number; receivable: number; overdue: number;
  month: string; month_billed: number; month_invoices: number; families_to_bill: number; currency: string; manager: boolean;
  rolls_taken: number; absent_today: number; late_today: number;
};
export type Setup = { years: Year[]; year_id: number | null; levels: Level[]; classes: SchoolClass[]; settings: SchoolSettings; manager: boolean; currency: string };

export type Student = {
  id: number; name: string; name_latin: string; massar_code: string; birth_date: string | null; gender: "" | "female" | "male";
  class_id: number | null; class_name: string; level_name: string; year_name: string; guardian_id: number; guardian_name: string;
  guardian_phone: string; enrolment_date: string; state: "enrolled" | "left"; leave_date: string | null;
  transport: boolean; canteen: boolean; scholarship: number; note: string;
};
export type Charge = {
  id: number; month: string; kind: FeeKind; kind_label: string; amount: number; discount: number; net: number;
  invoice: string; invoice_id: number | null; invoice_state: string; payment_state: string;
};
export type StudentDetail = Student & {
  guardian: { id: number; name: string; phone: string; email: string };
  siblings: { id: number; name: string; class_name: string }[]; charges: Charge[];
  absences: { date: string; kind: "absent" | "late"; justified: boolean; reason: string }[];
  absent: number; unjustified: number; late: number; terms: { term: Term; average: number | null }[];
};

export type FeeKind = "registration" | "tuition" | "transport" | "canteen";
export type BillingLine = { student: string; class_name: string; kind: FeeKind; kind_label: string; amount: number; discount: number; net: number; vat: VatChoice };
export type BilledInvoice = { id: number; name: string; partner_id: number; partner: string; total: number; residual: number; payment_state: string; date: string };
export type Billing = {
  month: string; error: string | null; total: number; currency: string; invoices: BilledInvoice[];
  families: { guardian_id: number; guardian_name: string; total: number; lines: BillingLine[] }[];
};

export type FamilyRow = { id: number; name: string; phone: string; balance: number; overdue: number; children: { id: number; name: string; class_name: string; state: string }[] };
export type Family = {
  id: number; name: string; phone: string; email: string; lang: string; children: Student[]; balance: number; overdue: number;
  invoices: { id: number; name: string; date: string; due: string | null; origin: string; refund: boolean; total: number; residual: number; payment_state: string }[];
  payments: { id: number; name: string; date: string; amount: number; journal: string; memo: string }[];
  journals: { id: number; name: string; type: "cash" | "bank" }[]; currency: string; reminded_on: string | null;
  parent?: ParentAccess;
};

const M = "algharb.student";

export const getOverview = (locale: Locale, key: string) => odoo<Overview>(key, M, "algharb_school_overview", {}, locale);
export const getSetup = (locale: Locale, key: string, yearId?: number) =>
  odoo<Setup>(key, M, "algharb_school_setup", yearId ? { year_id: yearId } : {}, locale);
export const listStudents = (locale: Locale, key: string, search: string, classId: number | null, state: "enrolled" | "left" | "all") =>
  odoo<Student[]>(key, M, "algharb_school_students", { search, class_id: classId ?? false, state }, locale);
export const getStudent = (locale: Locale, key: string, id: number) => odoo<StudentDetail>(key, M, "algharb_school_student_detail", { student_id: id }, locale);
export const getBilling = (locale: Locale, key: string, month: string) => odoo<Billing>(key, M, "algharb_school_billing", { month }, locale);
export const listFamilies = (locale: Locale, key: string, search: string) => odoo<FamilyRow[]>(key, M, "algharb_school_families", { search }, locale);
export const getFamily = (locale: Locale, key: string, id: number) => odoo<Family>(key, M, "algharb_school_family", { partner_id: id }, locale);

export type Term = "1" | "2";
export type RollStatus = "present" | "absent" | "late";
export type Roll = {
  class: SchoolClass; date: string; taken: boolean; taken_by: string;
  pupils: { id: number; name: string; status: RollStatus; justified: boolean; reason: string }[];
  recent: { date: string; absent: number; late: number }[];
};
export type Subject = { id: number; name: string; level_id: number; coefficient: number; sequence: number; active: boolean };
export type Gradebook = {
  class: SchoolClass; term: Term; tests: number; subjects: Subject[]; subject_id: number | null;
  pupils: { id: number; name: string; marks: (number | null)[]; average: number | null }[];
};
export type Mention = "excellent" | "very_good" | "good" | "fair" | "insufficient";
export type Results = {
  class: SchoolClass; term: Term; subjects: { id: number; name: string; coefficient: number }[];
  pupils: { id: number; name: string; average: number | null; rank: number | null; mention: Mention | null; remark: string; subjects: Record<string, number | null> }[];
  stats: { count?: number; best?: number | null; lowest?: number | null; class_average?: number | null };
  published?: boolean; can_publish?: boolean;
};

export const getRoll = (locale: Locale, key: string, classId: number, date: string) => odoo<Roll>(key, M, "algharb_school_roll", { class_id: classId, date }, locale);
export const getGradebook = (locale: Locale, key: string, classId: number, term: Term, subjectId: number | null) =>
  odoo<Gradebook>(key, M, "algharb_school_gradebook", { class_id: classId, term, subject_id: subjectId ?? false }, locale);
export const getResults = (locale: Locale, key: string, classId: number, term: Term) => odoo<Results>(key, M, "algharb_school_results", { class_id: classId, term }, locale);
