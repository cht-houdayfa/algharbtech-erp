"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseAmount, readSale } from "@/lib/pos-query";
import { getSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type PosFormState = { error?: string };

/** Every call runs as the signed-in user, so Odoo's Point of Sale rights apply. */
async function keyFor(lang: string) {
  if (!odooConfigured()) return null;
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session.key;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function createRegister(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const name = String(form.get("name") ?? "").trim().slice(0, 64);
  if (!name) return { error: "name" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.config", "algharb_pos_create", { name, warehouse_id: parseWarehouseId(form.get("warehouse")) ?? false }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos`);
}

export async function openRegister(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("register"));
  const cash = parseAmount(form.get("cash") || "0");
  if (!id) return { error: "register" };
  if (!Number.isFinite(cash) || cash < 0) return { error: "cash" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let session: number;
  try {
    session = await odoo<number>(key, "pos.config", "algharb_pos_open", { ids: [id], opening_cash: cash }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/${session}`);
}

export async function sell(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const session = parseWarehouseId(form.get("session"));
  const sale = readSale(form.get("lines"), form.get("payments"));
  if (!session) return { error: "empty" };
  if ("error" in sale) return { error: sale.error };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let order: number;
  try {
    const t = await odoo<{ id: number }>(key, "pos.session", "algharb_pos_sell", { ids: [session], lines: sale.lines, payments: sale.payments }, lang);
    order = t.id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/ticket/${order}?new=1`);
}

export async function closeSession(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("session"));
  const counted = parseAmount(form.get("counted"));
  if (!id) return { error: "cash" };
  if (!Number.isFinite(counted) || counted < 0) return { error: "cash" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.session", "algharb_pos_close", { ids: [id], counted_cash: counted, notes: String(form.get("notes") ?? "").slice(0, 500) }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/sessions/${id}?closed=1`);
}

export type CatalogItem = { id: number; name: string; code: string; barcode: string; price: number; vat: number; uom: string; qty: number | null; tracking: string };

export async function searchCatalog(lang: string, session: number, query: string): Promise<CatalogItem[]> {
  if (!isLocale(lang) || !Number.isInteger(session) || session <= 0) return [];
  const key = await keyFor(lang);
  if (!key) return [];
  try {
    return await odoo<CatalogItem[]>(key, "pos.session", "algharb_pos_catalog", { ids: [session], query: String(query ?? "").slice(0, 100), limit: 24 }, lang);
  } catch {
    return [];
  }
}
