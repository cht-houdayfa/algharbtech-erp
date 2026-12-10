"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { parseNumber } from "@/lib/mrp-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseWarehouseId, readTransferLines } from "@/lib/warehouse-query";

export type MrpFormState = { error?: string; values?: Record<string, string> };

/** Every call runs as the signed-in user, so Odoo's Manufacturing rights apply. */
async function keyFor(lang: string) {
  if (!odooConfigured()) return null;
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session.key;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const text = (form: FormData, name: string, max = 64) => String(form.get(name) ?? "").trim().slice(0, max);

export async function createProduction(_prev: MrpFormState, form: FormData): Promise<MrpFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const values = { bom: text(form, "bom"), qty: text(form, "qty"), warehouse: text(form, "warehouse"), extra: text(form, "extra"), origin: text(form, "origin") };
  const bom = parseWarehouseId(values.bom);
  const qty = parseNumber(values.qty);
  const extra = parseNumber(values.extra);
  if (!bom) return { error: "bom", values };
  if (!qty) return { error: "qty", values };
  if (extra === null) return { error: "cost", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let id: number;
  try {
    id = await odoo<number>(key, "mrp.production", "algharb_production_create", {
      bom_id: bom, quantity: qty, warehouse_id: parseWarehouseId(values.warehouse) ?? false, extra_cost: extra, origin: values.origin,
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/manufacturing/${id}`);
}

export async function produce(_prev: MrpFormState, form: FormData): Promise<MrpFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("id"));
  const values = { qty: text(form, "qty"), lot: text(form, "lot"), expiry: text(form, "expiry", 10) };
  const qty = parseNumber(values.qty);
  if (!id) return { error: "generic", values };
  if (!qty) return { error: "qty", values };
  if (values.expiry && !/^\d{4}-\d{2}-\d{2}$/.test(values.expiry)) return { error: "expiry", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, "mrp.production", "algharb_production_produce", {
      ids: [id], quantity: qty, lot_name: values.lot, expiry: values.expiry, backorder: form.get("backorder") === "1",
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/manufacturing/${id}?produced=1`);
}

export async function cancelProduction(_prev: MrpFormState, form: FormData): Promise<MrpFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("id"));
  if (!id) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "mrp.production", "algharb_production_cancel", { ids: [id] }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/manufacturing/${id}`);
}

export async function saveBom(_prev: MrpFormState, form: FormData): Promise<MrpFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const values = { quantity: text(form, "quantity"), code: text(form, "code") };
  const product = parseWarehouseId(form.get("product"));
  const quantity = parseNumber(values.quantity || "1");
  if (!product) return { error: "made", values };
  if (!quantity) return { error: "qty", values };
  const lines = readTransferLines(form.get("lines"));
  if ("error" in lines) return { error: lines.error, values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  const existing = parseWarehouseId(form.get("id"));
  let id: number;
  try {
    id = await odoo<number>(key, "mrp.bom", "algharb_bom_save", {
      vals: { id: existing ?? false, product_id: product, quantity, code: values.code, lines: lines.lines },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/manufacturing/boms/${id}?saved=1`);
}

export async function archiveBom(_prev: MrpFormState, form: FormData): Promise<MrpFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("id"));
  if (!id) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "mrp.bom", "algharb_bom_archive", { ids: [id], active: form.get("active") === "1" }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/manufacturing/boms/${id}`);
}
