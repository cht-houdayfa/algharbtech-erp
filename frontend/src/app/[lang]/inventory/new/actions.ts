"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { barcodeVariants } from "@/lib/barcode";
import { purchaseTaxes, saleTaxes } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { jpegData } from "@/lib/photo";
import { factsPhotoData, lookupProduct } from "@/lib/product-lookup";
import { getSession } from "@/lib/session";
import { parseQty, parseTracking } from "@/lib/stock-query";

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
  const tracking = parseTracking(form.get("tracking"));
  const useExpiry = tracking !== "none" && form.get("useExpiry") === "1";
  const lot = String(form.get("lot") ?? "").trim().slice(0, 64);
  const lotExpiry = String(form.get("lotExpiry") ?? "").trim();
  if (tracking !== "none" && qty && !lot) return { error: "lot" };
  if (lotExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(lotExpiry)) return { error: "expiry" };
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
        uom: form.get("uom") === "kg" ? "kg" : "unit",
        shelf: String(form.get("shelf") ?? "").trim().slice(0, 64),
        qty,
        min_qty: minQty,
        tracking,
        use_expiry: useExpiry,
        expiry_days: Math.round(parseQty(form.get("expiryDays")) ?? 0),
        alert_days: Math.round(parseQty(form.get("alertDays")) ?? 0),
        lot,
        lot_expiry: lotExpiry,
        image: jpegData(String(form.get("photo") ?? "")) ?? "",
      },
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/${id}?created=${encodeURIComponent(name)}`);
}

export type BarcodeAnswer =
  | { kind: "exists"; id: number; name: string } // already one of the shop's products
  | { kind: "found"; name: string; photo: string | null; source: string; site: string } // name empty: listed without one
  | { kind: "unknown" } | { kind: "failed" };

/** What is known of a barcode typed or scanned in the form: the shop's own product, else the public database's. */
export async function lookupBarcode(lang: string, barcode: string): Promise<BarcodeAnswer> {
  const code = String(barcode ?? "").trim();
  if (!isLocale(lang) || !code || code.length > 64 || !odooConfigured()) return { kind: "unknown" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    const own = await odoo<{ id: number; name: string } | false>(session.key, "product.product", "algharb_find_barcode", { barcodes: barcodeVariants(code) }, lang);
    if (own) return { kind: "exists", ...own };
    const facts = await lookupProduct(code, lang);
    return facts ? { kind: "found", ...facts, photo: await factsPhotoData(facts.photo) } : { kind: "unknown" };
  } catch {
    return { kind: "failed" };
  }
}
