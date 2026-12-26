"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readHealthForm } from "@/lib/health-form";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { DIRECTIONS, monthStart, normalizeMassar, parseAmount, parsePercent, parseTime, validMassar, type Direction } from "@/lib/school-query";
import type { CrewMember, LiveMap } from "@/lib/bus-types";
import type { InviteLink } from "@/lib/school";
import { parseCell, type GradeCell } from "@/lib/marks";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

export type SchoolFormState = { error?: string; values?: Record<string, string>; entry?: number; next?: string };
export type FamilyHit = { id: number; name: string; phone: string; children: string };

const M = "algharb.student";

/** Every call runs as the signed-in user, so the School groups apply in Odoo. */
async function keyFor(lang: string) {
  if (!odooConfigured()) return null;
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session.key;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const text = (form: FormData, name: string, max = 128) => String(form.get(name) ?? "").trim().slice(0, max);
const isDate = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
const id = (v: unknown) => (/^\d{1,9}$/.test(String(v ?? "")) ? Number(v) : null);
const langOf = (form: FormData) => {
  const lang = String(form.get("lang") ?? "");
  return isLocale(lang) ? lang : null;
};

export async function searchFamilies(lang: string, query: string): Promise<FamilyHit[]> {
  const q = String(query ?? "").trim().slice(0, 64);
  if (q.length < 2 || !isLocale(lang) || !odooConfigured()) return [];
  const session = await getSession();
  if (!session) return [];
  try {
    const rows = await odoo<{ id: number; name: string; phone: string; children: { name: string }[] }[]>(session.key, M, "algharb_school_families", { search: q }, lang);
    return rows.slice(0, 8).map((r) => ({ id: r.id, name: r.name, phone: r.phone, children: r.children.map((c) => c.name).join(", ") }));
  } catch {
    return [];
  }
}

function studentValues(form: FormData) {
  return {
    name: text(form, "name"), name_latin: text(form, "name_latin"), massar_code: text(form, "massar_code", 20),
    birth_date: text(form, "birth_date", 10), gender: text(form, "gender", 6), class_id: text(form, "class_id", 9),
    enrolment_date: text(form, "enrolment_date", 10), scholarship: text(form, "scholarship", 6), note: text(form, "note", 500),
    transport: form.get("transport") === "1" ? "1" : "", canteen: form.get("canteen") === "1" ? "1" : "",
    guardian_id: text(form, "guardian_id", 9), guardian_name: text(form, "guardian_name"), guardian_phone: text(form, "guardian_phone", 32),
    guardian_email: text(form, "guardian_email", 128), guardian_lang: text(form, "guardian_lang", 2),
    guardian_relation: text(form, "guardian_relation", 12), guardian_cin: text(form, "guardian_cin", 32),
  };
}

function studentPayload(v: ReturnType<typeof studentValues>) {
  if (!v.name) return { error: "name" };
  if (!validMassar(v.massar_code)) return { error: "massar" };
  if (!isDate(v.birth_date) || !isDate(v.enrolment_date)) return { error: "date" };
  const scholarship = parsePercent(v.scholarship);
  if (scholarship === null) return { error: "percent" };
  const vals: Record<string, unknown> = {
    name: v.name, name_latin: v.name_latin, massar_code: normalizeMassar(v.massar_code), birth_date: v.birth_date || false,
    gender: v.gender, class_id: id(v.class_id) ?? false, enrolment_date: v.enrolment_date || false, scholarship,
    note: v.note, transport: Boolean(v.transport), canteen: Boolean(v.canteen),
  };
  if (id(v.guardian_id)) vals.guardian_id = id(v.guardian_id);
  else if (v.guardian_name) vals.guardian = { name: v.guardian_name, phone: v.guardian_phone, email: v.guardian_email, lang: v.guardian_lang, relation: v.guardian_relation, cin: v.guardian_cin };
  return { vals };
}

export async function createStudent(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = studentValues(form);
  const payload = studentPayload(values);
  if ("error" in payload) return { error: payload.error, values };
  if (!payload.vals.guardian_id && !payload.vals.guardian) return { error: "guardian", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let row: { id: number };
  try {
    row = await odoo<{ id: number }>(key, M, "algharb_school_student_create", { vals: payload.vals }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/students/${row.id}?done=created`);
}

export async function updateStudent(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang || !student) return { error: "generic" };
  const values = studentValues(form);
  const payload = studentPayload(values);
  if ("error" in payload) return { error: payload.error, values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_student_update", { student_id: student, vals: payload.vals }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/students/${student}?done=saved`);
}

export async function issueLeaving(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang || !student) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_leaving_issue", { student_id: student }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/students/${student}?done=leavingIssued`);
}

export async function leaveStudent(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang || !student) return { error: "generic" };
  const values = { leave_date: text(form, "leave_date", 10) };
  if (!isDate(values.leave_date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  const back = form.get("back") === "1";
  try {
    await odoo(key, M, "algharb_school_student_leave", { student_id: student, leave_date: values.leave_date || false, back }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/students/${student}?done=${back ? "back" : "left"}`);
}

export async function saveYear(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { name: text(form, "name", 32), date_start: text(form, "date_start", 10), date_end: text(form, "date_end", 10) };
  if (!values.name) return { error: "name", values };
  if (!values.date_start || !values.date_end || !isDate(values.date_start) || !isDate(values.date_end)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let year: { id: number };
  try {
    year = await odoo<{ id: number }>(key, M, "algharb_school_year_save", { vals: { ...values, id: id(form.get("id")) ?? false } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?year=${year.id}&done=year`);
}

export async function saveLevel(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    name: text(form, "name", 64), cycle: text(form, "cycle", 12), tuition: text(form, "tuition", 12), registration: text(form, "registration", 12), insurance: text(form, "insurance", 12),
    reregistration: text(form, "reregistration", 12), next_level_id: text(form, "next_level_id", 9), sequence: text(form, "sequence", 4),
  };
  if (!values.name) return { error: "name", values };
  const tuition = parseAmount(values.tuition);
  const registration = parseAmount(values.registration);
  const reregistration = parseAmount(values.reregistration);
  const insurance = parseAmount(values.insurance);
  if (tuition === null || registration === null || reregistration === null || insurance === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_level_save", {
      vals: {
        id: id(form.get("id")) ?? false, name: values.name, cycle: values.cycle, tuition, registration, reregistration, insurance,
        next_level_id: id(values.next_level_id) ?? false, last_level: values.next_level_id === "last", sequence: Number(values.sequence) || 10, active: form.get("active") !== "0",
      },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?done=level`);
}

/** The reviewed order of the levels not set yet: n_<level> is the next level's id, "last" or empty. */
export async function saveLevelOrder(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const choices: Record<string, string> = {};
  for (const level of form.getAll("level")) {
    const lid = id(level);
    const next = text(form, `n_${lid}`, 9);
    if (lid && (next === "last" || id(next))) choices[lid] = next;
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values: choices };
  try {
    await odoo(key, M, "algharb_school_next_levels_save", { choices }, lang);
  } catch (e) {
    return { error: message(e), values: choices };
  }
  redirect(`/${lang}/school/classes?done=levelOrder`);
}

export async function saveClass(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { name: text(form, "name", 32), level_id: text(form, "level_id", 9), capacity: text(form, "capacity", 4), teacher: text(form, "teacher", 64),
    main_teacher_id: text(form, "main_teacher_id", 9), room_id: text(form, "room_id", 9) };
  const year = id(form.get("year_id"));
  if (!values.name) return { error: "name", values };
  if (!id(values.level_id) || !year) return { error: "level", values };
  const capacity = parseAmount(values.capacity);
  if (capacity === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_class_save", {
      vals: {
        id: id(form.get("id")) ?? false, name: values.name, year_id: year, level_id: id(values.level_id), capacity: Math.round(capacity), teacher: values.teacher,
        ...(form.has("main_teacher_id") ? { main_teacher_id: id(form.get("main_teacher_id")) ?? false } : {}),
        ...(form.has("room_id") ? { room_id: id(form.get("room_id")) ?? false } : {}),
      },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?year=${year}&done=class`);
}

export async function saveSettings(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    transport_fee: text(form, "transport_fee", 12), canteen_fee: text(form, "canteen_fee", 12), sibling_discount: text(form, "sibling_discount", 6),
    vat_tuition: text(form, "vat_tuition", 2), vat_transport: text(form, "vat_transport", 2), vat_canteen: text(form, "vat_canteen", 2),
    vat_insurance: text(form, "vat_insurance", 2),
    pass_average: text(form, "pass_average", 5),
  };
  const passAverage = parseAmount(values.pass_average || "10");
  if (passAverage === null || passAverage > 20) return { error: "passAverage", values };
  const transport = parseAmount(values.transport_fee);
  const canteen = parseAmount(values.canteen_fee);
  const sibling = parsePercent(values.sibling_discount);
  if (transport === null || canteen === null) return { error: "amount", values };
  if (sibling === null) return { error: "percent", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_settings_save", {
      vals: { transport_fee: transport, canteen_fee: canteen, sibling_discount: sibling, vat_tuition: values.vat_tuition, vat_transport: values.vat_transport, vat_canteen: values.vat_canteen, vat_insurance: values.vat_insurance, pass_average: passAverage },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?done=settings`);
}

export async function billMonth(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const month = monthStart(form.get("month"));
  if (!lang || !month) return { error: "month" };
  const values = { invoice_date: text(form, "invoice_date", 10) };
  if (!isDate(values.invoice_date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let result: { count: number };
  try {
    result = await odoo<{ count: number }>(key, M, "algharb_school_bill", { month, invoice_date: values.invoice_date || false }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/billing?month=${month.slice(0, 7)}&done=billed&count=${result.count}`);
}

/** The amounts typed per pupil and fee (fields s_<pupil>_<fee>), echoed into values; "amount" when one is not a number. */
function readSplit(form: FormData, values: Record<string, string>): { student_id: number; kind: string; amount: number }[] | "amount" {
  const split: { student_id: number; kind: string; amount: number }[] = [];
  for (const [name, raw] of form.entries()) {
    const m = /^s_(\d{1,9})_(registration|tuition|transport|canteen|other)$/.exec(name);
    if (!m || typeof raw !== "string") continue;
    values[name] = raw.slice(0, 14);
    if (!raw.trim()) continue;
    const part = parseAmount(raw);
    if (!part) return "amount";
    split.push({ student_id: Number(m[1]), kind: m[2], amount: part });
  }
  return split;
}

export async function recordPayment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const values: Record<string, string> = { amount: text(form, "amount", 14), method: text(form, "method", 8), journal: text(form, "journal", 9), date: text(form, "date", 10), reference: text(form, "reference", 64), split: form.get("split") === "1" ? "1" : "" };
  const split = values.split ? readSplit(form, values) : [];
  if (split === "amount") return { error: "amount", values };
  if (values.split && !split.length) return { error: "splitEmpty", values };
  const amount = split.length ? split.reduce((sum, x) => sum + x.amount, 0) : parseAmount(values.amount);
  if (!amount) return { error: "amount", values };
  if (!["cash", "cheque", "transfer"].includes(values.method)) return { error: "generic", values };
  if (!isDate(values.date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let result: { payments: { id: number }[] };
  try {
    result = await odoo<{ payments: { id: number }[] }>(key, M, "algharb_school_pay", {
      partner_id: family, amount: values.split ? false : amount, method: values.method, journal_id: id(values.journal) ?? false, date: values.date || false, reference: values.reference,
      ...(values.split ? { split } : {}),
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/families/${family}?done=paid&receipts=${result.payments.map((p) => p.id).join(",")}`);
}

export async function saveGrades(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  const subject = id(form.get("subject"));
  const term = text(form, "term", 1);
  if (!lang || !cls || !subject || !["1", "2"].includes(term)) return { error: "generic" };
  const tests = Math.min(Math.max(Number(form.get("tests")) || 4, 1), 4);
  const scale = Number(form.get("scale")) === 10 ? 10 : 20;
  const extra = ["activity", "oral"].filter((k) => form.get(`has_${k}`) === "1");
  const marks: Record<string, { tests: (GradeCell | null)[]; activity?: GradeCell | null; oral?: GradeCell | null }> = {};
  const values: Record<string, string> = {};
  for (const p of form.getAll("pupil")) {
    const pid = id(p);
    if (!pid) continue;
    const row: { tests: (GradeCell | null)[]; activity?: GradeCell | null; oral?: GradeCell | null } = { tests: [] };
    const names = [...Array.from({ length: tests }, (_, i) => `m_${pid}_${i + 1}`), ...extra.map((k) => `${k}_${pid}`)];
    for (const name of names) {
      const raw = text(form, name, 12);
      values[name] = raw;
      const cell = parseCell(raw, scale);
      if (cell === "invalid") return { error: scale === 10 ? "mark10" : "mark", values };
      if (name.startsWith("m_")) row.tests.push(cell);
      else row[name.startsWith("activity") ? "activity" : "oral"] = cell;
    }
    marks[pid] = row;
  }
  const reason = text(form, "reason", 200);
  values.reason = reason;
  if (form.get("needs_reason") === "1" && !reason) return { error: "markReason", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_grades_save", { class_id: cls, term, subject_id: subject, marks, reason }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(marksUrl(lang, form.get("area") === "teacher", cls, term, subject, "marks"));
}

function marksUrl(lang: string, teacher: boolean, cls: number, term: string, subject: number, done: string) {
  return teacher ? `/${lang}/teacher/marks/${cls}?term=${term}&subject=${subject}&done=${done}`
    : `/${lang}/school/grades?class=${cls}&term=${term}&subject=${subject}&done=${done}`;
}

export async function markbookAction(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  const subject = id(form.get("subject"));
  const term = text(form, "term", 1);
  const action = text(form, "action", 10);
  if (!lang || !cls || !subject || !["1", "2"].includes(term) || !["submit", "validate", "reopen"].includes(action)) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_markbook_action", { class_id: cls, term, subject_id: subject, action }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(marksUrl(lang, form.get("area") === "teacher", cls, term, subject, `marks_${action}`));
}

const DISTINCTIONS = ["honour", "congrats", "encourage", "warning", "reprimand"];

export async function saveCouncil(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  const term = text(form, "term", 1);
  if (!lang || !cls || !["1", "2"].includes(term)) return { error: "generic" };
  const values: Record<string, string> = { date: text(form, "date", 10), attendees: text(form, "attendees", 2000), notes: text(form, "notes", 4000) };
  if (!isDate(values.date)) return { error: "date", values };
  const pupils: Record<string, { remark: string; distinction: string | false }> = {};
  for (const p of form.getAll("pupil")) {
    const pid = id(p);
    if (!pid) continue;
    const distinction = text(form, `distinction_${pid}`, 12);
    values[`remark_${pid}`] = text(form, `remark_${pid}`, 500);
    values[`distinction_${pid}`] = distinction;
    pupils[pid] = { remark: values[`remark_${pid}`], distinction: DISTINCTIONS.includes(distinction) ? distinction : false };
  }
  const suggest = form.get("suggest") === "1";
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_council_save", {
      class_id: cls, term, vals: { date: values.date || false, attendees: values.attendees, notes: values.notes }, pupils, suggest }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/grades/council?class=${cls}&term=${term}&done=${suggest ? "councilSuggested" : "councilSaved"}`);
}

export async function closeCouncil(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  const term = text(form, "term", 1);
  if (!lang || !cls || !["1", "2"].includes(term)) return { error: "generic" };
  const close = form.get("close") === "1";
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_council_close", { class_id: cls, term, close }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/grades/council?class=${cls}&term=${term}&done=${close ? "councilClosed" : "councilReopened"}`);
}

const weight = (v: string) => {
  const n = parseAmount(v);
  return n === null || n > 4 ? null : n;
};
const average20 = (v: string) => {
  const n = parseAmount(v);
  return n === null || n > 20 ? null : n;
};

export async function saveAssessment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const section = text(form, "section", 8);
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") values[k] = v.slice(0, 32);
  const vals: Record<string, unknown> = {};
  if (section === "level") {
    const level = id(form.get("level"));
    if (!level) return { error: "generic" };
    const tests = Number(text(form, "tests", 1));
    const scale = text(form, "scale", 4);
    const aw = weight(text(form, "activity_weight", 6));
    const ow = weight(text(form, "oral_weight", 6));
    if (![1, 2, 3, 4].includes(tests) || !["auto", "10", "20"].includes(scale)) return { error: "generic", values };
    if (aw === null || ow === null) return { error: "weight", values };
    vals.levels = { [level]: { tests, scale, activity_weight: aw, oral_weight: ow } };
    const subjects: Record<string, number> = {};
    for (const s of form.getAll("subject")) {
      const sid = id(s);
      const n = Number(text(form, `tests_${sid}`, 1) || 0);
      if (sid && [0, 1, 2, 3, 4].includes(n)) subjects[sid] = n;
    }
    vals.subjects = subjects;
  } else if (section === "year") {
    const year = id(form.get("year"));
    const d1 = text(form, "deadline_1", 10);
    const d2 = text(form, "deadline_2", 10);
    if (!year) return { error: "generic" };
    if (!isDate(d1) || !isDate(d2)) return { error: "date", values };
    vals.years = { [year]: { deadline_1: d1 || false, deadline_2: d2 || false } };
  } else if (section === "rules") {
    const rules: Record<string, number | boolean> = { absent_zero: form.get("absent_zero") === "1", risk_family: form.get("risk_family") === "1" };
    for (const k of ["honour", "congrats", "encourage", "warning", "risk_floor", "risk_drop"]) {
      const n = average20(text(form, k, 6));
      if (n === null) return { error: "average20", values };
      rules[k] = n;
    }
    vals.rules = rules;
  } else return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_assessment_save", { vals }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/grades/settings?done=assessmentSaved`);
}

export async function saveSubject(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { name: text(form, "name", 64), coefficient: text(form, "coefficient", 5), sequence: text(form, "sequence", 4) };
  const level = id(form.get("level_id"));
  const back = text(form, "back", 200);
  if (!values.name) return { error: "name", values };
  if (!level) return { error: "level", values };
  const coefficient = parseAmount(values.coefficient || "1");
  if (!coefficient || coefficient > 20) return { error: "coefficient", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_subject_save", {
      vals: { id: id(form.get("id")) ?? false, name: values.name, level_id: level, coefficient, sequence: Number(values.sequence) || 10, active: form.get("active") !== "0" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/grades${back.startsWith("?") ? back : ""}${back.startsWith("?") ? "&" : "?"}done=subject`);
}

/** Keeps a trace of a reminder opened in WhatsApp; false when it could not be recorded. */
export async function logWhatsappReminder(lang: string, family: number): Promise<boolean> {
  const form = new FormData();
  form.set("lang", lang);
  const locale = langOf(form);
  const partner = id(family);
  const key = locale && (await keyFor(locale));
  if (!locale || !partner || !key) return false;
  try {
    await odoo(key, M, "algharb_school_reminder_whatsapp", { partner_id: partner }, locale);
  } catch {
    return false;
  }
  revalidatePath(`/${locale}/school/families/${partner}`);
  return true;
}

/** Records what a late family promises to pay, or cancels a promise. */
export async function promiseAction(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  const cancel = id(form.get("cancel"));
  const date = text(form, "date", 10);
  if (!cancel && !isDate(date)) return { error: "generic" };
  try {
    if (cancel) await odoo(key, M, "algharb_school_promise_cancel", { promise_id: cancel }, lang);
    else await odoo(key, M, "algharb_school_promise_save", {
      partner_id: family, vals: { date, amount: text(form, "amount", 16), note: text(form, "note", 200) },
    }, lang);
  } catch (e) {
    return { error: message(e), values: { date, amount: text(form, "amount", 16), note: text(form, "note", 200) } };
  }
  revalidatePath(`/${lang}/school/families/${family}`);
  return {};
}

export async function remindFamily(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let result: { sent: number; skipped: Record<string, number>; no_email: string[] };
  try {
    result = await odoo(key, M, "algharb_school_remind", { partner_ids: [family], force: form.get("force") === "1" }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  const q = new URLSearchParams({ done: "reminded", sent: String(result.sent), skipped: String(Object.values(result.skipped).reduce((a, b) => a + b, 0)) });
  if (result.skipped.recent) q.set("recent", String(result.skipped.recent));
  if (result.no_email.length) q.set("noemail", result.no_email.slice(0, 5).join(", "));
  redirect(`/${lang}/school/families/${family}?${q}`);
}

/** Every family with overdue fees: Odoo prints and sends in the background, the page shows how far it is. */
export async function remindAllFamilies(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_remind_all", {}, lang);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/${lang}/school/families`);
  return {};
}

export type InviteState = SchoolFormState & { url?: string; invite?: InviteLink };

export async function inviteParent(_prev: InviteState, form: FormData): Promise<InviteState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const values = { email: text(form, "email", 120) };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) return { error: "email", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    const result = await odoo<{ url: string; parent: { invite?: InviteLink } }>(key, M, "algharb_school_parent_invite",
      { partner_id: family, email: values.email, lang, link_base: await requestBaseUrl(), second: form.get("second") === "1" }, lang);
    return { url: result.url, invite: result.parent.invite ?? null, values };
  } catch (e) {
    return { error: message(e), values };
  }
}

export async function revokeParent(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_parent_revoke", { partner_id: family, second: form.get("second") === "1" }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/families/${family}?done=revoked`);
}

export async function publishResults(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  const term = text(form, "term", 1);
  if (!lang || !cls || !["1", "2"].includes(term)) return { error: "generic" };
  const publish = form.get("publish") === "1";
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_publish", { class_id: cls, term, publish }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/grades/council?class=${cls}&term=${term}&done=${publish ? "published" : "unpublished"}`);
}

export async function saveCmi(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { client_id: text(form, "client_id", 32) };
  const storeKey = String(form.get("store_key") ?? "").trim().slice(0, 128);
  if (values.client_id && !/^[\w-]{3,32}$/.test(values.client_id)) return { error: "cmi", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_cmi_save", {
      vals: { client_id: values.client_id, store_key: storeKey, live: form.get("live") === "1", clear_key: form.get("clear_key") === "1" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?done=cmi`);
}

// ------------------------------------------------------------------ end of year and re-enrolment

const DECISION_VALUES = ["promoted", "repeat", "graduated", "left"];

/** The class council's decisions: saved, or saved and the year closed (`intent=close`). */
export async function yearDecisions(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const decisions: Record<string, string> = {};
  for (const p of form.getAll("pupil")) {
    const pid = id(p);
    const decision = text(form, `d_${pid}`, 12);
    if (pid && DECISION_VALUES.includes(decision)) decisions[pid] = decision;
  }
  const close = form.get("intent") === "close";
  if (close && form.get("confirm") !== "1") return { error: "confirmClose", values: decisions };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values: decisions };
  try {
    if (close) await odoo(key, M, "algharb_school_year_close", { year_id: year, decisions }, lang);
    else await odoo(key, M, "algharb_school_decisions_save", { year_id: year, decisions }, lang);
  } catch (e) {
    return { error: message(e), values: decisions };
  }
  redirect(`/${lang}/school/year-end?year=${year}&done=${close ? "closed" : "decisions"}`);
}

export async function reopenYear(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_year_reopen", { year_id: year }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/year-end?year=${year}&done=reopened`);
}

/** Seats of the next year: one class per pupil, or none to cancel their re-enrolment. */
export async function reenrolPupils(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  const to = id(form.get("to"));
  if (!lang || !year || !to) return { error: "generic" };
  const values: Record<string, string> = {};
  const lines = form.getAll("pupil").map((p) => {
    const pid = id(p);
    const cls = text(form, `c_${pid}`, 9);
    values[`c_${pid}`] = cls;
    return { student_id: pid, class_id: id(cls) ?? false };
  }).filter((l) => l.student_id);
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_reenrol", { year_id: year, to_year_id: to, lines }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/year-end?year=${year}&to=${to}&done=reenrolled`);
}

export async function billReenrolment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  const to = id(form.get("to"));
  if (!lang || !year || !to) return { error: "generic" };
  const values = { invoice_date: text(form, "invoice_date", 10) };
  if (!isDate(values.invoice_date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let result: { count: number };
  try {
    result = await odoo(key, M, "algharb_school_reenrol_bill", { year_id: year, to_year_id: to, invoice_date: values.invoice_date || false }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/year-end?year=${year}&to=${to}&done=reenrolBilled&n=${result.count}`);
}

export async function startYear(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  const to = id(form.get("to"));
  if (!lang || !year || !to) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let result: { moved: number };
  try {
    result = await odoo(key, M, "algharb_school_year_start", { to_year_id: to }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/year-end?year=${year}&to=${to}&done=started&n=${result.moved}`);
}

// ------------------------------------------------------------------ teachers, rooms, timetable

/** Where to go back after a teachers/timetable form: a page of the School area only. */
function backTo(form: FormData, lang: string, fallback: string, done: string) {
  const back = text(form, "back", 300);
  const target = (back.startsWith(`/${lang}/school/`) || back.startsWith(`/${lang}/teacher/`)) && !back.includes("//") ? back : `/${lang}${fallback}`;
  const clean = target.replace(/([?&])done=[^&]*&?/, "$1").replace(/[?&]$/, "");
  return `${clean}${clean.includes("?") ? "&" : "?"}done=${done}`;
}

export async function saveTeacher(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    name: text(form, "name", 80), phone: text(form, "phone", 32), email: text(form, "email", 120), specialty: text(form, "specialty", 120),
    weekly_hours: text(form, "weekly_hours", 5), note: text(form, "note", 500), active: form.get("active") === "0" ? "0" : "1",
  };
  if (!values.name) return { error: "name", values };
  if (values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) return { error: "email", values };
  const hours = values.weekly_hours ? parseAmount(values.weekly_hours) : 0;
  if (hours === null || hours > 60) return { error: "hours", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let teacher: { id: number };
  try {
    teacher = await odoo<{ id: number }>(key, M, "algharb_school_teacher_save", {
      vals: { id: id(form.get("id")) ?? false, ...values, weekly_hours: hours, active: values.active === "1" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(id(form.get("id")) ? `/${lang}/school/teachers/${teacher.id}?done=teacher` : `/${lang}/school/teachers/${teacher.id}?done=teacherNew`);
}

export async function saveRoom(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { name: text(form, "name", 40), capacity: text(form, "capacity", 4) };
  if (!values.name) return { error: "name", values };
  const capacity = values.capacity ? parseAmount(values.capacity) : 0;
  if (capacity === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_room_save", {
      vals: { id: id(form.get("id")) ?? false, name: values.name, capacity: Math.round(capacity), active: form.get("active") !== "0" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/teachers", "room"));
}

export async function inviteTeacher(_prev: InviteState, form: FormData): Promise<InviteState> {
  const lang = langOf(form);
  const teacher = id(form.get("teacher"));
  if (!lang || !teacher) return { error: "generic" };
  const values = { email: text(form, "email", 120) };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) return { error: "email", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    const result = await odoo<{ url: string; teacher: { login: { invite?: InviteLink } } }>(key, M, "algharb_school_teacher_invite",
      { teacher_id: teacher, email: values.email, lang, link_base: await requestBaseUrl() }, lang);
    return { url: result.url || "-", invite: result.teacher.login.invite ?? null, values };
  } catch (e) {
    return { error: message(e), values };
  }
}

export async function revokeTeacher(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const teacher = id(form.get("teacher"));
  if (!lang || !teacher) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_teacher_revoke", { teacher_id: teacher }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/teachers/${teacher}?done=teacherRevoked`);
}

export async function saveAssignment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  // The class and subject come together ("12:34") from the teacher's page, or apart from the timetable.
  const pair = text(form, "class_subject", 20).split(":");
  const cls = id(form.get("class")) ?? id(pair[0]);
  const subject = id(form.get("subject")) ?? id(pair[1]);
  const teacher = id(form.get("teacher"));
  const values = { class_subject: text(form, "class_subject", 20), hours: text(form, "hours", 5), teacher: text(form, "teacher", 9) };
  if (!cls || !subject) return { error: "subjectChoice", values };
  if (!teacher) return { error: "teacherChoice", values };
  const hours = values.hours ? parseAmount(values.hours) : 0;
  if (hours === null || hours > 40) return { error: "hours", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_assignment_save", { vals: { class_id: cls, subject_id: subject, teacher_id: teacher, hours } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, `/school/teachers/${teacher}`, "assignment"));
}

export async function deleteAssignment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const assignment = id(form.get("assignment"));
  if (!lang || !assignment) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_assignment_delete", { assignment_id: assignment }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/teachers", "assignmentRemoved"));
}

export async function saveLesson(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  if (!lang || !cls) return { error: "generic" };
  const values = {
    weekday: text(form, "weekday", 1), start: text(form, "start", 5), end: text(form, "end", 5), subject: text(form, "subject", 9),
    teacher: text(form, "teacher", 9), room: text(form, "room", 9),
  };
  if (!["0", "1", "2", "3", "4", "5"].includes(values.weekday)) return { error: "weekday", values };
  const start = parseTime(values.start);
  const end = parseTime(values.end);
  if (!start || !end) return { error: "time", values };
  if (end <= start) return { error: "timeOrder", values };
  if (!id(values.subject)) return { error: "subjectChoice", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  // "" = the subject's teacher (or the class's room); "0" = nobody.
  const pick = (v: string) => (v === "" ? {} : { v: id(v) || false });
  const teacher = pick(values.teacher);
  const room = pick(values.room);
  try {
    await odoo(key, M, "algharb_school_slot_save", {
      vals: {
        id: id(form.get("id")) ?? false, class_id: cls, subject_id: id(values.subject), weekday: values.weekday, start, end,
        ...("v" in teacher ? { teacher_id: teacher.v } : {}), ...("v" in room ? { room_id: room.v } : {}),
      },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, `/school/timetable?class=${cls}`, "lesson"));
}

export async function deleteLesson(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const lesson = id(form.get("lesson"));
  if (!lang || !lesson) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_slot_delete", { slot_id: lesson }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/timetable", "lessonRemoved"));
}

// ------------------------------------------------------------------ online admissions

export async function saveAdmissionSettings(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { year_id: text(form, "year_id", 9), note: text(form, "note", 2000),
    cndp_number: text(form, "cndp_number", 60), hosting: text(form, "hosting", 2) };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_admission_settings_save", { vals: { year_id: id(values.year_id) ?? false, note: values.note,
      cndp_number: values.cndp_number, hosting: values.hosting } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/admissions?done=admissionSettings`);
}

const ADMISSION_ACTIONS = ["review", "waitlist", "refuse", "cancel", "reopen"] as const;

export async function decideAdmission(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const app = id(form.get("application"));
  const action = String(form.get("action") ?? "");
  if (!lang || !app || !(ADMISSION_ACTIONS as readonly string[]).includes(action)) return { error: "generic" };
  const values = { reason: text(form, "reason", 1000) };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_admission_action", { application_id: app, action, reason: values.reason || false }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/admissions/${app}?done=admission${action[0].toUpperCase()}${action.slice(1)}`);
}

export async function acceptAdmission(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const app = id(form.get("application"));
  if (!lang || !app) return { error: "generic" };
  const values = { class_id: text(form, "class_id", 9), family: text(form, "family", 9), bill: form.get("bill") === "1" ? "1" : "",
    invoice_date: text(form, "invoice_date", 10) };
  const cls = id(values.class_id);
  if (!cls) return { error: "classChoice", values };
  if (!isDate(values.invoice_date)) return { error: "date", values };
  const family = values.family === "new" ? "new" : id(values.family) ?? "auto";
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_admission_accept", {
      application_id: app, class_id: cls, family, bill: values.bill === "1", invoice_date: values.invoice_date || false,
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/admissions/${app}?done=admissionAccepted`);
}

// ------------------------------------------------------------------ class diary, announcements, families' messages

export async function saveDiary(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cls = id(form.get("class"));
  if (!lang || !cls) return { error: "generic" };
  const values = { subject: text(form, "subject", 9), date: text(form, "date", 10), content: text(form, "content", 4000),
    homework: text(form, "homework", 4000), due_date: text(form, "due_date", 10) };
  if (!id(values.subject)) return { error: "subjectChoice", values };
  if (!values.date || !isDate(values.date) || !isDate(values.due_date)) return { error: "date", values };
  if (!values.content && !values.homework) return { error: "diaryEmpty", values };
  if (values.homework && !values.due_date) return { error: "dueDate", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let saved: { entry: { id: number } | null };
  try {
    saved = await odoo(key, M, "algharb_school_diary_save", { vals: { class_id: cls, subject_id: Number(values.subject), date: values.date,
      content: values.content, homework: values.homework, due_date: values.due_date || false } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  const next = backTo(form, lang, "/school/diary", "diary").replace(/([?&])edit=[^&]*&?/, "$1");
  // Files chosen in the form are sent next by the browser (one request each), then it goes on to `next`.
  if (form.get("with_files") === "1" && saved.entry) return { entry: saved.entry.id, next, values };
  redirect(next);
}

export async function deleteDiary(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const entry = id(form.get("entry"));
  if (!lang || !entry) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_diary_delete", { entry_id: entry }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/diary", "diaryRemoved").replace(/([?&])edit=[^&]*&?/, "$1"));
}

export async function postAnnouncement(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  // Several levels or classes: one checkbox each, all named "target".
  const targets = [...new Set(form.getAll("target").map(id).filter((v): v is number => v !== null))].slice(0, 100);
  const values = { title: text(form, "title", 120), body: text(form, "body", 4000), audience: text(form, "audience", 6),
    target: targets.join(","), email: form.get("email") === "1" ? "1" : "" };
  if (!values.title || !values.body) return { error: "announcementEmpty", values };
  const audience = ["school", "level", "class"].includes(values.audience) ? values.audience : "class";
  if (audience !== "school" && targets.length === 0) return { error: audience === "level" ? "level" : "classChoice", values };
  const withFiles = form.get("with_files") === "1";
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let posted: { announcement: { id: number } };
  try {
    posted = await odoo(key, M, "algharb_school_announcement_post", {
      vals: { title: values.title, body: values.body, audience, level_ids: audience === "level" ? targets : [],
        class_ids: audience === "class" ? targets : [], email: values.email === "1", files_to_come: withFiles },
      link_base: await requestBaseUrl() }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  const next = backTo(form, lang, "/school/messages", "announcement");
  // The browser sends the chosen files next (one request each), asks for the email, then goes on to `next`.
  if (withFiles) return { entry: posted.announcement.id, next, values };
  redirect(next);
}

export async function deleteAnnouncement(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const notice = id(form.get("announcement"));
  if (!lang || !notice) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_announcement_delete", { announcement_id: notice }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/messages", "announcementRemoved"));
}

export async function sendFamilyMessage(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const values = { body: text(form, "body", 4000), student: text(form, "student", 9) };
  if (!values.body) return { error: "messageEmpty", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_message_send", { partner_id: family, body: values.body,
      student_id: id(values.student) ?? false, link_base: await requestBaseUrl() }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/messages/${family}?done=messageSent`);
}

// ------------------------------------------------------------------ transport and canteen

export async function saveBus(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { id: text(form, "id", 9), name: text(form, "name", 60), plate: text(form, "plate", 20), seats: text(form, "seats", 4),
    driver: text(form, "driver", 80), driver_phone: text(form, "driver_phone", 30), attendant: text(form, "attendant", 80),
    driver_id: text(form, "driver_id", 9), attendant_id: text(form, "attendant_id", 9) };
  if (!values.name) return { error: "name", values };
  // With the staff module the driver and attendant are picked from the employees; their names follow the file.
  const picked = form.has("driver_id");
  const staff = picked ? { driver_id: id(form.get("driver_id")) ?? false, attendant_id: id(form.get("attendant_id")) ?? false } : {};
  const typed = { name: values.name, plate: values.plate, ...(picked ? {} : { driver: values.driver, driver_phone: values.driver_phone, attendant: values.attendant }) };
  const seats = Number(values.seats || "30");
  if (!Number.isInteger(seats) || seats < 1 || seats > 120) return { error: "seats", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_bus_save", { vals: { ...typed, ...staff, id: id(values.id) ?? false, seats } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/transport?done=bus`);
}

export async function saveRoute(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { id: text(form, "id", 9), name: text(form, "name", 60), bus_id: text(form, "bus_id", 9), fee: text(form, "fee", 12) };
  const names = form.getAll("stop_name").map((v) => String(v).trim().slice(0, 80));
  const ids = form.getAll("stop_id").map((v) => String(v));
  const pickups = form.getAll("stop_pickup").map((v) => String(v).trim());
  const dropoffs = form.getAll("stop_dropoff").map((v) => String(v).trim());
  const stops = names.map((name, i) => ({ id: id(ids[i]) ?? 0, name, pickup: pickups[i] ?? "", dropoff: dropoffs[i] ?? "" })).filter((s) => s.name).slice(0, 40);
  const tripBuses = form.getAll("trip_bus").map((v) => String(v));
  const starts = form.getAll("trip_start").map((v) => String(v).trim());
  const ends = form.getAll("trip_end").map((v) => String(v).trim());
  const days = form.getAll("trip_days").map((v) => String(v).replace(/[^0-6]/g, "").slice(0, 7));
  const trips = form.getAll("trip_direction").map((v) => String(v)).slice(0, 2)
    .filter((d): d is Direction => (DIRECTIONS as string[]).includes(d))
    .map((direction, i) => ({ direction, bus_id: id(tripBuses[i]) ?? 0, start: starts[i] ?? "", end: ends[i] ?? "", weekdays: days[i] ?? "012345" }));
  const specialsRaw = form.get("specials");
  const specials = specialsRaw === null ? null : parseSpecials(String(specialsRaw));
  const echo = { ...values, stops: JSON.stringify(stops), trips: JSON.stringify(trips), ...(specialsRaw !== null ? { specials: String(specialsRaw).slice(0, 20000) } : {}) };
  if (specials === undefined) return { error: "generic", values: echo };
  if (!values.name) return { error: "name", values: echo };
  const fee = parseAmount(values.fee || "0");
  if (fee === null) return { error: "amount", values: echo };
  for (const s of stops) {
    if ((s.pickup && parseTime(s.pickup) === null) || (s.dropoff && parseTime(s.dropoff) === null)) return { error: "time", values: echo };
  }
  for (const tr of [...trips, ...(specials ?? [])]) {
    if ((tr.start && parseTime(tr.start) === null) || (tr.end && parseTime(tr.end) === null)) return { error: "time", values: echo };
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values: echo };
  let row: { id: number };
  try {
    row = await odoo<{ id: number }>(key, M, "algharb_school_route_save", {
      vals: { id: id(values.id) ?? false, name: values.name, bus_id: id(values.bus_id) ?? false, fee, stops,
        trips: trips.map((tr) => ({ ...tr, bus_id: tr.bus_id || false })),
        ...(specials ? { specials: specials.map((sp) => ({ ...sp, id: sp.id || false, bus_id: sp.bus_id || false })) } : {}) } }, lang);
  } catch (e) {
    return { error: message(e), values: echo };
  }
  redirect(`/${lang}/school/transport/${row.id}?done=route`);
}

export async function archiveRoute(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const route = id(form.get("route"));
  if (!lang || !route) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_route_archive", { route_id: route }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/transport?done=routeArchived`);
}

type SpecialVals = { id: number; direction: Direction; weekdays: string; level_ids: number[]; bus_id: number; start: string; end: string };

/** The special trips the route form sends (as JSON): only known fields, at most 12; undefined when malformed. */
function parseSpecials(raw: string): SpecialVals[] | undefined {
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(rows) || rows.length > 12) return undefined;
  const out: SpecialVals[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") return undefined;
    const x = r as Record<string, unknown>;
    if (!(DIRECTIONS as readonly unknown[]).includes(x.direction)) return undefined;
    out.push({ id: id(String(x.id ?? "")) ?? 0, direction: x.direction as Direction,
      weekdays: String(x.weekdays ?? "").replace(/[^0-6]/g, "").slice(0, 7),
      level_ids: Array.isArray(x.level_ids) ? x.level_ids.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0).slice(0, 50) : [],
      bus_id: id(String(x.bus_id ?? "")) ?? 0, start: String(x.start ?? "").trim().slice(0, 8), end: String(x.end ?? "").trim().slice(0, 8) });
  }
  return out;
}

/** The pupils' own bus times on a route, all at once: the time the bus picks each one up in the morning and drops
 * them off in the afternoon ("" = their stop's time). */
export async function saveBusTimes(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const route = id(form.get("route"));
  if (!lang || !route) return { error: "generic" };
  const values: Record<string, string> = {};
  const rows: { student_id: number; pickup?: string; dropoff?: string }[] = [];
  const time = (v: string) => /^([01]?\d|2[0-3])[:hH.]([0-5]\d)$/.test(v);
  for (const raw of form.getAll("pupil").slice(0, 300)) {
    const student = id(raw);
    if (!student) continue;
    const row: (typeof rows)[number] = { student_id: student };
    for (const way of ["pickup", "dropoff"] as const) {
      const name = `${way}_${student}`;
      if (!form.has(name)) continue;
      const v = text(form, name, 5);
      values[name] = v;
      if (v && !time(v)) return { error: "busTime", values };
      row[way] = v;
    }
    rows.push(row);
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_bus_times", { route_id: route, rows }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/transport", "busTimes"));
}

/** The school notes that a pupil will not ride on a day (one way or both), or cancels it. */
export async function schoolRideSkip(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), date: text(form, "date", 10), direction: text(form, "direction", 12) || "both",
    cancel: form.get("cancel") ? "1" : "" };
  if (!student) return { error: "pupilChoice", values };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) return { error: "date", values };
  if (!["both", ...DIRECTIONS].includes(values.direction)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_ride_skip", { student_id: student, date: values.date, direction: values.direction,
      cancel: Boolean(values.cancel) }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/transport", values.cancel ? "rideBack" : "rideSkip"));
}

