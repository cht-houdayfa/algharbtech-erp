"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { monthStart, normalizeMassar, parseAmount, parsePercent, validMassar } from "@/lib/school-query";
import { getSession } from "@/lib/session";

export type SchoolFormState = { error?: string; values?: Record<string, string> };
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
  else if (v.guardian_name) vals.guardian = { name: v.guardian_name, phone: v.guardian_phone, email: v.guardian_email, lang: v.guardian_lang };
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
  const values = { name: text(form, "name", 64), cycle: text(form, "cycle", 12), tuition: text(form, "tuition", 12), registration: text(form, "registration", 12), sequence: text(form, "sequence", 4) };
  if (!values.name) return { error: "name", values };
  const tuition = parseAmount(values.tuition);
  const registration = parseAmount(values.registration);
  if (tuition === null || registration === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_level_save", {
      vals: { id: id(form.get("id")) ?? false, name: values.name, cycle: values.cycle, tuition, registration, sequence: Number(values.sequence) || 10, active: form.get("active") !== "0" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/classes?done=level`);
}

export async function saveClass(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  if (!lang) return { error: "generic" };
  const values = { name: text(form, "name", 32), level_id: text(form, "level_id", 9), capacity: text(form, "capacity", 4), teacher: text(form, "teacher", 64) };
  const year = id(form.get("year_id"));
  if (!values.name) return { error: "name", values };
  if (!id(values.level_id) || !year) return { error: "level", values };
  const capacity = parseAmount(values.capacity);
  if (capacity === null) return { error: "amount", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_class_save", {
      vals: { id: id(form.get("id")) ?? false, name: values.name, year_id: year, level_id: id(values.level_id), capacity: Math.round(capacity), teacher: values.teacher },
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
  };
  const transport = parseAmount(values.transport_fee);
  const canteen = parseAmount(values.canteen_fee);
  const sibling = parsePercent(values.sibling_discount);
  if (transport === null || canteen === null) return { error: "amount", values };
  if (sibling === null) return { error: "percent", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, M, "algharb_school_settings_save", {
      vals: { transport_fee: transport, canteen_fee: canteen, sibling_discount: sibling, vat_tuition: values.vat_tuition, vat_transport: values.vat_transport, vat_canteen: values.vat_canteen },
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

export async function recordPayment(_prev: SchoolFormState, form: FormData): Promise<SchoolFormState> {
  const lang = langOf(form);
  const family = id(form.get("family"));
  if (!lang || !family) return { error: "generic" };
  const values = { amount: text(form, "amount", 14), method: text(form, "method", 8), journal: text(form, "journal", 9), date: text(form, "date", 10), reference: text(form, "reference", 64) };
  const amount = parseAmount(values.amount);
  if (!amount) return { error: "amount", values };
  if (!["cash", "cheque", "transfer"].includes(values.method)) return { error: "generic", values };
  if (!isDate(values.date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let result: { payments: { id: number }[] };
  try {
    result = await odoo<{ payments: { id: number }[] }>(key, M, "algharb_school_pay", {
      partner_id: family, amount, method: values.method, journal_id: id(values.journal) ?? false, date: values.date || false, reference: values.reference,
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/school/families/${family}?done=paid&receipts=${result.payments.map((p) => p.id).join(",")}`);
}
