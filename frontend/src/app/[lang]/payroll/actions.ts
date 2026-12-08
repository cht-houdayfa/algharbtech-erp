"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseInputs, parsePeriod, periodKey, SLIP_INPUTS } from "@/lib/payroll-query";
import { getSession } from "@/lib/session";

export type PayrollState = { error?: string; invalid?: string[]; values?: Record<string, string> };
const MODEL = "algharb.payslip";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function session(lang: string) {
  if (!odooConfigured()) return null;
  // Every call runs as the signed-in user: Odoo lets HR managers only.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return s.key;
}

type MonthMethod = "algharb_generate_month" | "algharb_validate_month" | "algharb_book_month";
const DONE: Record<MonthMethod, string> = {
  algharb_generate_month: "generated", algharb_validate_month: "validated", algharb_book_month: "booked",
};

async function monthAction(form: FormData, method: MonthMethod): Promise<PayrollState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid request." };
  const period = parsePeriod(String(form.get("period") ?? ""));
  const key = await session(lang);
  if (!key) return { error: "demo" };
  let result: number | string;
  try {
    result = await odoo<number | string>(key, MODEL, method, period, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/payroll?period=${periodKey(period)}&done=${DONE[method]}&n=${encodeURIComponent(String(result))}`);
}

export async function generateMonth(_p: PayrollState, form: FormData) { return monthAction(form, "algharb_generate_month"); }
export async function validateMonth(_p: PayrollState, form: FormData) { return monthAction(form, "algharb_validate_month"); }
export async function bookMonth(_p: PayrollState, form: FormData) { return monthAction(form, "algharb_book_month"); }

async function slipContext(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return null;
  return { lang, id, key: await session(lang) };
}

export async function saveInputs(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const ctx = await slipContext(form);
  if (!ctx) return { error: "Invalid request." };
  const { values, invalid } = parseInputs((k) => form.get(k));
  // React resets the form after an action: send back what was typed so it is shown again.
  const typed = Object.fromEntries(SLIP_INPUTS.map((k) => [k, String(form.get(k) ?? "").slice(0, 40)]));
  if (invalid.length) return { error: "invalid", invalid, values: typed };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_set_inputs", { ids: [ctx.id], vals: values }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: typed };
  }
  redirect(`/${ctx.lang}/payroll/${ctx.id}?done=saved`);
}

async function slipAction(form: FormData, method: "algharb_validate" | "algharb_reset", done: string): Promise<PayrollState> {
  const ctx = await slipContext(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, method, { ids: [ctx.id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payroll/${ctx.id}?done=${done}`);
}

export async function validateSlip(_p: PayrollState, form: FormData) { return slipAction(form, "algharb_validate", "validated"); }
export async function resetSlip(_p: PayrollState, form: FormData) { return slipAction(form, "algharb_reset", "reset"); }
