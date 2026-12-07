"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseQty } from "@/lib/stock-query";

export type StockActionState = { error?: string };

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
    await odoo(session.key, "product.product", method, { ids: [id], [arg]: qty }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?${banner}=${encodeURIComponent(String(form.get("name") ?? ""))}`);
}

export async function adjustQuantity(_prev: StockActionState, form: FormData) {
  return run(form, "qty", "algharb_set_quantity", "quantity", "adjusted");
}

export async function setMinimum(_prev: StockActionState, form: FormData) {
  return run(form, "minQty", "algharb_set_min_qty", "min_qty", "minimum");
}
