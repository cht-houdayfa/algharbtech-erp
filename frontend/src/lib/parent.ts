import type { ParentLive } from "./bus-types";
import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";
import type { Announcement, ChequeState, FamilyPlan, ContractContent, ContractState, DocKind, BusDay, RideChange, RideSkip, RouteChoice, CalendarEntry, HealthRecord, InsuranceInfo, CompetencyBlock, CoverState, DiaryEntry, Exam, FamilyMessage, Incident, InfirmaryVisit, PupilExit, Mention, Term, Distinction, GradeCell, RiskReason, Owed, PaymentSplit } from "./school";

// The parents' area (algharb_school_portal_ma): the guardian's portal user sees only their own children.

const M = "algharb.school.parent";

export type TermResult = { term: Term; published: false } | { term: Term; published: true; average: number | null; scale?: number; rank: number | null; size: number; mention: Mention | null; distinction?: Distinction | null };
export type ParentChild = {
  id: number; name: string; class_name: string; level_name: string; year_name: string; state: "enrolled" | "left";
  terms: TermResult[]; absent: number; unjustified: number; late: number; health_todo?: boolean;
};
export type ParentHome = {
  name: string; school: string; school_email: string; school_phone: string; children: ParentChild[];
  balance: number; overdue: number; next_due: string | null; currency: string; card: boolean;
  homework_due?: number; unread?: number; news?: Announcement[]; contracts_todo?: { id: number; child: string; year: string }[];
};
export type ReportCard = {
  scale?: number; tests?: number; distinction?: Distinction | null;
  subjects: { name: string; coefficient: number; marks: (number | null)[]; average: number | null; rank: number | null }[];
  average: number | null; rank: number | null; size: number; mention: Mention | null;
  class_average: number | null; best: number | null; lowest: number | null; remark: string;
  competencies?: CompetencyBlock[];
};
export type ChildDetail = Omit<ParentChild, "terms"> & {
  teacher: string; terms: TermResult[]; term: Term | null; card: ReportCard | null;
  absences: { date: string; kind: "absent" | "late"; justified: boolean; reason: string; can_explain?: boolean;
    reason_state?: "asked" | "accepted" | "refused" | null; family_reason?: string; answer?: string }[];
  life?: {
    incidents: Pick<Incident, "id" | "date" | "kind" | "description" | "measure" | "exclusion_from" | "exclusion_days" | "decision_note">[];
    exits: Pick<PupilExit, "id" | "out_at" | "back_at" | "reason" | "picked_by" | "relation">[];
    visits: InfirmaryVisit[];
  };
};
export type ParentInvoice = {
  id: number; name: string; date: string; due: string | null; origin: string; refund: boolean; total: number;
  residual: number; payment_state: string; late: boolean; pending_card: boolean;
  /** On a credit note: the invoice it corrects, and why. */
  original?: string; reason?: string;
};
export type ParentAccount = {
  name: string; school: string; currency: string; balance: number; overdue: number; card: boolean;
  invoices: ParentInvoice[];
  payments: { id: number; name: string; date: string; amount: number; journal: string; memo: string; split?: PaymentSplit[] }[];
  plan?: FamilyPlan;
  owed?: Owed[];
  cheques?: { id: number; bank: string; number: string; amount: number; due_date: string; state: ChequeState; open_bounce: boolean; deposited_on: string | null }[];
};
export type CardForm = { url: string; fields: Record<string, string> };
export type CardStatus = { invoice: string; state: "" | "pending" | "done" | "declined" | "failed"; residual: number; paid: boolean; error: string };

export const getParentHome = (locale: Locale, key: string) => odoo<ParentHome>(key, M, "algharb_parent_home", {}, locale);
export const getChild = (locale: Locale, key: string, id: number, term?: string) =>
  odoo<ChildDetail>(key, M, "algharb_parent_child", { student_id: id, term: term || false }, locale);
export const getParentAccount = (locale: Locale, key: string) => odoo<ParentAccount>(key, M, "algharb_parent_account", {}, locale);
export const getCardStatus = (locale: Locale, key: string, invoiceId: number) =>
  odoo<CardStatus>(key, M, "algharb_parent_card_status", { invoice_id: invoiceId }, locale);
export const startCardSplit = (locale: Locale, key: string, items: { student_id: number; kind: string }[], okUrl: string, failUrl: string, callbackUrl: string) =>
  odoo<CardForm>(key, M, "algharb_parent_card_start_split", { items, lang: locale, ok_url: okUrl, fail_url: failUrl, callback_url: callbackUrl }, locale);
export const startCard = (locale: Locale, key: string, invoiceId: number, okUrl: string, failUrl: string, callbackUrl: string) =>
  odoo<CardForm>(key, M, "algharb_parent_card_start", { invoice_id: invoiceId, lang: locale, ok_url: okUrl, fail_url: failUrl, callback_url: callbackUrl }, locale);

