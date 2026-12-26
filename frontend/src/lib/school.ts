import type { CrewMember } from "./bus-types";
import "server-only";
import type { Direction, GuardianRelation, Payer } from "./school-query";
import type { Locale } from "@/i18n/config";
import { odoo } from "./odoo";

// Private schools, served by the algharb_school_ma addon. No demo data: it needs Odoo.

export type Year = { id: number; name: string; date_start: string; date_end: string; state?: "open" | "closed" };
export type Level = { id: number; name: string; cycle: "preschool" | "primary" | "middle" | "high"; sequence: number; tuition: number; registration: number; insurance: number; active: boolean;
  next_level_id: number | null; next_level_name: string; last_level: boolean; reregistration: number };
/** A level without a next one yet, and what usually follows it. */
export type NextLevelProposal = { id: number; name: string; kind: "next" | "last" | "missing" | "choose" | "unknown"; next_level_id: number | null; missing: string };
export type SchoolClass = { id: number; name: string; year_id: number; year_name: string; level_id: number; level_name: string; capacity: number; teacher: string; students: number;
  main_teacher_id?: number | null; room_id?: number | null; room_name?: string };
export type VatChoice = "0" | "10" | "20";
export type SchoolSettings = {
  transport_fee: number; canteen_fee: number; sibling_discount: number; vat_tuition: VatChoice; vat_transport: VatChoice; vat_canteen: VatChoice; vat_insurance: VatChoice; pass_average: number;
  // With the parents' portal (algharb_school_portal_ma): the school's CMI merchant account (the store key is never sent).
  cmi_client_id?: string; cmi_key_set?: boolean; cmi_live?: boolean;
};
export type InviteLink = { expires: string; sent_at: string | null } | null;
export type ParentAccess = { state: "none" | "invited" | "active" | "revoked"; login: string; last_login: string | null; invite?: InviteLink };

export type Overview = {
  year: Year | null; students: number; unassigned: number; families: number; classes: SchoolClass[];
  boys: number; girls: number; transport: number; canteen: number; receivable: number; overdue: number;
  month: string; month_billed: number; month_invoices: number; families_to_bill: number; currency: string; manager: boolean;
  rolls_taken: number; absent_today: number; late_today: number;
};
export type Setup = { years: Year[]; year_id: number | null; levels: Level[]; classes: SchoolClass[]; settings: SchoolSettings; manager: boolean; currency: string;
  teachers?: Named[]; rooms?: Named[]; next_levels?: NextLevelProposal[] };
export type Named = { id: number; name: string };

export type Student = {
  id: number; name: string; name_latin: string; massar_code: string; birth_date: string | null; gender: "" | "female" | "male";
  class_id: number | null; class_name: string; level_name: string; year_name: string; guardian_id: number; guardian_name: string;
  guardian_phone: string; enrolment_date: string; state: "enrolled" | "left"; leave_date: string | null;
  transport: boolean; canteen: boolean; scholarship: number; note: string;
  route_id?: number | null; route_name?: string; stop_id?: number | null; stop_name?: string;
  return_route_id?: number | null; return_route_name?: string; return_stop_id?: number | null; return_stop_name?: string;
  canteen_plan?: "month" | "meal"; allergies?: string;
};
export type Charge = {
  id: number; month: string; kind: FeeKind; kind_label: string; amount: number; discount: number; net: number; credited?: number;
  invoice: string; invoice_id: number | null; invoice_state: string; payment_state: string;
};
export type StudentDetail = Student & {
  guardian: { id: number; name: string; phone: string; email: string } & Partial<Guardians>;
  siblings: { id: number; name: string; class_name: string }[]; charges: Charge[];
  absences: { date: string; kind: "absent" | "late"; justified: boolean; reason: string }[];
  absent: number; unjustified: number; late: number; terms: { term: Term; average: number | null; scale?: number; distinction?: Distinction | null }[];
  leavings: LeavingCertificate[];
  history: { year_name: string; class_name: string; level_name: string; average: number | null; rank: number | null; size: number; decision: Decision; decision_label: string; next_class_name: string }[];
};

export type LeavingCertificate = { id: number; number: string; leave_date: string; issued_on: string; issued_by: string };

export type FeeKind = "registration" | "insurance" | "tuition" | "transport" | "canteen";
export type BillingLine = { student: string; class_name: string; kind: FeeKind; kind_label: string; amount: number; discount: number; net: number; vat: VatChoice; meals?: number; month?: string };
export type BilledInvoice = { id: number; name: string; partner_id: number; partner: string; total: number; residual: number; payment_state: string; date: string };
export type Billing = {
  month: string; error: string | null; total: number; currency: string; invoices: BilledInvoice[];
  families: { guardian_id: number; guardian_name: string; total: number; lines: BillingLine[] }[];
};