export async function assignTransport(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), route: text(form, "route", 9), stop: text(form, "stop", 9),
    direction: text(form, "direction", 12) || "both" };
  const stop = values.stop === "home" ? "home" : id(values.stop) ?? false;
  if (!student) return { error: "pupilChoice", values };
  if (!["both", ...DIRECTIONS].includes(values.direction)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_transport_assign", { student_id: student, route_id: id(values.route) ?? false,
      stop_id: stop, direction: values.direction }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/transport", id(values.route) ? "assigned" : values.direction === "both" ? "unassigned" : "tripOff"));
}

export async function saveMeals(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const date = text(form, "date", 10);
  if (!lang || !date || !isDate(date)) return { error: "date" };
  const ate = form.getAll("ate").map((v) => id(v)).filter((v): v is number => v !== null);
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_meals_save", { date, student_ids: ate }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/canteen?date=${date}&done=meals`);
}

export async function saveMenus(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const week = text(form, "date", 10);
  if (!lang || !isDate(week)) return { error: "generic" };
  const days = form.getAll("day").map((v) => String(v)).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)).slice(0, 7);
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    for (const day of days) {
      const field = (f: string) => text(form, `${f}_${day}`, 120);
      await odoo(key, M, "algharb_school_menu_save", { vals: { date: day, starter: field("starter"), main: field("main"), dessert: field("dessert"), note: field("note") } }, lang);
    }
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/canteen?date=${week}&done=menus`);
}

export async function assignCanteen(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), plan: text(form, "plan", 5), allergies: text(form, "allergies", 200), date: text(form, "date", 10) };
  const student = id(values.student);
  if (!student) return { error: "pupilChoice", values };
  if (!["none", "month", "meal"].includes(values.plan)) return { error: "plan", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_canteen_assign", { student_id: student, plan: values.plan, allergies: values.allergies }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/canteen?${isDate(values.date) && values.date ? `date=${values.date}&` : ""}done=canteenPupil`);
}