export type ParentDiary = { id: number; name: string; class_name: string; week_start: string; week_end: string; today: string;
  entries: DiaryEntry[]; homework: DiaryEntry[]; exams?: Omit<Exam, "crowded">[];
  changes?: { date: string; start: string; end: string; subject_name: string; state: CoverState }[]; calendar?: CalendarEntry[] };
export type ParentMessages = { school: string; announcements: Announcement[]; messages: FamilyMessage[]; children: { id: number; name: string }[] };

export const getParentDiary = (locale: Locale, key: string, childId: number, week?: string) =>
  odoo<ParentDiary>(key, M, "algharb_parent_diary", { student_id: childId, week: week || false }, locale);
export const getParentMessages = (locale: Locale, key: string) => odoo<ParentMessages>(key, M, "algharb_parent_messages", {}, locale);

/** The child's bus one way: the stop's time is the pick-up in the morning and the drop-off in the afternoon. */
export type ParentTrip = { route: string; stop: string; time: string; start: string; end: string; bus: string; plate: string;
  driver: string; driver_phone: string; attendant: string };
/** A stop at the family's door: whether the bus knows where it is, and whether the family's position waits for the office. */
export type ParentDoor = { stop_id: number; name: string; route: string; located: boolean; proposed: boolean };
export type ParentServices = {
  week_start: string; week_end: string; today: string; meal_price: number; currency: string; skip_minutes?: number;
  /** Routes and stops a one-day change may go to (shared stops and the family's own door). */
  routes?: RouteChoice[];
  menus: { date: string; starter: string; main: string; dessert: string; note: string }[];
  children: {
    id: number; name: string; class_name: string; allergies: string;
    transport: { to_school: ParentTrip | null; home: ParentTrip | null; waiting: boolean; week?: BusDay[]; skips?: RideSkip[];
      changes?: RideChange[]; doors?: ParentDoor[] } | null;
    canteen: { plan: "month" | "meal"; meals: number } | null;
  }[];
};
export const getParentServices = (locale: Locale, key: string, week?: string) =>
  odoo<ParentServices>(key, M, "algharb_parent_services", { week: week || false }, locale);
export const getParentBusLive = (locale: Locale, key: string) => odoo<ParentLive>(key, M, "algharb_parent_bus_live", {}, locale);

// What the teachers noticed during lessons: positive first, never compared with the class.
export type ParentObservations = {
  child: { id: number; name: string }; date_from: string; week_from: string;
  positives: { id: number; name: string; icon: string; week: number; period: number }[];
  notes: { id: number; date: string; name: string; icon: string; polarity: "negative" | "neutral"; subject: string; note: string }[];
};
export const getParentObservations = (locale: Locale, key: string, childId: number) =>
  odoo<ParentObservations>(key, M, "algharb_parent_observations", { student_id: childId }, locale);

export const getParentHealth = (locale: Locale, key: string, childId: number) =>
  odoo<HealthRecord>(key, M, "algharb_parent_health", { student_id: childId }, locale);

export type ParentContract = { id: number; student_id: number; child: string; year: string; state: ContractState; issued_on: string | null;
  signed_on: string | null; signer_name: string; sign_method: "portal" | "paper" | null };
export type ParentContractDetail = ParentContract & { content: ContractContent; clauses: string; hash: string; lang: string };
export type ParentDocs = {
  requests: { id: number; student_id: number; child: string; kind: DocKind; kind_label: string; note: string; status: "open" | "done" | "cancelled";
    requested_on: string; deadline: string; done_on: string | null }[];
  children: { id: number; name: string }[]; kinds: DocKind[];
};
export const getParentContracts = (locale: Locale, key: string) => odoo<ParentContract[]>(key, M, "algharb_parent_contracts", {}, locale);
export const getParentContract = (locale: Locale, key: string, id: number) =>
  odoo<ParentContractDetail>(key, M, "algharb_parent_contract", { contract_id: id }, locale);
export type ParentInsurance = InsuranceInfo & { known: boolean; currency: string; children: { id: number; child: string; year: string; fee: number }[] };
export const getParentInsurance = (locale: Locale, key: string) => odoo<ParentInsurance>(key, M, "algharb_parent_insurance", {}, locale);
export const getParentDocs = (locale: Locale, key: string) => odoo<ParentDocs>(key, M, "algharb_parent_docs", {}, locale);

export type ParentMarks = {
  term: Term; scale: number; tests: number; activity: boolean; oral: boolean;
  subjects: { id: number; name: string; coefficient: number; validated: boolean; cells: (GradeCell | null)[]; activity: number | null; oral: number | null; average: number | null }[];
  progress: { name: string; t1: number | null; t2: number | null }[];
  risks: { term: Term; reason: RiskReason; average: number | null; previous: number | null }[];
};
export const getParentMarks = (locale: Locale, key: string, id: number, term?: string) =>
  odoo<ParentMarks>(key, M, "algharb_parent_marks", { student_id: id, term: term || false }, locale);
