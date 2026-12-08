"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseYear } from "@/lib/declarations-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type DeclState = { error?: string };
const MODEL = "algharb.ir.declaration";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo lets HR managers only.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

/** Computes (or computes again) the year's declaration from the validated payslips. */
export async function prepareIr(_p: DeclState, form: FormData): Promise<DeclState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const year = parseYear(form.get("year"));
  if (!year) return { error: "year" };
  if (!ctx.key) return { error: "demo" };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_ir_prepare", { year }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payroll/ir/${id}?done=computed`);
}

export async function generateIr(_p: DeclState, form: FormData): Promise<DeclState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_ir_generate", { ids: [id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payroll/ir/${id}?done=generated`);
}