export async function saveCanteenSettings(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { canteen_fee: text(form, "canteen_fee", 12), meal_price: text(form, "meal_price", 12) };
  const fee = parseAmount(values.canteen_fee || "0");
  const price = parseAmount(values.meal_price || "0");
  if (fee === null || price === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_canteen_settings", { canteen_fee: fee, meal_price: price }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/canteen?done=canteenSettings`);
}

/** Today's buses on the road, for the live map (polled by the page). */
export async function liveMap(lang: string): Promise<LiveMap | null> {
  if (!isLocale(lang) || !odooConfigured()) return null;
  const session = await getSession();
  if (!session) return null;
  try {
    return await odoo<LiveMap>(session.key, M, "algharb_school_live", {}, lang);
  } catch {
    return null;
  }
}

const crewDone = (lang: string, done: string) => redirect(`/${lang}/school/transport/live?done=${done}#crew`);

/** Adds or changes a bus's driver or attendant (the director). */
export async function saveCrew(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const values = Object.fromEntries(["name", "role", "phone", "email", "bus_id"].map((k) => [k, String(form.get(k) ?? "").trim()]));
  if (!lang) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  const crew = id(form.get("id"));
  try {
    await odoo(key, M, "algharb_school_crew_save", { vals: { ...values, bus_id: id(values.bus_id), ...(crew ? { id: crew } : {}) } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  crewDone(lang, crew ? "crewSaved" : "crewAdded");
  return {};
}

export type CrewInviteState = SchoolFormState & { url?: string; login?: string; emailed?: boolean; invite?: InviteLink };

/** Opens the crew member's account: a link to choose a password (to send by WhatsApp or SMS, emailed if possible). */
export async function inviteCrew(_prev: CrewInviteState, form: FormData): Promise<CrewInviteState> {
  const lang = langOf(form);
  const crew = id(form.get("crew"));
  if (!lang || !crew) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    const r = await odoo<{ url: string; login: string; emailed: boolean; crew: CrewMember }>(key, M, "algharb_school_crew_invite",
      { crew_id: crew, lang, link_base: await requestBaseUrl() }, lang);
    return { url: r.url, login: r.login, emailed: r.emailed, invite: r.crew.invite ?? null };
  } catch (e) {
    return { error: message(e) };
  }
}

/** sign_out: every phone and browser of the crew member is signed out; revoke: the account is closed; delete. */
export async function crewAccess(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const crew = id(form.get("crew"));
  const what = String(form.get("what") ?? "");
  const methods: Record<string, [string, string]> = {
    sign_out: ["algharb_school_crew_sign_out", "crewSignedOut"],
    revoke: ["algharb_school_crew_revoke", "crewRevoked"],
    delete: ["algharb_school_crew_delete", "crewDeleted"],
    cancel_invite: ["algharb_school_crew_invite_cancel", "inviteCancelled"],
  };
  if (!lang || !crew || !Object.hasOwn(methods, what)) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, methods[what][0], { crew_id: crew }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  crewDone(lang, methods[what][1]);
  return {};
}

/** The director's settings of a kind of lesson observation, or a new kind. */
export async function saveObsCategory(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    id: text(form, "id", 9), name: text(form, "name", 40), icon: text(form, "icon", 4), polarity: text(form, "polarity", 10),
    notify: text(form, "notify", 10), threshold_count: text(form, "threshold_count", 3), threshold_days: text(form, "threshold_days", 3),
    active: form.get("active") === "1" ? "1" : "",
  };
  const catId = id(values.id);
  if (!catId && !values.name) return { error: "name", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_obs_category_save", {
      vals: {
        id: catId ?? false, name: values.name, icon: values.icon || false, polarity: values.polarity || false, notify: values.notify || false,
        threshold_count: Number(values.threshold_count) || false, threshold_days: Number(values.threshold_days) || false,
        active: catId ? values.active === "1" : true,
      },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/observations/settings?done=obsKind`);
}

/** The director adds or changes a competency of a subject's grid (names in each language). */
export async function saveCompetency(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    id: text(form, "id", 9), subject_id: text(form, "subject_id", 9), level_id: text(form, "level_id", 9), term: text(form, "term", 1),
    code: text(form, "code", 12), name_ar: text(form, "name_ar", 160), name_fr: text(form, "name_fr", 160), name_en: text(form, "name_en", 160),
    active: form.get("active") === "1" ? "1" : "",
  };
  const compId = id(values.id);
  if (!values.code) return { error: "code", values };
  if (!compId && !values.name_ar && !values.name_fr && !values.name_en) return { error: "name", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  const names: Record<string, string> = {};
  for (const l of ["ar", "fr", "en"] as const) if (form.has(`name_${l}`)) names[l] = values[`name_${l}`];
  try {
    await odoo(key, M, "algharb_school_comp_save", {
      vals: { id: compId ?? false, subject_id: id(values.subject_id) ?? false, term: values.term || "1", code: values.code, names,
        ...(compId ? { active: values.active === "1" } : {}) },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/competencies?level=${id(values.level_id) ?? ""}&done=competency`);
}

/** Publishes a subject's grid to its teachers (or takes it back). */
export async function publishCompetencies(form: FormData) {
  const lang = langOf(form);
  if (!lang) return;
  const key = await keyFor(lang);
  const subject = id(form.get("subject_id"));
  const level = id(form.get("level_id")) ?? "";
  if (!key || !subject) redirect(`/${lang}/school/competencies?level=${level}`);
  let error = "";
  try {
    await odoo(key, M, "algharb_school_comp_publish", { subject_id: subject, published: form.get("published") === "1" }, lang);
  } catch (e) {
    error = message(e);
  }
  redirect(`/${lang}/school/competencies?level=${level}&${error ? `error=${encodeURIComponent(error.slice(0, 200))}` : "done=published"}`);
}

/** The director turns observations during lessons or competency assessment on or off for the whole school. */
export async function saveFeature(form: FormData) {
  const lang = langOf(form);
  if (!lang) return;
  const feature = form.get("feature") === "competencies" ? "competencies" : "observations";
  const back = `/${lang}/school/${feature === "competencies" ? "competencies" : "observations"}`;
  const key = await keyFor(lang);
  if (!key) redirect(back);
  let error = "";
  try {
    await odoo(key, M, "algharb_school_features_save", { vals: { [feature]: form.get("on") === "1" } }, lang);
  } catch (e) {
    error = message(e);
  }
  redirect(`${back}?${error ? `error=${encodeURIComponent(error.slice(0, 200))}` : `done=${form.get("on") === "1" ? "featureOn" : "featureOff"}`}`);
}

const EXAM_KINDS = ["test", "exam", "oral"];

/** Plans or moves a class test or exam. A day with too many tests for the class is reported back, not refused. */
export async function saveExam(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { pair: text(form, "pair", 20), date: text(form, "date", 10), kind: text(form, "kind", 8), start: text(form, "start", 5),
    duration: text(form, "duration", 3), test: text(form, "test", 1), topics: text(form, "topics", 2000), id: text(form, "id", 9) };
  const [cls, subject] = values.pair.split(":").map((x) => id(x));
  if (!cls || !subject) return { error: "subjectChoice", values };
  if (!values.date || !isDate(values.date)) return { error: "date", values };
  if (values.start && !/^\d{1,2}:\d{2}$/.test(values.start)) return { error: "time", values };
  if (!EXAM_KINDS.includes(values.kind) || !/^[1-4]$/.test(values.test)) return { error: "generic", values };
  const duration = Number(values.duration) || 60;
  if (duration < 5 || duration > 480) return { error: "examDuration", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let crowded = false;
  try {
    const res = await odoo<{ crowded: boolean }>(key, M, "algharb_school_exam_save", { vals: { id: id(values.id) || false, class_id: cls,
      subject_id: subject, date: values.date, kind: values.kind, start: values.start || false, duration, test: Number(values.test),
      topics: values.topics } }, lang);
    crowded = res.crowded;
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/exams", crowded ? "examCrowded" : "examSaved").replace(/([?&])edit=[^&]*&?/, "$1"));
}

export async function deleteExam(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const exam = id(form.get("exam"));
  if (!lang || !exam) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_exam_delete", { exam_id: exam }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/exams", "examRemoved").replace(/([?&])edit=[^&]*&?/, "$1"));
}

export type MassarSheet = { name: string; pupils: number; columns: { index: number; header: string; filled: number }[] };
export type MassarFilled = { filename: string; data: string; scale: number; written: number; unknown: number;
  no_mark: { code: string; name: string }[]; missing: { code: string; name: string }[]; no_code: string[] };
export type MassarResult = { error?: string; sheets?: MassarSheet[]; filled?: MassarFilled };

const MASSAR_MAX = 4 * 1024 * 1024;

async function massarFile(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "massarFile" };
  if (file.size > MASSAR_MAX || !/\.xlsx$/i.test(file.name)) return { error: "massarFile" };
  return { file, data: Buffer.from(await file.arrayBuffer()).toString("base64") };
}

/** Reads a marks file exported from Massar: its sheets of pupils and the columns marks can go to. */
export async function scanMassar(form: FormData): Promise<MassarResult> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const f = await massarFile(form);
  if ("error" in f) return { error: f.error };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    const res = await odoo<{ sheets: MassarSheet[] }>(key, M, "algharb_school_massar_scan", { data_b64: f.data }, lang);
    return { sheets: res.sheets };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Writes the class's marks of one subject, term and test into the chosen column, and gives the file back. */
export async function fillMassar(form: FormData): Promise<MassarResult> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const [cls, subject] = text(form, "pair", 20).split(":").map((x) => id(x));
  const column = id(form.get("column"));
  const term = text(form, "term", 1);
  const test = text(form, "test", 1);
  const scale = text(form, "scale", 2);
  if (!cls || !subject) return { error: "subjectChoice" };
  if (!column || !["1", "2"].includes(term) || !/^[1-4]$/.test(test)) return { error: "massarChoice" };
  const f = await massarFile(form);
  if ("error" in f) return { error: f.error };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    const filled = await odoo<MassarFilled>(key, M, "algharb_school_massar_fill", { data_b64: f.data, sheet: text(form, "sheet", 64),
      column, class_id: cls, subject_id: subject, term, test: Number(test), scale: ["10", "20"].includes(scale) ? Number(scale) : false,
      filename: f.file.name.slice(0, 120) }, lang);
    return { filled };
  } catch (e) {
    return { error: message(e) };
  }
}

