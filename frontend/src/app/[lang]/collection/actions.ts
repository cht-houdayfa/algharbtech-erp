"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseLevel, parseLevelDays, parsePromise } from "@/lib/collection-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type CollectionState = { error?: string; values?: Record<string, string> };
const MODEL = "res.partner";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo checks billing or accounting rights.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

const positive = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export async function sendReminder(_p: CollectionState, form: FormData): Promise<CollectionState> {
  const ctx = await context(form);
  const id = positive(form.get("id"));
  if (!ctx || !id) return { error: "Invalid request." };
  const level = parseLevel(form.get("level"));
  if (!level) return { error: "level" };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_collection_send", { ids: [id], level }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/collection/${id}?done=sent`);
}

export async function savePromise(_p: CollectionState, form: FormData): Promise<CollectionState> {
  const ctx = await context(form);
  const id = positive(form.get("id"));
  const moveId = positive(form.get("move_id"));
  if (!ctx || !id || !moveId) return { error: "Invalid request." };
  const typed = { promise_date: String(form.get("promise_date") ?? ""), note: String(form.get("note") ?? "") };
  const day = parsePromise(typed.promise_date, new Date().toISOString().slice(0, 10));
  if (day === null) return { error: "promise", values: typed };
  if (!ctx.key) return { error: "demo", values: typed };
  try {
    await odoo(ctx.key, MODEL, "algharb_collection_promise",
      { move_id: moveId, promise_date: day || false, note: typed.note.trim().slice(0, 200) }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: typed };
  }
  redirect(`/${ctx.lang}/collection/${id}?done=${day ? "promise" : "promiseCleared"}`);
}

export async function saveCalendar(_p: CollectionState, form: FormData): Promise<CollectionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const typed = {
    d1: String(form.get("d1") ?? ""), d2: String(form.get("d2") ?? ""), d3: String(form.get("d3") ?? ""),
    auto: form.get("auto") === "on" ? "on" : "", attach_pdf: form.get("attach_pdf") === "on" ? "on" : "",
  };
  const days = parseLevelDays([typed.d1, typed.d2, typed.d3]);
  if (!days) return { error: "days", values: typed };
  if (!ctx.key) return { error: "demo", values: typed };
  try {
    await odoo(ctx.key, MODEL, "algharb_collection_settings", {
      days_1: days[0], days_2: days[1], days_3: days[2], auto: typed.auto === "on", attach_pdf: typed.attach_pdf === "on",
    }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: typed };
  }
  redirect(`/${ctx.lang}/collection?done=calendar`);
}