export type FamilyRow = { id: number; name: string; phone: string; balance: number; overdue: number; children: { id: number; name: string; class_name: string; state: string }[] };
/** The day's "remind every family", which Odoo works through in the background. */
export type RemindRun = {
  state: "running" | "done"; total: number; left: number; sent: number; recent: number; skipped: number;
  no_email: string[]; failed: string[]; by: string; started_on: string;
};
/** The fee of an invoice line ("other": a line no school fee created, e.g. a bank's fee). */
export type LineKind = FeeKind | "other";
/** What a family still owes for one pupil and one fee (student_id 0: not a pupil's fee). */
export type Owed = {
  student_id: number; student: string; kind: LineKind; label: string; residual: number; overdue: number;
  lines: { invoice: string; label: string; due: string | null; residual: number }[];
};
/** What one payment settled, by pupil and fee. */
export type PaymentSplit = { student: string; kind: LineKind; label: string; amount: number };
export type Guardians = {
  relation: GuardianRelation | ""; cin: string; payer: Payer; payer_address: string; billed_name: string;
  second: { name: string; relation: GuardianRelation | ""; phone: string; email: string; cin: string };
  other: { name: string; phone: string; email: string; cin: string };
};
export type Promised = {
  id: number; date: string; amount: number; received: number; note: string; by: string;
  status: "pending" | "kept" | "broken" | "replaced" | "cancelled";
};
export type Family = {
  id: number; name: string; phone: string; email: string; lang: string; children: Student[]; balance: number; overdue: number;
  invoices: { id: number; name: string; date: string; due: string | null; origin: string; refund: boolean; original?: string; reason?: string; total: number; residual: number; payment_state: string }[];
  payments: { id: number; name: string; date: string; amount: number; journal: string; memo: string; split?: PaymentSplit[] }[];
  owed?: Owed[];
  journals: { id: number; name: string; type: "cash" | "bank" }[]; currency: string; reminded_on: string | null;
  reminder_text?: string; reminder_phone?: string; promises?: Promised[];
  reminders?: { date: string; by: string; channel: "email" | "whatsapp"; amount: number }[];
  parent?: ParentAccess; parent2?: (ParentAccess & { name: string; email: string; phone: string }) | null; plan?: FamilyPlan; plan_settings?: PlanSettings; cheques?: Cheque[]; guardians?: Guardians;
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
export const getRemindRun = (locale: Locale, key: string) => odoo<RemindRun | false>(key, M, "algharb_school_remind_status", {}, locale);
export const getFamily = (locale: Locale, key: string, id: number) => odoo<Family>(key, M, "algharb_school_family", { partner_id: id }, locale);

export type Term = "1" | "2";
export type RollStatus = "present" | "absent" | "late";
export type Roll = {
  class: SchoolClass; date: string; taken: boolean; taken_by: string;
  pupils: { id: number; name: string; status: RollStatus; justified: boolean; reason: string; health?: string[]; severe?: boolean }[];
  recent: { date: string; absent: number; late: number }[];
};
export type Subject = { id: number; name: string; level_id: number; coefficient: number; sequence: number; active: boolean };
export type GradeCell = import("./marks").GradeCell;
export type MarkbookState = "open" | "submitted" | "validated";
export type Markbook = {
  state: MarkbookState; deadline: string | null; late: boolean; submitted_by: string; submitted_on: string | null;
  validated_by: string; validated_on: string | null; can_edit: boolean; needs_reason: boolean; can_submit: boolean;
  can_validate: boolean; can_reopen: boolean;
  log: { pupil: string; kind: "test" | "activity" | "oral"; test: number; before: string; after: string; reason: string; user: string; on: string | null }[];
};
export type GradebookPupil = {
  id: number; name: string; cells: (GradeCell | null)[]; activity: GradeCell | null; oral: GradeCell | null;
  marks: (number | null)[]; average: number | null;
};
export type Gradebook = {
  class: SchoolClass; term: Term; tests: number; scale: number; activity: boolean; oral: boolean; absent_zero: boolean;
  subjects: Subject[]; subject_id: number | null; pupils: GradebookPupil[]; missing: number; makeup_pending: number;
  markbook: Markbook | null;
};
export type Distinction = "honour" | "congrats" | "encourage" | "warning" | "reprimand";
export type RiskReason = "low" | "drop";
export type CouncilPupil = {
  id: number; name: string; average: number | null; rank: number | null; mention: Mention | null; previous: number | null;
  delta: number | null; suggested: Distinction | null; distinction: Distinction | null; remark: string; absent: number;
  unjustified: number; late: number; incidents: number; risk: RiskReason[]; subjects: Record<string, number | null>;
};
export type Council = {
  class: SchoolClass; term: Term; scale: number;
  council: { date: string | null; attendees: string; notes: string; state: "draft" | "closed"; closed_by: string; closed_on: string | null };
  can_close: boolean; markbooks: { id: number; name: string; state: MarkbookState; has_marks: boolean }[];
  pupils: CouncilPupil[];
  subjects: { id: number; name: string; coefficient: number; average: number | null; success: number | null; best: number | null; lowest: number | null }[];
  stats: { count?: number; class_average?: number | null; best?: number | null; lowest?: number | null; success?: number | null;
    pass_mark?: number | null; distribution?: number[]; distinctions?: Record<Distinction, number> };
  published?: boolean; can_publish?: boolean;
};
export type MarksAnalysis = {
  year: string; term: Term; pass_average: number; levels: { id: number; name: string }[]; level_id: number | null;
  classes: { id: number; name: string; level_id: number; level_name: string; scale: number; pupils: number; count: number;
    average: number | null; success: number | null; best: number | null; lowest: number | null; distribution: number[];
    previous: number | null; validated: number; subjects: number }[];
  subjects: { level_id: number; level_name: string; subject: string; scale: number; classes: { class: string; average: number | null; success: number | null }[] }[];
  teachers: { teacher: string; subject: string; class: string; scale: number; average: number | null; success: number | null; count: number }[];
  risks: { id: number; name: string; class: string; scale: number; average: number | null; previous: number | null; reasons: RiskReason[] }[];
};
export type AssessmentSettings = {
  levels: { id: number; name: string; cycle: string; tests: number; scale: "auto" | "10" | "20"; effective_scale: number;
    activity_weight: number; oral_weight: number; subjects: { id: number; name: string; tests: number }[] }[];
  years: { id: number; name: string; deadline_1: string | null; deadline_2: string | null }[];
  rules: { absent_zero: boolean; honour: number; congrats: number; encourage: number; warning: number; risk_floor: number;
    risk_drop: number; risk_family: boolean; pass_average: number };
  manager: boolean;
};
export type Mention = "excellent" | "very_good" | "good" | "fair" | "insufficient";

export const getRoll = (locale: Locale, key: string, classId: number, date: string) => odoo<Roll>(key, M, "algharb_school_roll", { class_id: classId, date }, locale);
export type AbsenceAlert = { id: number; student_id: number; name: string; class_name: string; date: string; kind: "present" | "absent" | "late";
  state: "none" | "pending" | "push" | "email" | "unreached"; told_at: string | null; guardian_name: string; phone: string; phone2: string;
  called_by: string; justified: boolean; family_reason: string; reason_state: "asked" | "accepted" | "refused" | null; answer: string; decided_by: string };
export type AbsenceDesk = { date: string; today: string; reasons: AbsenceAlert[]; decided: AbsenceAlert[]; to_call: AbsenceAlert[]; alerts: AbsenceAlert[] };
/** What families were told of the day's absences, those to call, and the reasons waiting for a decision. */
export const getAbsenceDesk = (locale: Locale, key: string, date?: string) =>
  odoo<AbsenceDesk>(key, M, "algharb_school_absence_desk", { date: date || false }, locale);
export const getGradebook = (locale: Locale, key: string, classId: number, term: Term, subjectId: number | null) =>
  odoo<Gradebook>(key, M, "algharb_school_gradebook", { class_id: classId, term, subject_id: subjectId ?? false }, locale);
export const getCouncil = (locale: Locale, key: string, classId: number, term: Term) => odoo<Council>(key, M, "algharb_school_council", { class_id: classId, term }, locale);
export const getMarksAnalysis = (locale: Locale, key: string, term: Term, levelId: number | null) =>
  odoo<MarksAnalysis>(key, M, "algharb_school_marks_analysis", { term, level_id: levelId ?? false }, locale);
export const getAssessmentSettings = (locale: Locale, key: string) => odoo<AssessmentSettings>(key, M, "algharb_school_assessment_settings", {}, locale);

// End of the school year and re-enrolment (algharb_school_ma 19.0.0.3.0).
export type Decision = "promoted" | "repeat" | "graduated" | "left";
export type YearEndPupil = {
  id: number; name: string; average_1: number | null; average_2: number | null; average: number | null; rank: number | null;
  proposed: Decision | null; decision: Decision | null; saved: boolean; next_class_name: string; moved: boolean;
  distinction_1?: Distinction | null; distinction_2?: Distinction | null;
};
export type YearEnd = {
  years: Year[]; manager: boolean; pass_average: number; currency: string;
  year: (Year & { closed_on: string | null }) | null;
  classes: (SchoolClass & { next_level_name: string; last_level?: boolean; scale?: number; pupils: YearEndPupil[] })[];
  counts: Partial<Record<Decision | "undecided", number>>;
  /** Levels of the open year for which the school has not said where pupils move up to. */
  unset_levels?: string[];
};
export type ReenrolLine = {
  id: number; name: string; class_name: string; decision: Decision; decision_label: string; average: number | null;
  level_id: number | null; level_name: string; class_id: number | null; proposed_class_id: number | null; moved: boolean;
  student_state: "enrolled" | "left"; classes: { id: number; name: string; free: number | null }[]; fee: number; insurance: number; billed: boolean;
};
export type Reenrolment = {
  year: Year; closed: boolean; next_years: Year[]; to_year: Year | null; manager: boolean; currency: string;
  lines: ReenrolLine[]; leavers: { id: number; name: string; class_name: string; decision: Decision; decision_label: string }[];
  started?: boolean; to_bill?: number; families_to_bill?: number;
};

export const getYearEnd = (locale: Locale, key: string, yearId: number | null) =>
  odoo<YearEnd>(key, M, "algharb_school_year_end", { year_id: yearId ?? false }, locale);
export const getReenrolment = (locale: Locale, key: string, yearId: number, toYearId: number | null) =>
  odoo<Reenrolment>(key, M, "algharb_school_reenrolment", { year_id: yearId, to_year_id: toYearId ?? false }, locale);

// Teachers, rooms and the weekly timetable (algharb_school_ma 19.0.0.4.0).
export type Weekday = "0" | "1" | "2" | "3" | "4" | "5";
export type Lesson = {
  id: number; weekday: Weekday; start: string; end: string; hours: number; class_id: number; class_name: string;
  subject_id: number; subject_name: string; teacher_id: number | null; teacher_name: string; room_id: number | null; room_name: string;
};
export type TeacherLogin = { state: "none" | "invited" | "active"; login: string; last_login?: string | null; invite?: InviteLink };
export type Teacher = {
  id: number; name: string; phone: string; email: string; specialty: string; weekly_hours: number; active: boolean; note: string;
  assigned: number; scheduled: number; classes: string[]; login: TeacherLogin;
};
export type Room = { id: number; name: string; capacity: number; active: boolean };
export type Teachers = { year: Year | null; teachers: Teacher[]; rooms: Room[]; manager: boolean };
export type Assignment = { id: number; class_id: number; class_name: string; level_name: string; subject_id: number; subject_name: string; teacher_id: number; teacher_name: string; hours: number; scheduled: number };
export type TeacherDetail = {
  teacher: Teacher; year: Year | null; years: Year[]; assignments: Assignment[]; lessons: Lesson[]; manager: boolean;
  classes: { id: number; name: string; level_id: number; subjects: { id: number; name: string; teacher: string }[] }[];
};
export type TimetableSubject = { id: number; name: string; coefficient: number; teacher_id: number | null; teacher_name: string; assignment_id: number | null; hours: number; scheduled: number };
export type Timetable = {
  year: Year | null; years: Year[]; view: "class" | "teacher" | "room"; class_id: number | null; teacher_id: number | null; room_id: number | null;
  classes: { id: number; name: string; level_name: string }[]; teachers: Named[]; rooms: Named[]; lessons: Lesson[]; manager: boolean; closed: boolean;
  class?: SchoolClass; subjects?: TimetableSubject[]; teacher?: Teacher;
};
export type TeacherHome = {
  teacher: Named; school: string; date: string; weekday: string; year: Year | null; closed: boolean; hours: number;
  today: (Lesson & { roll_taken: boolean })[]; lessons: Lesson[]; features?: { observations: boolean; competencies: boolean };
  day_off?: string | false; upcoming?: CalendarEntry[];
  covers?: { date: string; start: string; end: string; class_id: number; class_name: string; subject_name: string; room_name: string; absent_name: string; note: string }[];
  classes: { id: number; name: string; level_name: string; pupils: number; main: boolean; roll_taken: boolean; subjects: { id: number; name: string; hours: number }[] }[];
};

export const getTeachers = (locale: Locale, key: string, inactive = false) => odoo<Teachers>(key, M, "algharb_school_teachers", { inactive }, locale);
export const getTeacher = (locale: Locale, key: string, id: number, yearId: number | null) =>
  odoo<TeacherDetail>(key, M, "algharb_school_teacher_detail", { teacher_id: id, year_id: yearId ?? false }, locale);
export const getTimetable = (locale: Locale, key: string, q: { yearId?: number | null; classId?: number | null; teacherId?: number | null; roomId?: number | null }) =>
  odoo<Timetable>(key, M, "algharb_school_timetable", { year_id: q.yearId ?? false, class_id: q.classId ?? false, teacher_id: q.teacherId ?? false, room_id: q.roomId ?? false }, locale);
export const getTeacherHome = (locale: Locale, key: string, date?: string) => odoo<TeacherHome>(key, M, "algharb_teacher_home", date ? { date } : {}, locale);

// Quick observations during a lesson (algharb_school_ma 19.0.0.14.0): separate from the marks out of 20.
export type ObsPolarity = "positive" | "negative" | "neutral";
export type ObsNotify = "digest" | "threshold" | "never";
export type ObsCategory = { id: number; code: string; name: string; custom_name: string; icon: string; polarity: ObsPolarity;
  notify: ObsNotify; threshold_count: number; threshold_days: number; active: boolean };
export type Observation = { id: number; student_id: number; category_id: number; date: string; note: string; inform: boolean;
  subject_name: string; by: string; mine: boolean };
export type ObsSheet = { class: Named; subject: Named | null; date: string; today: string; categories: ObsCategory[];
  pupils: Named[]; observations: Observation[] };
export type ObsSummary = { class: Named; date_from: string; date_to: string; categories: ObsCategory[];
  pupils: { id: number; name: string; counts: Record<string, number>; total: number }[]; unobserved: number[] };
export type ObsPupil = { student: { id: number; name: string; class_id: number; class_name: string }; date_from: string; date_to: string;
  categories: ObsCategory[]; observations: Observation[] };

export const getObsSheet = (locale: Locale, key: string, classId: number, subjectId: number | null, date?: string) =>
  odoo<ObsSheet>(key, M, "algharb_school_obs_sheet", { class_id: classId, subject_id: subjectId ?? false, date: date || false }, locale);
export const getObsSummary = (locale: Locale, key: string, classId: number, from?: string, to?: string) =>
  odoo<ObsSummary>(key, M, "algharb_school_obs_summary", { class_id: classId, date_from: from || false, date_to: to || false }, locale);
export const getObsPupil = (locale: Locale, key: string, studentId: number, from?: string, to?: string) =>
  odoo<ObsPupil>(key, M, "algharb_school_obs_pupil", { student_id: studentId, date_from: from || false, date_to: to || false }, locale);
export const getObsCategories = (locale: Locale, key: string) =>
  odoo<{ categories: ObsCategory[]; manager: boolean }>(key, M, "algharb_school_obs_categories", {}, locale);

// ------------------------------------------------------------------ class diary, announcements, families' messages
export type DiaryFile = { id: number; name: string; size: number; mimetype: string };
export type DiaryEntry = { id: number; date: string; subject_id: number; subject_name: string; content: string; homework: string;
  due_date: string | null; teacher_name: string; class_id: number; class_name: string; files?: DiaryFile[] };
export type Diary = {
  class: SchoolClass; week_start: string; week_end: string; today: string; closed: boolean; teacher: boolean;
  subjects: { id: number; name: string; editable: boolean; teacher_name: string }[];
  entries: DiaryEntry[]; homework: DiaryEntry[]; slots: { weekday: Weekday; subject_id: number; start: number }[];
};
export type Announcement = { id: number; title: string; body: string; audience: "school" | "level" | "class"; target: string;
  class_ids?: number[]; level_ids?: number[]; date: string | null; author: string; emailed: number; email_pending?: boolean;
  mine: boolean; files?: DiaryFile[] };
export type Announcements = { announcements: Announcement[]; classes: Named[]; levels: Named[]; year: Year | null; whole_school: boolean };
export type FamilyMessage = { id: number; author: "family" | "school"; author_name: string; body: string; date: string | null; student_name: string; read: boolean };
export type Inbox = { threads: { partner_id: number; name: string; last: string; last_author: "family" | "school"; date: string; unread: number }[]; unread: number };
export type Conversation = { family: { id: number; name: string; phone: string; email: string };
  children: { id: number; name: string; class_name: string }[]; messages: FamilyMessage[] };

export const getDiary = (locale: Locale, key: string, classId: number, week?: string) =>
  odoo<Diary>(key, M, "algharb_school_diary", { class_id: classId, week: week || false }, locale);
export type ExamKind = "test" | "exam" | "oral";
export type Exam = {
  id: number; class_id: number; class_name: string; subject_id: number; subject_name: string; kind: ExamKind; date: string;
  start: string; duration: number; term: "1" | "2"; test: number; topics: string; teacher_name: string; crowded: boolean;
};
export type ExamChoice = { class_id: number; class_name: string; subject_id: number; subject_name: string; primary: boolean };
export type ExamCalendar = { date_from: string; date_to: string; exams: Exam[]; max_day: number; kinds: ExamKind[]; staff: boolean; choices: ExamChoice[] };
/** Tests and exams between two dates (60 days from `from` by default): a teacher's classes, or the whole school. */
export const getExams = (locale: Locale, key: string, from?: string, to?: string, classId?: number) =>
  odoo<ExamCalendar>(key, M, "algharb_school_exams", { date_from: from || false, date_to: to || false, class_id: classId || false }, locale);
export type AbsenceReason = "sick" | "training" | "official" | "personal" | "other";
export type CoverState = "covered" | "study" | "cancelled";
export type TeacherAbsence = {
  id: number; teacher_id: number; teacher_name: string; date_from: string; date_to: string; partial: boolean; start: string; end: string;
  reason: AbsenceReason; justified: boolean; note: string; lessons: number; open: number; covered: number; study: number; cancelled: number;
};
export type Absences = { month: string; date_from: string; date_to: string; today: string; absences: TeacherAbsence[]; to_decide: number;
  teachers: { id: number; name: string }[]; reasons: AbsenceReason[]; states: CoverState[] };
export type CoverCandidate = { id: number; name: string; same_subject: boolean; same_class: boolean; covers: number };
export type MissedLesson = { slot_id: number; date: string; weekday: string; start: string; end: string; class_id: number; class_name: string;
  subject_name: string; room_name: string; cover: { state: CoverState; substitute_id: number | null; substitute_name: string; note: string } | null;
  candidates: CoverCandidate[] };
export type AbsenceDetail = { absence: TeacherAbsence; lessons: MissedLesson[]; states: CoverState[]; reasons: AbsenceReason[]; teachers: { id: number; name: string }[] };
export type CoverReport = { month: string; date_from: string; date_to: string; rows: { teacher_id: number; teacher_name: string; days: number; missed: number;
  covered: number; study: number; cancelled: number; open: number; given: number; given_count: number }[] };
export const getAbsences = (locale: Locale, key: string, month?: string) => odoo<Absences>(key, M, "algharb_school_absences", { month: month || false }, locale);
export const getAbsence = (locale: Locale, key: string, id: number) => odoo<AbsenceDetail>(key, M, "algharb_school_absence_detail", { absence_id: id }, locale);
export const getCoverReport = (locale: Locale, key: string, month?: string) => odoo<CoverReport>(key, M, "algharb_school_cover_report", { month: month || false }, locale);
export type IncidentKind = "behaviour" | "disrespect" | "violence" | "cheating" | "phone" | "damage" | "uniform" | "other";
export type Measure = "note" | "warning" | "formal_warning" | "reprimand" | "exclusion" | "council";
export type ExitReason = "medical" | "family" | "appointment" | "other";
export type Relation = "father" | "mother" | "guardian" | "relative" | "other";
export type CareAction = "returned" | "rest" | "parents_called" | "sent_home" | "emergency";
export type Incident = { id: number; student_id: number; student_name: string; class_name: string; date: string; kind: IncidentKind;
  description: string; reported_by: string; state: "reported" | "decided" | "dismissed"; measure: Measure | null; exclusion_from: string | null;
  exclusion_days: number; decision_note: string; decided_by: string };
export type PupilExit = { id: number; student_id: number; student_name: string; class_name: string; out_at: string; back_at: string | null;
  reason: ExitReason; note: string; picked_by: string; relation: Relation; id_number: string; authorised_by: string };
export type InfirmaryVisit = { id: number; student_id: number; student_name: string; class_name: string; at: string; complaint: string;
  action: CareAction; care_note?: string; by?: string };
export type LifePupil = { id: number; name: string; class_id: number; class_name: string; guardian_name: string };
export type SchoolLife = { date_from: string; date_to: string; today: string; incidents: Incident[]; pending: Incident[]; exits: PupilExit[];
  visits: InfirmaryVisit[]; repeat: { student_id: number; student_name: string; count: number }[]; repeat_min: number; repeat_days: number;
  pupils: LifePupil[]; kinds: IncidentKind[]; measures: Measure[]; reasons: ExitReason[]; relations: Relation[]; actions: CareAction[] };
export type TeacherIncidents = { pupils: LifePupil[]; kinds: IncidentKind[]; today: string; reports: Incident[] };
export const getSchoolLife = (locale: Locale, key: string, q: { from?: string; to?: string; classId?: number; studentId?: number } = {}) =>
  odoo<SchoolLife>(key, M, "algharb_school_life", { date_from: q.from || false, date_to: q.to || false, class_id: q.classId || false,
    student_id: q.studentId || false }, locale);
export const getTeacherIncidents = (locale: Locale, key: string) => odoo<TeacherIncidents>(key, M, "algharb_teacher_incidents", {}, locale);
export const getAnnouncements = (locale: Locale, key: string) => odoo<Announcements>(key, M, "algharb_school_announcements", {}, locale);
export const getInbox = (locale: Locale, key: string, search = "") => odoo<Inbox>(key, M, "algharb_school_inbox", { search: search || false }, locale);
export const getConversation = (locale: Locale, key: string, partnerId: number) =>
  odoo<Conversation>(key, M, "algharb_school_conversation", { partner_id: partnerId }, locale);

export type DashboardClass = {
  id: number; name: string; level_name: string; teacher: string; students: number; capacity: number;
  billed: number; due: number; overdue: number; collection_rate: number | null;
  rolls: number; absent: number; unjustified: number; late: number; absence_rate: number | null; roll_today: boolean;
  average: number | null; pass_rate: number | null; below: number; marked: number; diary_covered: number; diary_planned: number;
};
export type Dashboard = {
  promises?: { broken: (Promised & { family_id: number; family: string })[]; today: (Promised & { family_id: number; family: string })[]; upcoming: number };
  year: Year | null; currency: string; today?: string; pass_average?: number; term?: Term; window?: { start: string; end: string };
  kpis?: {
    students: number; capacity: number; families: number; billed: number; collected: number; collection_rate: number | null;
    receivable: number; overdue: number; absence_rate: number | null; unjustified: number; average: number | null;
    pass_rate: number | null; below: number; diary_rate: number | null; homework: number; rolls_today: number; classes: number;
    admissions: number; unread: number;
  };
  months?: { month: string; billed: number; collected: number }[];
  classes?: DashboardClass[];
  late_families?: { id: number; name: string; overdue: number; children: number }[];
  at_risk?: { id: number; name: string; class_name: string; average: number }[];
  obs_alerts?: ({ kind: "homework"; student_id: number; name: string; class_name: string; subject: string; count: number }
    | { kind: "unobserved"; student_id: number; name: string; class_name: string; since: string | null })[];
  absentees?: { id: number; name: string; class_name: string; absent: number; unjustified: number; late: number }[];
  contracts?: { signed: number; sent: number; missing: number; year: string };
  documents?: { open: number; overdue: number };
  cheques?: ChequeCounts;
  marks?: { term: Term; books: number; validated: number; submitted: number; risks: number };
  collected_by_kind?: { month: string; kinds: { kind: LineKind; amount: number }[] };
  by_kind_year?: {
    kind: LineKind; billed: number; collected: number; due: number; overdue: number;
    late: { family_id: number; family: string; amount: number }[];
  }[];
  day_off?: string | false; upcoming?: CalendarEntry[];
};
export const getDashboard = (locale: Locale, key: string) => odoo<Dashboard>(key, M, "algharb_school_dashboard", {}, locale);

export type Trip = { id: number; direction: Direction; route_id: number; route_name: string; bus_id: number | null; bus_name: string;
  own_bus: boolean; seats: number; riders: number; start: string; end: string;
  /** The route's everyday trip; the others are special trips for some days or levels. */
  is_main: boolean; weekdays: string; level_ids: number[]; levels: string[] };
/** A special trip with the time it passes each stop of its route (in the route's order). */
export type SpecialTrip = Trip & { times: string[] };
export type RideSkip = { id: number; date: string; direction: Direction; source: "family" | "school" };
export type BusDay = { weekday: number } & Record<Direction, { trip_id: number; route: string; stop: string; time: string; start: string; special: boolean } | null>;
export type Bus = { id: number; name: string; plate: string; seats: number; driver: string; driver_phone: string; attendant: string;
  active: boolean; routes: string[]; trips: Trip[];
  /** With the school staff module: the employees behind the names, and the driver's license. */
  driver_id?: number | false; attendant_id?: number | false; license_state?: "" | "valid" | "soon" | "expired" };
/** A member of the school's staff as the secretary sees them: no pay, no identity papers. */
export type StaffName = { id: number; name: string; job: string; phone: string };
export type EmployeeLinks = { buses: { id: number; name: string; role: "driver" | "attendant" }[]; crew: CrewMember | null; teacher_id: number | false };
export type RouteStop = { id: number; name: string; pickup: string; dropoff: string; riders: number; riders_home: number; home?: boolean };
export type BusRoute = { id: number; name: string; bus_id: number | null; bus_name: string; seats: number; fee: number; riders: number;
  active: boolean; driver: string; driver_phone: string; stops: RouteStop[]; trips: Trip[]; specials: SpecialTrip[] };
export type Transport = { buses: Bus[]; routes: BusRoute[]; waiting: Student[]; fee: number; currency: string; riders: number };
export type RouteDetail = BusRoute & { bus: Bus | null; school: string;
  pupils: (Student & { guardian_email: string; address: string; to_school: boolean; home: boolean; pickup_time: string; dropoff_time: string;
    /** The stop's time on the main trip: the pupil's time when they have none of their own. */
    pickup_stop_time: string; dropoff_stop_time: string })[];
  skips: (RideSkip & { student_id: number; name: string })[]; levels: { id: number; name: string }[];
  candidates: { id: number; name: string; class_name: string }[] };
export type Menu = { date: string; starter: string; main: string; dessert: string; note: string };
export type Canteen = { date: string; week_start: string; week_end: string; taken: boolean; menus: Menu[]; fee: number; meal_price: number;
  currency: string; allergies: number; pupils: (Student & { ate: boolean; month_meals: number; health_allergy?: string; health_severe?: boolean })[];
  candidates: { id: number; name: string; class_name: string }[] };

/** A one-day change of route or stop: asked by the family (the office answers) or noted by the office. */
export type RideChange = { id: number; student_id: number; name: string; class_name: string; date: string; direction: Direction;
  route_id: number; route: string; stop_id: number; stop: string; note: string; time: string;
  state: "requested" | "approved" | "refused" | "cancelled"; source: "family" | "school"; reason: string; requested_by: string; decided_by: string };
export type RouteChoice = { id: number; name: string; stops: { id: number; name: string; home: boolean }[] };
export type TodayTrip = Trip & { boarded: number; dropped: number; absent: number; not_riding: number; moved_in: number;
  run_state: "planned" | "running" | "done"; stalled: boolean; delay: number | null };
export type TransportToday = { date: string; today: string; day_off: string; trips: TodayTrip[]; requests: RideChange[]; changes: RideChange[];
  skips: { id: number; student_id: number; name: string; class_name: string; direction: Direction; source: "family" | "school" }[];
  doors: { id: number; name: string; route: string; route_id: number; current: { lat: number; lon: number } | null;
    proposed: { lat: number; lon: number; accuracy: number | null; at: string; by: string } | null }[];
  routes: RouteChoice[]; pupils: { id: number; name: string; class_name: string }[] };
export const getTransportToday = (locale: Locale, key: string, date?: string) =>
  odoo<TransportToday>(key, M, "algharb_school_transport_today", { date: date || false }, locale);

/** A day's bus times pupil by pupil: each pupil's time against when they got on and got off (local "HH:MM");
 * gap: minutes after (above 0) or before their time, at their stop (picked up in the morning, dropped off after). */
export type TimesPupil = { id: number; name: string; class_name: string; stop: string; time: string; own_time: boolean;
  boarded: string; dropped: string; state: "boarded" | "dropped" | "absent" | "skip" | null; gap: number | null; late: boolean; by: string };
export type TimesTrip = Trip & { run_state: "planned" | "running" | "done"; started: string; ended: string; pupils: TimesPupil[];
  late: number; on_board: number };
export type TransportTimes = { date: string; today: string; route_id: number | null; late_minutes: number; trips: TimesTrip[];
  routes: { id: number; name: string }[] };
export const getTransportTimes = (locale: Locale, key: string, date?: string, routeId?: number) =>
  odoo<TransportTimes>(key, M, "algharb_school_transport_times", { date: date || false, route_id: routeId || false }, locale);

export const getTransport = (locale: Locale, key: string) => odoo<Transport>(key, M, "algharb_school_transport", {}, locale);
export const getRoute = (locale: Locale, key: string, routeId: number) => odoo<RouteDetail>(key, M, "algharb_school_route_detail", { route_id: routeId }, locale);
export const getCanteen = (locale: Locale, key: string, date?: string) => odoo<Canteen>(key, M, "algharb_school_canteen", { date: date || false }, locale);

// Competency grids and mastery (algharb_school_ma 19.0.0.15.0): three levels as in the pioneer schools; never a mark.
export type MasteryLevel = "1" | "2" | "3";
export type Competency = { id: number; code: string; name: string; term: Term; sequence: number; active: boolean; names?: Partial<Record<"ar" | "fr" | "en", string>> };
export type CompGrid = {
  levels: Named[]; level_id: number | null; manager: boolean; advised: number; max: number; languages: ("ar" | "fr" | "en")[];
  subjects: { id: number; name: string; published: boolean; competencies: Competency[] }[];
};
export type CompSheet = {
  class: Named; subject: Named; term: Term; published: boolean; closed: boolean; competencies: Competency[];
  pupils: Named[]; levels: Record<string, Record<string, MasteryLevel>>; rated: number; expected: number; skipped?: number;
};
export type CompEvidence = {
  term: Term; date_from: string; date_to: string; competencies: number; categories: ObsCategory[];
  pupils: { id: number; observations: Record<string, number>; mastery: Record<MasteryLevel, number> }[];
};
export type CompetencyBlock = { subject: string; items: { code: string; name: string; level: MasteryLevel | null }[] };

export const getCompGrid = (locale: Locale, key: string, levelId: number | null) =>
  odoo<CompGrid>(key, M, "algharb_school_comp_grid", { level_id: levelId ?? false }, locale);
export const getCompSheet = (locale: Locale, key: string, classId: number, subjectId: number, term: Term) =>
  odoo<CompSheet>(key, M, "algharb_school_comp_sheet", { class_id: classId, subject_id: subjectId, term }, locale);
export const getCompEvidence = (locale: Locale, key: string, classId: number, subjectId: number, term: Term) =>
  odoo<CompEvidence>(key, M, "algharb_school_comp_evidence", { class_id: classId, subject_id: subjectId, term }, locale);

export type SchoolFeatures = { observations: boolean; competencies: boolean; manager: boolean };
export const getFeatures = (locale: Locale, key: string) => odoo<SchoolFeatures>(key, M, "algharb_school_features", {}, locale);

export type CalendarKind = "public" | "vacation" | "closure" | "event";
export type CalendarEntry = { id: number; name: string; kind: CalendarKind; date_from: string; date_to: string; closed: boolean;
  estimated: boolean; note: string; official: boolean; level_ids: number[]; levels: string[] };
export type SchoolCalendar = { year: Year | null; years: Year[]; entries: CalendarEntry[]; staff: boolean; kinds: CalendarKind[];
  levels: Named[]; today: string; school_days?: number; days_off?: number; has_official?: boolean };
export const getSchoolCalendar = (locale: Locale, key: string, yearId?: number) =>
  odoo<SchoolCalendar>(key, M, "algharb_school_calendar", { year_id: yearId || false }, locale);

export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
export type AllergyLevel = "none" | "mild" | "severe";
export type HealthRecord = {
  student_id: number; name: string; class_name: string; guardian_name: string; guardian_phone: string; exists: boolean;
  alerts: string[]; severe: boolean; confirmed_on: string | null; confirmed: boolean; consent_by: string; consent_on: string | null;
  updated_by?: string; updated_on: string | null; blood_group: BloodGroup | ""; allergy_level: AllergyLevel; share_alerts: boolean;
  allergies: string; conditions_note: string; special_needs: string; medication: string; emergency_plan: string; doctor_name: string; insurance: string;
  vaccines_note: string; contact1_name: string; contact1_relation: string; contact2_name: string; contact2_relation: string;
  doctor_phone: string; contact1_phone: string; contact2_phone: string;
  epipen: boolean; vaccines_ok: boolean; asthma: boolean; diabetes: boolean; epilepsy: boolean; heart: boolean;
};
export type HealthOverview = {
  pupils: { id: number; name: string; class_id: number | null; class_name: string; exists: boolean; alerts: string[]; severe: boolean;
    share_alerts: boolean; special_needs: boolean; confirmed: boolean; contact: string }[];
  classes: Named[]; counts: { pupils: number; records: number; confirmed: number; alerts: number; severe: number; shared: number };
};
export const getHealth = (locale: Locale, key: string, studentId: number) =>
  odoo<HealthRecord>(key, M, "algharb_school_health", { student_id: studentId }, locale);
export const getHealthOverview = (locale: Locale, key: string, classId?: number) =>
  odoo<HealthOverview>(key, M, "algharb_school_health_overview", { class_id: classId || false }, locale);

export type ContractState = "sent" | "signed" | "cancelled";
export type ContractRow = { id: number; state: ContractState; issued_on: string | null; signed_on: string | null; signer_name: string;
  sign_method: "portal" | "paper" | null; reminded_on?: string | null };
export type ContractFee = { kind: string; label: string; amount: number; period: string };
export type ContractContent = {
  school: string; school_address: string; school_phone: string; school_email: string; year: string; pupil: string; massar: string;
  class: string; level: string; guardian: string; guardian_phone: string; guardian_email: string; currency: string;
  guardian_relation?: string; guardian_cin?: string; guardian2?: string; guardian2_relation?: string;
  fees: ContractFee[]; reductions: string[]; insurance: string;
};
export type ContractDetail = ContractRow & {
  student_id: number; year: string; year_id: number; content: ContractContent; clauses: string; hash: string; intact: boolean; lang: string;
  signer_ip: string; recorded_by: string; issued_by: string; history: { id: number; year: string; state: ContractState; issued_on: string | null }[];
};
export type SchoolContracts = {
  year: Named; years: Named[]; manager: boolean;
  counts: { pupils: number; signed: number; sent: number; missing: number };
  pupils: { student_id: number; name: string; class_name: string; guardian: string; guardian_portal: boolean; contract: ContractRow | null }[];
};
export type ContractTemplate = { year: Named; years: Named[]; text: string; lang: string; insurance: string; manager: boolean;
  insurance_info: InsuranceInfo; currency: string };
/** What families are told of the school's insurance contract. */
export type InsuranceInfo = { insurer: string; premium: number; cover: string; steps: string };
export type FeeValues = { tuition: number; registration: number; reregistration: number; insurance: number };
export type SchoolFees = {
  year: Named & { started: boolean }; years: Named[]; previous: string | null; published_on: string | null; currency: string; manager: boolean;
  levels: (FeeValues & { level_id: number; name: string; previous: FeeValues | null; own: boolean; reason: string })[];
};
export type DocKind = "certificate" | "leaving" | "report_card" | "other";
export type DocRequest = {
  id: number; student_id: number; pupil: string; class_name: string; kind: DocKind; kind_label: string; note: string;
  status: "open" | "done" | "cancelled"; requested_on: string; deadline: string; overdue: boolean; by_family: boolean; done_on: string | null; done_by: string;
};
export type SchoolDocs = { requests: DocRequest[]; open: number; overdue: number; kinds: DocKind[] };
export const getSchoolContracts = (locale: Locale, key: string, yearId?: number) =>
  odoo<SchoolContracts>(key, M, "algharb_school_contracts", { year_id: yearId || false }, locale);
export const getSchoolContract = (locale: Locale, key: string, id: number) =>
  odoo<ContractDetail>(key, M, "algharb_school_contract", { contract_id: id }, locale);
export const getContractTemplate = (locale: Locale, key: string, yearId?: number) =>
  odoo<ContractTemplate>(key, M, "algharb_school_contract_template", { year_id: yearId || false }, locale);
export const getSchoolFees = (locale: Locale, key: string, yearId?: number) =>
  odoo<SchoolFees>(key, M, "algharb_school_fees", { year_id: yearId || false }, locale);
export const getSchoolDocs = (locale: Locale, key: string, status = "open") =>
  odoo<SchoolDocs>(key, M, "algharb_school_docs", { status }, locale);

// ------------------------------------------------------------------ payment plans and cheques
export type PlanFrequency = "monthly" | "quarterly" | "yearly";
export type PlanInvoice = { id: number; name: string; total: number; residual: number; payment_state: string };
export type PlanPeriod = { start: string; end: string; due: string; invoices: PlanInvoice[] };
export type FamilyPlan = { year: Named; frequency: PlanFrequency; note: string; discount: number; schedule: PlanPeriod[] };
export type PlanSettings = { quarter_discount: number; year_discount: number; bounce_fee: number };
export type FamilyPlanDetail = FamilyPlan & { years: Named[]; settings: PlanSettings; currency: string };
export type SchoolPlans = {
  year: Named; years: Named[]; settings: PlanSettings; manager: boolean;
  plans: { guardian_id: number; guardian: string; frequency: PlanFrequency; note: string }[];
};
export type ChequeState = "portfolio" | "deposited" | "bounced" | "returned" | "cancelled";
export type ChequeFilter = "due" | "portfolio" | "deposited" | "bounced" | "all";
export type Cheque = {
  id: number; guardian_id: number; guardian: string; bank: string; number: string; drawer: string; amount: number;
  due_date: string; received_on: string | null; note: string; state: ChequeState;
  deposit: { id: number; name: string; date: string } | null; bounced_on: string | null; bounce_reason: string;
  open_bounce: boolean; settled_on: string | null; settled_note: string; split?: PaymentSplit[];
};
export type ChequeCounts = {
  portfolio: number; portfolio_amount: number; due: number; due_amount: number; week: number; week_amount: number;
  bounced: number; bounced_amount: number;
};
export type SchoolCheques = { status: ChequeFilter; today: string; counts: ChequeCounts; cheques: Cheque[]; journals: Named[]; currency: string };
export type ChequeDetail = Cheque & {
  recorded_by: string; payments: { id: number; name: string; amount: number; state: string; invoices: string[] }[];
  fee_invoice: { id: number; name: string; total: number; residual: number } | null;
  replaces: Cheque | null; replaced_by: Cheque[]; bounce_fee: number; manager: boolean; currency: string;
};
export type DepositRow = { id: number; name: string; date: string; bank: string; count: number; total: number };
export type DepositDetail = DepositRow & { account: string; deposited_by: string; cheques: Cheque[]; currency: string };

export const getSchoolCheques = (locale: Locale, key: string, status: ChequeFilter, partnerId?: number | null, search?: string) =>
  odoo<SchoolCheques>(key, M, "algharb_school_cheques", { status, partner_id: partnerId || false, search: search || false }, locale);
export const getSchoolCheque = (locale: Locale, key: string, id: number) => odoo<ChequeDetail>(key, M, "algharb_school_cheque", { cheque_id: id }, locale);
export const getSchoolDeposits = (locale: Locale, key: string) =>
  odoo<{ deposits: DepositRow[]; currency: string }>(key, M, "algharb_school_deposits", {}, locale);
export const getSchoolDeposit = (locale: Locale, key: string, id: number) => odoo<DepositDetail>(key, M, "algharb_school_deposit", { deposit_id: id }, locale);
export const getFamilyPlan = (locale: Locale, key: string, partnerId: number, yearId?: number) =>
  odoo<FamilyPlanDetail>(key, M, "algharb_school_family_plan", { partner_id: partnerId, year_id: yearId || false }, locale);
export const getSchoolPlans = (locale: Locale, key: string, yearId?: number) =>
  odoo<SchoolPlans>(key, M, "algharb_school_plans", { year_id: yearId || false }, locale);

/** Null when the school staff module is not installed: the screens then keep names typed by hand. */
export const getStaff = (locale: Locale, key: string) =>
  odoo<StaffName[]>(key, M, "algharb_school_staff", {}, locale).catch(() => null);
export const getEmployeeLinks = (locale: Locale, key: string, id: number) =>
  odoo<EmployeeLinks>(key, M, "algharb_school_employee_links", { employee_id: id }, locale).catch(() => null);

// ------------------------------------------------------------------ the cash register
export type CashKind = "payment" | "expense" | "deposit" | "topup" | "entry";
export type CashExpense = "office" | "cleaning" | "repairs" | "transport" | "phone" | "reception" | "other";
export type CashMovement = {
  id: number; kind: CashKind; label: string; detail: string; name: string; in: number; out: number; balance: number; by: string; at: string; can_cancel: boolean;
};
export type CashClosing = {
  id: number; date: string; opening: number; cash_in: number; cash_out: number; expected: number; counted: number; difference: number;
  counts: Record<string, number>; reason: string; by: string; at: string | null; state: "closed" | "reopened";
  reopened_by: string; reopened_at: string | null; reopen_reason: string;
};
export type CashDay = {
  date: string; today: string; register: string; currency: string; manager: boolean; opening: number; cash_in: number; cash_out: number; expected: number;
  movements: CashMovement[]; other: Record<"cheque" | "transfer", { count: number; total: number }>; closed_to: string | null; locked: boolean;
  closing: CashClosing | null; can_reopen: boolean; can_start: boolean; started: boolean; pending: string | null; denominations: string[];
};
export const getSchoolCash = (locale: Locale, key: string, date: string | null) =>
  odoo<CashDay>(key, M, "algharb_school_cash", { date: date || false }, locale);
export const getSchoolCashClosings = (locale: Locale, key: string) =>
  odoo<{ closings: CashClosing[]; currency: string }>(key, M, "algharb_school_cash_closings", {}, locale);