const REASONS = ["sick", "training", "official", "personal", "other"];

/** Records or changes a teacher's absence, then opens it to decide what happens to the lessons it hits. */
export async function saveAbsence(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { id: text(form, "id", 9), teacher: text(form, "teacher", 9), date_from: text(form, "date_from", 10), date_to: text(form, "date_to", 10),
    partial: form.get("partial") === "1" ? "1" : "", start: text(form, "start", 5), end: text(form, "end", 5), reason: text(form, "reason", 10),
    justified: form.get("justified") === "1" ? "1" : "", note: text(form, "note", 200) };
  if (!id(values.teacher)) return { error: "teacherChoice", values };
  if (!values.date_from || !isDate(values.date_from) || !isDate(values.date_to)) return { error: "date", values };
  if (values.partial && (!/^\d{1,2}:\d{2}$/.test(values.start) || !/^\d{1,2}:\d{2}$/.test(values.end))) return { error: "time", values };
  if (!REASONS.includes(values.reason)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let absence: number;
  try {
    const res = await odoo<{ absence: { id: number } }>(key, M, "algharb_school_absence_save", { vals: { id: id(values.id) || false,
      teacher_id: Number(values.teacher), date_from: values.date_from, date_to: values.partial ? values.date_from : values.date_to || values.date_from,
      partial: Boolean(values.partial), start: values.start || false, end: values.end || false, reason: values.reason,
      justified: Boolean(values.justified), note: values.note } }, lang);
    absence = res.absence.id;
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/absences/${absence}?done=absenceSaved`);
}

export async function deleteAbsence(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const absence = id(form.get("absence"));
  if (!lang || !absence) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_absence_delete", { absence_id: absence }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/absences?done=absenceRemoved`);
}

/** Decides one missed lesson: a substitute, supervised study, cancelled (families told), or undecided again. */
export async function setCover(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const absence = id(form.get("absence"));
  const slot = id(form.get("slot"));
  const date = text(form, "date", 10);
  if (!lang || !absence || !slot || !date || !isDate(date)) return { error: "generic" };
  const values = { state: text(form, "state", 10), substitute: text(form, "substitute", 9), note: text(form, "note", 200) };
  if (values.state && !["covered", "study", "cancelled"].includes(values.state)) return { error: "generic", values };
  if (values.state === "covered" && !id(values.substitute)) return { error: "substituteChoice", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_cover_set", { absence_id: absence, slot_id: slot, date, state: values.state || false,
      substitute_id: values.state === "covered" ? Number(values.substitute) : false, note: values.note }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/absences/${absence}?done=${values.state === "cancelled" ? "coverCancelled" : "coverSaved"}#l${slot}-${date}`);
}

const KINDS = ["behaviour", "disrespect", "violence", "cheating", "phone", "damage", "uniform", "other"];

/** Reports an incident (a teacher for their own classes, or the office); the office decides the measure later. */
export async function reportIncident(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), kind: text(form, "kind", 12), date: text(form, "date", 10), description: text(form, "description", 2000) };
  if (!id(values.student)) return { error: "pupilChoice", values };
  if (!KINDS.includes(values.kind) || !isDate(values.date)) return { error: "generic", values };
  if (!values.description) return { error: "incidentEmpty", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_incident_report", { vals: { student_id: Number(values.student), kind: values.kind,
      date: values.date || false, description: values.description } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/life", "incidentReported"));
}

