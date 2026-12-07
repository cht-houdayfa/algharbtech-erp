"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { purchaseTaxes, saleTaxes } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseQty } from "@/lib/stock-query";

export type ProductFormState = { error?: string };

const money = (v: FormDataEntryValue | null) => parseQty(v) ?? 0;

export async function createProduct(_prev: ProductFormState, form: FormData): Promise<ProductFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const key = session.key;
  const name = String(form.get("name") ?? "").trim().slice(0, 200);
  if (!name) return { error: "name" };
  const qty = parseQty(form.get("qty") || "0");
  const minQty = parseQty(form.get("minQty") || "0");
  if (qty === null || minQty === null) return { error: "qty" };
  const vat = Number(form.get("vat"));
  let id: number;
  try {
    const [saleTax, purchaseTax] = await Promise.all([saleTaxes(key), purchaseTaxes(key)]);
    id = await odoo<number>(key, "product.product", "algharb_create_stock_product", {
      vals: {
        name,
        code: String(form.get("code") ?? "").trim().slice(0, 64),
        barcode: String(form.get("barcode") ?? "").trim().slice(0, 64),
        price: money(form.get("price")),
        cost: money(form.get("cost")),
        sale_tax_id: saleTax(vat),
        purchase_tax_id: purchaseTax("goods", vat)[0] ?? false,
        qty,
        min_qty: minQty,
      },
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?created=${encodeURIComponent(name)}`);
}
