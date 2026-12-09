"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseCurrencyCode, parseRate, parseRateDay } from "@/lib/currency-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type FxState = { error?: string; values?: Record<string, string> };
const MODEL = "res.currency";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo checks accounting administrator rights.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

export async function setRate(_p: FxState, form: FormData): Promise<FxState> {
  const ctx = await context(form);
  const code = parseCurrencyCode(form.get("code"));
  if (!ctx || !code) return { error: "Invalid request." };
  const typed = { rate: String(form.get("rate") ?? ""), day: String(form.get("day") ?? "") };
  const rate = parseRate(typed.rate);
  if (rate === null) return { error: "rate", values: typed };
  const day = parseRateDay(typed.day, new Date().toISOString().slice(0, 10));
  if (day === null) return { error: "day", values: typed };
  if (!ctx.key) return { error: "demo", values: typed };
  try {
    await odoo(ctx.key, MODEL, "algharb_fx_set_rate", { code, day: day || false, rate }, ctx.lang);
  } catch (e) {
    return { error: message(e), values: typed };
  }
  redirect(`/${ctx.lang}/exchange-rates?done=rate&code=${code}`);
}

export async function activateCurrency(_p: FxState, form: FormData): Promise<FxState> {
  const ctx = await context(form);
  const code = parseCurrencyCode(form.get("code"));
  if (!ctx) return { error: "Invalid request." };
  if (!code) return { error: "code" };
  const active = form.get("active") !== "0";
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_fx_activate", { code, active }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/exchange-rates?done=${active ? "activated" : "deactivated"}&code=${code}`);
}

export async function fetchRates(_p: FxState, form: FormData): Promise<FxState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let ok = false;
  try {
    ok = Boolean((await odoo<{ ok: boolean }>(ctx.key, MODEL, "algharb_fx_fetch", {}, ctx.lang)).ok);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/exchange-rates?done=${ok ? "fetched" : "fetchFailed"}`);
}

export async function saveKey(_p: FxState, form: FormData): Promise<FxState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const apiKey = String(form.get("api_key") ?? "").trim();
  const clear = form.get("clear") === "1";
  if (!apiKey && !clear) return { error: "key" };
  if (apiKey.length > 200) return { error: "key" };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_fx_settings", { api_key: clear ? "" : apiKey }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/exchange-rates?done=${clear ? "keyCleared" : "keySaved"}`);
}
