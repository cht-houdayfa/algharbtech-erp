"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { jpegData } from "@/lib/photo";
import { getSession } from "@/lib/session";
import { parseQty } from "@/lib/stock-query";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type StockActionState = { error?: string };

/** The warehouse chosen on the form (several warehouses), else the main one (false). */
const warehouse = (form: FormData) => parseWarehouseId(form.get("warehouse")) ?? false;

async function run(form: FormData, field: string, method: string, arg: string, banner: string): Promise<StockActionState> {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!odooConfigured()) return { error: "demo" };
  const qty = parseQty(form.get(field));
  if (qty === null) return { error: "qty" };
  // Every write runs as the signed-in user, so Odoo's own inventory rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "product.product", method, { ids: [id], [arg]: qty, warehouse_id: warehouse(form) }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?${banner}=${encodeURIComponent(String(form.get("name") ?? ""))}`);
}

export async function adjustQuantity(_prev: StockActionState, form: FormData) {
  return run(form, "qty", "algharb_set_quantity", "quantity", "adjusted");
}

export async function countLot(_prev: StockActionState, form: FormData): Promise<StockActionState> {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!odooConfigured()) return { error: "demo" };
  const qty = parseQty(form.get("qty"));
  if (qty === null) return { error: "qty" };
  const lot = String(form.get("lot") ?? "").trim().slice(0, 64);
  if (!lot) return { error: "lot" };
  const expiry = String(form.get("expiry") ?? "").trim();
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { error: "expiry" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "product.product", "algharb_set_lot_quantity", { ids: [id], lot_name: lot, quantity: qty, expiry, warehouse_id: warehouse(form) }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?adjusted=${encodeURIComponent(String(form.get("name") ?? ""))}`);
}

export async function setMinimum(_prev: StockActionState, form: FormData) {
  return run(form, "minQty", "algharb_set_min_qty", "min_qty", "minimum");
}

export async function updateDetails(_prev: StockActionState, form: FormData): Promise<StockActionState> {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!odooConfigured()) return { error: "demo" };
  const name = String(form.get("name") ?? "").trim().slice(0, 200);
  const price = parseQty(form.get("price")), cost = parseQty(form.get("cost"));
  if (!name) return { error: "name" };
  if (price === null || cost === null) return { error: "price" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "product.product", "algharb_update_product", { ids: [id], vals: {
      name, price, cost, barcode: String(form.get("barcode") ?? "").trim().slice(0, 64),
      ...(form.has("shelf") ? { shelf: String(form.get("shelf")).trim().slice(0, 64) } : {}),
    } }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?saved=${encodeURIComponent(name)}`);
}

/** Sets a product's picture (a small JPEG made on the phone, as a data URL); empty removes it. */
export async function savePhoto(lang: string, id: number, photo: string): Promise<StockActionState> {
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!odooConfigured()) return { error: "demo" };
  const data = photo ? jpegData(String(photo)) : "";
  if (data === null) return { error: "Invalid request." };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "product.product", "algharb_set_image", { ids: [id], data }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  return {};
}
