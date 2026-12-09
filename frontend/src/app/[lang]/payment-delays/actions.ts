"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseFiledDate, parseQuarter, parseRate } from "@/lib/payment-delays-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type PdActionState = { error?: string; values?: Record<string, string> };
const MODEL = "algharb.payment.delay";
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

const recordId = (form: FormData) => {
  const id = Number(form.get("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export async function preparePd(_p: PdActionState, form: FormData): Promise<PdActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const q = parseQuarter(form.get("quarter"));
  if (!q) return { error: "invalid" };
  if (!ctx.key) return { error: "demo" };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_pd_prepare", { year: q.year, quarter: q.quarter }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payment-delays/${id}?done=computed`);
}

export async function setPolicyRate(_p: PdActionState, form: FormData): Promise<PdActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const typed = String(form.get("rate") ?? "");
  const rate = parseRate(typed);
  if (rate === null) return { error: "rate", values: { rate: typed } };
  if (!ctx.key) return { error: "demo", values: { rate: typed } };
  try {
    await odoo(ctx.key, MODEL, "algharb_pd_set_rate", { rate }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: { rate: typed } };
  }
  redirect(`/${ctx.lang}/payment-delays?done=rate`);
}

export async function setDisputed(_p: PdActionState, form: FormData): Promise<PdActionState> {
  const ctx = await context(form);
  const id = recordId(form);
  const lineId = Number(form.get("line_id"));
  if (!ctx || !id || !Number.isInteger(lineId) || lineId <= 0) return { error: "Invalid request." };
  const disputed = form.get("disputed") === "1";
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_pd_set_disputed", { ids: [id], line_id: lineId, disputed }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payment-delays/${id}?done=${disputed ? "disputed" : "undisputed"}`);
}

export async function filePd(_p: PdActionState, form: FormData): Promise<PdActionState> {
  const ctx = await context(form);
  const id = recordId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const typed = String(form.get("filed_date") ?? "");
  const day = parseFiledDate(typed, new Date().toISOString().slice(0, 10));
  if (!day) return { error: "filedDate", values: { filed_date: typed } };
  if (!ctx.key) return { error: "demo", values: { filed_date: typed } };
  try {
    await odoo(ctx.key, MODEL, "algharb_pd_file", { ids: [id], filed_date: day }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: { filed_date: typed } };
  }
  redirect(`/${ctx.lang}/payment-delays/${id}?done=filed`);
}

type Method = "algharb_pd_recompute" | "algharb_pd_reopen";
const DONE: Record<Method, string> = { algharb_pd_recompute: "computed", algharb_pd_reopen: "reopened" };

async function declarationAction(form: FormData, method: Method): Promise<PdActionState> {
  const ctx = await context(form);
  const id = recordId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, method, { ids: [id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payment-delays/${id}?done=${DONE[method]}`);
}

export async function recomputePd(_p: PdActionState, form: FormData) { return declarationAction(form, "algharb_pd_recompute"); }
export async function reopenPd(_p: PdActionState, form: FormData) { return declarationAction(form, "algharb_pd_reopen"); }
