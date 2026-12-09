"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { assetValues, parseAsset, parseDisposal, parseYears, ASSET_METHODS, type AssetMethod } from "@/lib/assets-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type AssetActionState = { error?: string; values?: Record<string, string> };
const MODEL = "algharb.asset";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const today = () => new Date().toISOString().slice(0, 10);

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

export async function createAsset(_p: AssetActionState, form: FormData): Promise<AssetActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const v = assetValues(form);
  const values = { ...v } as Record<string, string>;
  const input = parseAsset(v, today());
  if ("error" in input) return { error: input.error, values };
  if (!ctx.key) return { error: "demo", values };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_asset_create", { values: input }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}/assets/${id}?done=created`);
}

export async function updateAsset(_p: AssetActionState, form: FormData): Promise<AssetActionState> {
  const ctx = await context(form);
  const id = recordId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const values = { years: String(form.get("years") ?? "").slice(0, 5), method: String(form.get("method") ?? "") };
  const years = parseYears(values.years);
  if (years === null) return { error: "years", values };
  if (!(ASSET_METHODS as readonly string[]).includes(values.method)) return { error: "method", values };
  if (!ctx.key) return { error: "demo", values };
  try {
    await odoo(ctx.key, MODEL, "algharb_asset_update", { asset_id: id, values: { years, method: values.method as AssetMethod } }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}/assets/${id}?done=updated`);
}

export async function bookDepreciation(_p: AssetActionState, form: FormData): Promise<AssetActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const date = String(form.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date" };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_asset_book", { date_to: date }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/assets?done=booked`);
}

export async function disposeAsset(_p: AssetActionState, form: FormData): Promise<AssetActionState> {
  const ctx = await context(form);
  const id = recordId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  const values = { date: String(form.get("date") ?? "").slice(0, 10), price: String(form.get("price") ?? "").slice(0, 20) };
  const input = parseDisposal(values.date, values.price, today());
  if ("error" in input) return { error: input.error === "date" ? "disposalDate" : "price", values };
  if (!ctx.key) return { error: "demo", values };
  try {
    await odoo(ctx.key, MODEL, "algharb_asset_dispose", { asset_id: id, date: input.date, price: input.price }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}/assets/${id}?done=disposed`);
}
