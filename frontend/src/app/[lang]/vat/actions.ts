"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseCorrections, parseVatPeriod } from "@/lib/vat-query";

export type VatState = { error?: string; invalid?: string[]; values?: Record<string, string> };
const MODEL = "algharb.vat.return";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo lets accounting administrators only.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

export async function prepareReturn(_p: VatState, form: FormData): Promise<VatState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const period = parseVatPeriod(String(form.get("period") ?? ""), form.get("quarterly") === "1");
  if (!period) return { error: "invalid" };
  if (!ctx.key) return { error: "demo" };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_vat_prepare", period, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/vat/${id}?done=computed`);
}

type Method = "algharb_vat_recompute" | "algharb_vat_export" | "algharb_vat_file" | "algharb_vat_reopen";
const DONE: Record<Method, string> = {
  algharb_vat_recompute: "computed", algharb_vat_export: "exported", algharb_vat_file: "filed", algharb_vat_reopen: "reopened",
};

async function returnAction(form: FormData, method: Method): Promise<VatState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, method, { ids: [id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/vat/${id}?done=${DONE[method]}`);
}

export async function recomputeReturn(_p: VatState, form: FormData) { return returnAction(form, "algharb_vat_recompute"); }
export async function exportReturn(_p: VatState, form: FormData) { return returnAction(form, "algharb_vat_export"); }
export async function fileReturn(_p: VatState, form: FormData) { return returnAction(form, "algharb_vat_file"); }
export async function reopenReturn(_p: VatState, form: FormData) { return returnAction(form, "algharb_vat_reopen"); }

export async function saveCorrections(_p: VatState, form: FormData): Promise<VatState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  const typed = { previous_credit: String(form.get("previous_credit") ?? ""), prorata: String(form.get("prorata") ?? "") };
  const { values, invalid } = parseCorrections((k) => form.get(k));
  if (invalid.length) return { error: "invalid", invalid, values: typed };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_vat_set", { ids: [id], ...values }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: typed };
  }
  redirect(`/${ctx.lang}/vat/${id}?done=saved`);
}