/** The office's decision on an incident. */
export async function decideIncident(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const incident = id(form.get("incident"));
  if (!lang || !incident) return { error: "generic" };
  const values = { state: text(form, "state", 10), measure: text(form, "measure", 16), exclusion_from: text(form, "exclusion_from", 10),
    exclusion_days: text(form, "exclusion_days", 2), note: text(form, "note", 1000) };
  if (!["decided", "dismissed", "reported"].includes(values.state) || !isDate(values.exclusion_from)) return { error: "generic", values };
  if (values.state === "decided" && values.measure === "exclusion" && (!values.exclusion_from || !(Number(values.exclusion_days) >= 1))) {
    return { error: "exclusion", values };
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_incident_decide", { incident_id: incident, state: values.state, measure: values.measure || false,
      exclusion_from: values.exclusion_from || false, exclusion_days: Number(values.exclusion_days) || 0, note: values.note }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/life", values.state === "decided" ? "incidentDecided" : "incidentSaved"));
}

/** Lets a pupil leave school during the day. */
export async function saveExit(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), reason: text(form, "reason", 12), relation: text(form, "relation", 10),
    picked_by: text(form, "picked_by", 120), id_number: text(form, "id_number", 20), out_at: text(form, "out_at", 16), note: text(form, "note", 200) };
  if (!id(values.student)) return { error: "pupilChoice", values };
  if (!values.picked_by) return { error: "pickedBy", values };
  if (values.out_at && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.out_at)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_exit_save", { vals: { student_id: Number(values.student), reason: values.reason, relation: values.relation,
      picked_by: values.picked_by, id_number: values.id_number, out_at: values.out_at || false, note: values.note } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/life", "exitSaved"));
}

