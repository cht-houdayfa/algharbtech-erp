"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseIsForm } from "@/lib/corporate-tax-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type IsState = { error?: string; invalid?: string[] };
const MODEL = "algharb.corporate.tax";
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

export async function prepareIs(_p: IsState, form: FormData): Promise<IsState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const dateTo = String(form.get("date_to") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) return { error: "invalid" };
  if (!ctx.key) return { error: "demo" };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_is_prepare", { date_to: dateTo }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/corporate-tax/${id}?done=computed`);
}

export async function saveIs(_p: IsState, form: FormData): Promise<IsState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  const { values, invalid } = parseIsForm((k) => form.get(k));
  if (!values) return { error: "invalid", invalid };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_is_save", { ids: [id], ...values }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/corporate-tax/${id}?done=saved`);
}

type Method = "algharb_is_post" | "algharb_is_reset";
const DONE: Record<Method, string> = { algharb_is_post: "posted", algharb_is_reset: "reset" };

async function returnAction(form: FormData, method: Method): Promise<IsState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, method, { ids: [id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/corporate-tax/${id}?done=${DONE[method]}`);
}

export async function postIs(_p: IsState, form: FormData) { return returnAction(form, "algharb_is_post"); }
export async function resetIs(_p: IsState, form: FormData) { return returnAction(form, "algharb_is_reset"); }
