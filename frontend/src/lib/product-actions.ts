"use server";

import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";
import { getSession } from "./session";

/** A product as a document line needs it: price and VAT for a sale (or cost and purchase VAT for a bill). */
export type ProductHit = {
  id: number; name: string; code: string; price: number; vat: number | null; nature: "goods" | "services";
  uom: string; qty: number | null;
};

const DEMO: ProductHit[] = [
  { id: 1, name: "Huile d'olive extra vierge 1L", code: "HUI-1L", price: 85, vat: 0.2, nature: "goods", uom: "Unités", qty: 140 },
  { id: 2, name: "Thé vert Gunpowder 500g", code: "THE-500", price: 42, vat: 0.2, nature: "goods", uom: "Unités", qty: 18 },
];

export async function searchProducts(lang: string, query: string, usage: "sale" | "purchase"): Promise<ProductHit[]> {
  const q = String(query ?? "").trim().slice(0, 100);
  if (q.length < 2 || !isLocale(lang)) return [];
  if (!odooConfigured()) return DEMO.filter((p) => `${p.name} ${p.code}`.toLowerCase().includes(q.toLowerCase()));
  const session = await getSession();
  if (!session) return [];
  try {
    return await odoo<ProductHit[]>(session.key, "product.product", "algharb_product_search", {
      query: q, usage: usage === "purchase" ? "purchase" : "sale", limit: 8,
    }, lang);
  } catch {
    return [];
  }
}