export async function exitBack(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const exit = id(form.get("exit"));
  if (!lang || !exit) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_exit_back", { exit_id: exit }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/life", "exitBack"));
}

/** Records a visit to the infirmary. */
export async function saveVisit(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), complaint: text(form, "complaint", 200), action: text(form, "action", 16),
    at: text(form, "at", 16), care_note: text(form, "care_note", 2000) };
  if (!id(values.student)) return { error: "pupilChoice", values };
  if (!values.complaint) return { error: "complaint", values };
  if (values.at && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.at)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_infirmary_save", { vals: { student_id: Number(values.student), complaint: values.complaint,
      action: values.action, at: values.at || false, care_note: values.care_note } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/life", "visitSaved"));
}

const CAL_KINDS = ["public", "vacation", "closure", "event"];

/** Adds or changes a day off or an event of the school calendar. */
export async function saveCalendarEntry(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const levels = form.getAll("level").map((x) => id(x)).filter((x): x is number => Boolean(x));
  const values = { id: text(form, "id", 9), name: text(form, "name", 120), kind: text(form, "kind", 10), date_from: text(form, "date_from", 10),
    date_to: text(form, "date_to", 10), estimated: form.get("estimated") === "1" ? "1" : "", note: text(form, "note", 200), levels: levels.join(",") };
  if (!values.name) return { error: "calendarName", values };
  if (!CAL_KINDS.includes(values.kind)) return { error: "generic", values };
  if (!values.date_from || !isDate(values.date_from) || !isDate(values.date_to)) return { error: "date", values };
  if (values.date_to && values.date_to < values.date_from) return { error: "calendarDates", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_calendar_save", { vals: { id: id(values.id) || false, name: values.name, kind: values.kind,
      date_from: values.date_from, date_to: values.date_to || values.date_from, level_ids: levels, estimated: Boolean(values.estimated),
      note: values.note } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/calendar", "calendarSaved"));
}

