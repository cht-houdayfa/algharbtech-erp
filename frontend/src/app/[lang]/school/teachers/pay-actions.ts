"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseAmount } from "@/lib/school-query";
import { getSession } from "@/lib/session";

export type PayFormState = { error?: string };

const M = "algharb.student";
const text = (form: FormData, name: string, max = 32) => String(form.get(name) ?? "").trim().slice(0, max);
const num = (v: string) => (/^\d{1,9}$/.test(v) ? Number(v) : null);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs one call as the signed-in user, then returns to the page with a note. */
async function run(form: FormData, method: string, params: Record<string, unknown>, back: string, done: string): Promise<PayFormState> {
  const lang = text(form, "lang");
  if (!isLocale(lang)) return { error: "generic" };
  if (!odooConfigured()) return { error: "demo" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, M, method, params, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}${back}${back.includes("?") ? "&" : "?"}done=${done}`);
}

/** The statement a form of the hours page is about, and that page's address. */
function statement(form: FormData) {
  const id = num(text(form, "statement"));
  const teacher = num(text(form, "teacher"));
  const month = text(form, "month");
  if (!id || !teacher || !/^\d{4}-\d{2}$/.test(month)) return null;
  return { id, back: `/school/teachers/hours/${teacher}?month=${month}` };
}

export async function savePay(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const teacher = num(text(form, "teacher"));
  const mode = text(form, "mode");
  const rate = parseAmount(text(form, "rate") || "0");
  if (!teacher || !["monthly", "hourly", "fees"].includes(mode)) return { error: "generic" };
  if (mode !== "monthly" && !rate) return { error: "amount" };
  return run(form, "algharb_school_teacher_pay_save", { teacher_id: teacher, mode, rate: rate ?? 0 }, `/school/teachers/${teacher}`, "paySaved");
}

export async function saveWithholding(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const month = text(form, "month");
  const rate = parseAmount(text(form, "rate"));
  if (rate === null || rate > 45 || !/^\d{4}-\d{2}$/.test(month)) return { error: "amount" };
  return run(form, "algharb_school_hours_rate_save", { rate }, `/school/teachers/hours?month=${month}`, "payRate");
}

export async function toggleLine(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const s = statement(form);
  const line = num(text(form, "line"));
  if (!s || !line) return { error: "generic" };
  return run(form, "algharb_school_hours_line", { statement_id: s.id, line_id: line, counted: text(form, "counted") === "1" }, s.back, "paySaved");
}

export async function deleteExtra(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const s = statement(form);
  const line = num(text(form, "line"));
  if (!s || !line) return { error: "generic" };
  return run(form, "algharb_school_hours_line_delete", { statement_id: s.id, line_id: line }, s.back, "paySaved");
}

export async function addExtra(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const s = statement(form);
  const hours = parseAmount(text(form, "hours"));
  const date = text(form, "date");
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "generic" };
  if (!hours) return { error: "amount" };
  return run(form, "algharb_school_hours_extra", { statement_id: s.id, date, hours, note: text(form, "note", 200) }, s.back, "paySaved");
}

export async function approveHours(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const s = statement(form);
  if (!s) return { error: "generic" };
  return run(form, "algharb_school_hours_approve", { statement_id: s.id }, s.back, "payApproved");
}

export async function reopenHours(_prev: PayFormState, form: FormData): Promise<PayFormState> {
  const s = statement(form);
  if (!s) return { error: "generic" };
  return run(form, "algharb_school_hours_reopen", { statement_id: s.id }, s.back, "payReopened");
}