export async function deleteCalendarEntry(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const entry = id(form.get("entry"));
  if (!lang || !entry) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_calendar_delete", { entry_id: entry }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/calendar", "calendarRemoved"));
}

/** Loads Morocco's public holidays and the Ministry's school breaks into a school year. */
export async function loadOfficialCalendar(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let added = 0;
  try {
    added = (await odoo<{ added: number }>(key, M, "algharb_school_calendar_load", { year_id: year }, lang)).added;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/calendar?year=${year}&done=${added ? "calendarLoaded" : "calendarUpToDate"}`);
}

// ------------------------------------------------------------------ the bus on a day (one-day changes, doors)

/** The office answers a family's one-day bus change: approved (seats checked) or refused with a reason. */
export async function decideRideChange(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const change = id(form.get("change"));
  if (!lang || !change) return { error: "generic" };
  const approve = form.get("approve") === "1";
  const values = { reason: text(form, "reason", 200) };
  if (!approve && !values.reason) return { error: "reason", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_ride_change_decide", { change_id: change, approve, reason: values.reason }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/transport/today", approve ? "changeApproved" : "changeRefused"));
}

/** The office notes a one-day change itself (approved at once), or cancels one. */
export async function saveRideChange(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const cancel = id(form.get("cancel"));
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  if (cancel) {
    try {
      await odoo(key, M, "algharb_school_ride_change_cancel", { change_id: cancel }, lang);
    } catch (e) {
      return { error: message(e) };
    }
    redirect(backTo(form, lang, "/school/transport/today", "changeCancelled"));
  }
  const values = { student: text(form, "student", 9), date: text(form, "date", 10), direction: text(form, "direction", 12) || "home",
    stop: text(form, "stop", 20), note: text(form, "note", 200) };
  const student = id(values.student);
  const [route, stop] = values.stop.split(":").map(id);
  if (!student) return { error: "pupilChoice", values };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) return { error: "date", values };
  if (!["both", ...DIRECTIONS].includes(values.direction)) return { error: "generic", values };
  if (!route || !stop) return { error: "stopChoice", values };
  try {
    await odoo(key, M, "algharb_school_ride_change_save", { student_id: student, date: values.date, direction: values.direction,
      route_id: route, stop_id: stop, note: values.note }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/transport/today", "changeSaved"));
}

/** The office accepts (the bus will use it) or refuses the position a family gave for its door. */
export async function decideDoor(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const stop = id(form.get("stop"));
  if (!lang || !stop) return { error: "generic" };
  const accept = form.get("accept") === "1";
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_stop_location", { stop_id: stop, accept }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/transport/today", accept ? "doorAccepted" : "doorRefused"));
}

/** The invitation link of a teacher or a family stops working; the access stays, a new link can be sent. */
export async function cancelInvite(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const kind = String(form.get("kind") ?? "");
  const target = id(form.get("id"));
  const methods: Record<string, [string, string, string]> = {
    teacher: ["algharb_school_teacher_invite_cancel", "teacher_id", "/school/teachers/"],
    parent: ["algharb_school_parent_invite_cancel", "partner_id", "/school/families/"],
    parent2: ["algharb_school_parent_invite_cancel", "partner_id", "/school/families/"],
  };
  if (!lang || !target || !Object.hasOwn(methods, kind)) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  const [method, param, page] = methods[kind];
  try {
    await odoo(key, M, method, { [param]: target, ...(kind === "parent2" && { second: true }) }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}${page}${target}?done=inviteCancelled`);
}

/** The office saves a pupil's health record. */
export async function saveHealth(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const student = id(form.get("student"));
  if (!lang || !student) return { error: "generic" };
  const { values, vals, error } = readHealthForm(form);
  if (error) return { error, values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_health_save", { student_id: student, vals }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/health/${student}?done=healthSaved`);
}

// ------------------------------------------------------------------ school-family contract, fees, documents

/** Issues the year's contract to every pupil without one (or to one pupil). */
export async function issueContracts(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  const student = id(form.get("student"));
  if (!lang || !year) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let issued = 0;
  try {
    issued = (await odoo<{ issued: number }>(key, M, "algharb_school_contract_issue", { year_id: year, student_ids: student ? [student] : false }, lang)).issued;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/contracts?year=${year}&done=${issued ? "contractsIssued" : "contractsUpToDate"}&n=${issued}`);
}

/** The office records that the family signed the printed contract. */
export async function signContractPaper(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const contract = id(form.get("contract"));
  if (!lang || !contract) return { error: "generic" };
  const values = { signer: text(form, "signer", 120), signed_on: text(form, "signed_on", 10) };
  if (values.signer.length < 3) return { error: "signerName", values };
  if (!values.signed_on || !isDate(values.signed_on)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_contract_paper", { contract_id: contract, signer_name: values.signer, signed_on: values.signed_on }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/contracts/${contract}?done=contractSigned`);
}

export async function cancelContract(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const contract = id(form.get("contract"));
  if (!lang || !contract) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_contract_cancel", { contract_id: contract }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/contracts/${contract}?done=contractCancelled`);
}

/** The director saves the year's clauses in the interface language (or puts the default text back). */
export async function saveContractClauses(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const reset = form.get("reset") === "1";
  const values = { text: String(form.get("text") ?? "").slice(0, 30000), insurance: text(form, "insurance", 300) };
  if (!reset && values.text.trim().length < 50) return { error: "clauses", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_contract_template_save", reset ? { year_id: year, reset: true }
      : { year_id: year, text: values.text, insurance: values.insurance }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/contracts/clauses?year=${year}&done=${reset ? "clausesReset" : "clausesSaved"}`);
}

/** What the parents' area says of the school insurance (the texts in the interface language). */
export async function saveInsurance(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { insurer: text(form, "insurer", 120), premium: text(form, "premium", 12),
    cover: String(form.get("cover") ?? "").slice(0, 3000), steps: String(form.get("steps") ?? "").slice(0, 3000) };
  const premium = parseAmount(values.premium);
  if (premium === null || premium < 0) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_insurance_save", { vals: { ...values, premium } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  const year = id(form.get("year"));
  redirect(`/${lang}/school/contracts/clauses?done=insuranceSaved${year ? `&year=${year}` : ""}`);
}

/** The director saves the fees of each level for a school year. */
export async function saveFees(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const levels = form.getAll("level").map((x) => id(x)).filter((x): x is number => Boolean(x));
  const values: Record<string, string> = {};
  const lines = [];
  for (const level of levels) {
    const line: Record<string, number | string> = { level_id: level };
    for (const f of ["tuition", "registration", "reregistration", "insurance"]) {
      const raw = text(form, `${f}_${level}`, 20);
      values[`${f}_${level}`] = raw;
      const amount = raw ? parseAmount(raw) : 0;
      if (amount === null || amount < 0) return { error: "amount", values };
      line[f] = amount;
    }
    line.reason = values[`reason_${level}`] = text(form, `reason_${level}`, 300);
    lines.push(line);
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_fees_save", { year_id: year, lines }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/fees?year=${year}&done=feesSaved`);
}

/** Announces a year's fees to every family (and on the public admission page). */
export async function publishFees(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const year = id(form.get("year"));
  if (!lang || !year) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_fees_publish", { year_id: year, email: form.get("email") === "1", link_base: await requestBaseUrl() }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/fees?year=${year}&done=feesPublished`);
}

const DOC_KINDS = ["certificate", "leaving", "report_card", "other"];

/** The office records a document asked at the desk or by phone (72 hours from now). */
export async function saveDocRequest(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { student: text(form, "student", 9), kind: text(form, "kind", 20), note: text(form, "note", 200) };
  if (!id(values.student)) return { error: "pupil", values };
  if (!DOC_KINDS.includes(values.kind)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_doc_save", { student_id: id(values.student), kind: values.kind, note: values.note }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/documents?done=docSaved`);
}

export async function setDocRequest(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const request = id(form.get("request"));
  const state = text(form, "state", 10);
  if (!lang || !request || !["done", "cancelled", "open"].includes(state)) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_doc_set", { request_id: request, state }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/school/documents?done=${state === "done" ? "docDone" : "docUpdated"}`);
}

// ------------------------------------------------------------------ guardians and the person billed
export async function saveGuardians(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const person = (prefix: string) => ({
    name: text(form, `${prefix}name`), phone: text(form, `${prefix}phone`, 32), email: text(form, `${prefix}email`), cin: text(form, `${prefix}cin`, 32),
  });
  const first = { ...person(""), relation: text(form, "relation", 12) };
  const second = { ...person("second_"), relation: text(form, "second_relation", 12) };
  const other = person("other_");
  const payer = text(form, "payer", 12);
  const address = text(form, "payer_address", 200);
  const prefixed = (prefix: string, p: Record<string, string>) => Object.fromEntries(Object.entries(p).map(([k, v]) => [prefix + k, v]));
  const values: Record<string, string> = {
    ...first, language: text(form, "language", 2), ...prefixed("second_", second), ...prefixed("other_", other), payer_address: address,
  };
  if (!first.name) return { error: "guardianName", values };
  if (payer === "second" && !second.name) return { error: "secondGuardian", values };
  if (payer === "other" && !other.name) return { error: "payerName", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_guardians_save", { partner_id: family, vals: { ...first, lang: values.language, second, payer, other, payer_address: address } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/families/${family}?done=guardiansSaved`);
}

// ------------------------------------------------------------------ payment plans and cheques
const FREQUENCIES = ["monthly", "quarterly", "yearly"];
const CHEQUE_ACTIONS: Record<string, string> = { give_back: "chequeGivenBack", cancel: "chequeCancelled", bounce: "chequeBounced", settle: "chequeSettled" };

export async function savePlan(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const partner = id(form.get("partner"));
  const year = id(form.get("year"));
  if (!lang || !partner || !year) return { error: "generic" };
  const values = { frequency: text(form, "frequency", 12), note: text(form, "note", 200) };
  if (!FREQUENCIES.includes(values.frequency)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_family_plan_save", { partner_id: partner, year_id: year, frequency: values.frequency, note: values.note }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, `/school/families/${partner}`, "planSaved"));
}

export async function savePlanSettings(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { quarter_discount: text(form, "quarter_discount", 6), year_discount: text(form, "year_discount", 6), bounce_fee: text(form, "bounce_fee", 12) };
  const quarter = parsePercent(values.quarter_discount);
  const yearly = parsePercent(values.year_discount);
  const fee = parseAmount(values.bounce_fee);
  if (quarter === null || yearly === null) return { error: "percent", values };
  if (fee === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_plan_settings_save", { vals: { quarter_discount: quarter, year_discount: yearly, bounce_fee: fee } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/cheques/plans?done=planSettingsSaved`);
}

export async function saveCheque(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = {
    partner: text(form, "partner", 9), bank: text(form, "bank", 60), number: text(form, "number", 30), drawer: text(form, "drawer", 80),
    amount: text(form, "amount", 14), due_date: text(form, "due_date", 10), received_on: text(form, "received_on", 10),
    count: text(form, "count", 2), every: text(form, "every", 1), note: text(form, "note", 200), replaces: text(form, "replaces", 9),
    split: form.get("split") === "1" ? "1" : "",
  } as Record<string, string>;
  const split = values.split ? readSplit(form, values) : [];
  if (split === "amount") return { error: "amount", values };
  if (values.split && !split.length) return { error: "splitEmpty", values };
  if (split.length) values.amount = split.reduce((sum, x) => sum + x.amount, 0).toFixed(2);
  const partner = id(values.partner);
  if (!partner) return { error: "family", values };
  if (!values.bank) return { error: "chequeBank", values };
  if (!values.number) return { error: "chequeNumber", values };
  const amount = parseAmount(values.amount);
  if (!amount) return { error: "amount", values };
  if (!values.due_date || !isDate(values.due_date) || !isDate(values.received_on)) return { error: "date", values };
  const count = Math.min(Math.max(Number(values.count) || 1, 1), 12);
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let saved = 0;
  try {
    saved = (await odoo<{ count: number }>(key, M, "algharb_school_cheque_save", { vals: {
      partner_id: partner, bank: values.bank, number: values.number, drawer: values.drawer, amount, due_date: values.due_date,
      received_on: values.received_on || false, count: split.length ? 1 : count, every: values.every === "3" ? 3 : 1, note: values.note, replaces_id: id(values.replaces) || false,
      ...(split.length ? { split } : {}),
    } }, lang)).count;
  } catch (e) {
    return { error: message(e), values };
  }
  const replaces = id(values.replaces);
  if (replaces) redirect(`/${lang}/school/cheques/${replaces}?done=chequeReplaced`);
  redirect(`${backTo(form, lang, "/school/cheques?status=portfolio", "chequesSaved")}&n=${saved}`);
}

export async function depositCheques(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const cheques = form.getAll("cheque").map((v) => id(v)).filter((v): v is number => v !== null).slice(0, 200);
  const values = { journal: text(form, "journal", 9), date: text(form, "date", 10) };
  if (cheques.length === 0) return { error: "noCheques", values };
  if (!id(values.journal)) return { error: "journal", values };
  if (!values.date || !isDate(values.date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let deposit = 0;
  try {
    deposit = (await odoo<{ id: number }>(key, M, "algharb_school_cheque_deposit", { cheque_ids: cheques, journal_id: id(values.journal), date: values.date }, lang)).id;
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/cheques/deposits/${deposit}?done=chequesDeposited`);
}

export async function chequeAction(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const cheque = id(form.get("cheque"));
  const action = text(form, "action", 12);
  if (!lang || !cheque || !CHEQUE_ACTIONS[action]) return { error: "generic" };
  const values = { date: text(form, "date", 10), reason: text(form, "reason", 200), fee: text(form, "fee", 12), note: text(form, "note", 200) };
  const fee = parseAmount(values.fee);
  if (action === "bounce" && (!isDate(values.date) || fee === null)) return { error: fee === null ? "amount" : "date", values };
  if (action === "settle" && !values.note) return { error: "settleNote", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_cheque_action", { cheque_id: cheque, action, vals: { date: values.date || false, reason: values.reason, fee: fee || 0, note: values.note } }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/cheques/${cheque}?done=${CHEQUE_ACTIONS[action]}`);
}

/** The office accepts the reason a family gave for an absence, or refuses it with an answer. */
export async function decideAbsence(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const alert = id(form.get("alert"));
  if (!lang || !alert) return { error: "generic" };
  const accept = form.get("accept") === "1";
  const values = { answer: text(form, "answer", 200) };
  if (!accept && !values.answer) return { error: "reason", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_absence_decide", { alert_id: alert, accept, answer: values.answer }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(backTo(form, lang, "/school/attendance/alerts", accept ? "reasonAccepted" : "reasonRefused"));
}

/** The office called a family that no absence alert reached. */
export async function markFamilyCalled(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const alert = id(form.get("alert"));
  if (!lang || !alert) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, M, "algharb_school_absence_called", { alert_id: alert }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(backTo(form, lang, "/school/attendance/alerts", "familyCalled"));
}

// ------------------------------------------------------------------ the cash register
const CASH_KINDS = ["expense", "deposit", "topup"];

/** A small expense, a deposit at the bank or cash brought from it. */
export async function moveCash(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { kind: text(form, "kind", 8), amount: text(form, "amount", 14), category: text(form, "category", 12), reason: text(form, "reason", 120), date: text(form, "date", 10) };
  const amount = parseAmount(values.amount);
  if (!CASH_KINDS.includes(values.kind)) return { error: "generic", values };
  if (!amount) return { error: "amount", values };
  if (!values.reason) return { error: "cashReason", values };
  if (!isDate(values.date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_cash_move", { kind: values.kind, amount, reason: values.reason, category: values.category || false, date: values.date }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/cash?date=${values.date}&done=cashMoved`);
}

/** Closing, reopening, cancelling a movement and the first amount in the drawer. */
export async function cashAction(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const action = text(form, "action", 6);
  const date = text(form, "date", 10);
  const values: Record<string, string> = { reason: text(form, "reason", 200), amount: text(form, "amount", 14) };
  for (const [name, value] of form.entries()) if (name.startsWith("n_")) values[name] = String(value).slice(0, 6);
  if (!isDate(date)) return { error: "date", values };
  const target = id(form.get("id"));
  let method: string, args: Record<string, unknown>, done: string;
  if (action === "close") {
    const counts = Object.fromEntries(Object.entries(values).filter(([k, v]) => k.startsWith("n_") && v.trim()).map(([k, v]) => [k.slice(2), v.trim()]));
    if (!Object.values(counts).every((v) => /^\d{1,6}$/.test(v))) return { error: "cashCounts", values };
    method = "algharb_school_cash_close";
    args = { date, counts, reason: values.reason, expected: Number(text(form, "expected", 16)) };
    done = "cashClosed";
  } else if (action === "reopen" && target) {
    if (!values.reason) return { error: "cashReason", values };
    method = "algharb_school_cash_reopen"; args = { closing_id: target, reason: values.reason }; done = "cashReopened";
  } else if (action === "cancel" && target) {
    method = "algharb_school_cash_cancel"; args = { move_id: target }; done = "cashCancelled";
  } else if (action === "start") {
    const amount = parseAmount(values.amount);
    if (amount === null) return { error: "amount", values };
    method = "algharb_school_cash_start"; args = { amount, date }; done = "cashStarted";
  } else {
    return { error: "generic", values };
  }
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, method, args, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/cash?date=${date}&done=${done}`);
}
