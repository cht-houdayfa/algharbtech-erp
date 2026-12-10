"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { customerId, readDocumentForm, readForeign, saleTaxes } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type QuoteFormState = { error?: string };

export async function createQuote(_prev: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const key = session.key;
  const input = readDocumentForm(form);
  if ("error" in input) return input;
  // Export quotation: Odoo takes the order's currency from a pricelist in that currency.
  const { currency, country } = readForeign(form);

  let orderId: number;
  let name: string;
  try {
    const [taxFor, partnerId, productId, pricelistId] = await Promise.all([
      saleTaxes(key),
      customerId(key, input.customer, input.ice, country),
      odoo<number>(key, "sale.order", "algharb_frontend_product", { ids: [] }),
      currency !== "MAD" ? odoo<number | false>(key, "sale.order", "algharb_currency_pricelist", { ids: [], code: currency }) : Promise.resolve(false),
    ]);
    [orderId] = await odoo<number[]>(key, "sale.order", "create", {
      vals_list: [{
        partner_id: partnerId,
        ...(pricelistId ? { pricelist_id: pricelistId } : {}),
        // A day other than today is kept (backdated quotation); today keeps Odoo's own timestamp.
        ...(input.date && input.date !== new Date().toISOString().slice(0, 10) ? { date_order: `${input.date} 08:00:00` } : {}),
        validity_date: input.dueDate || false,
        // Several warehouses: the one chosen delivers the order (Odoo checks it is the company's).
        ...(parseWarehouseId(form.get("warehouse")) ? { warehouse_id: parseWarehouseId(form.get("warehouse")) } : {}),
        order_line: input.lines.map((l) => [0, 0, {
          // A picked product (stock is delivered from it); free text uses the generic frontend product.
          product_id: l.productId ?? productId,
          name: l.description.trim(),
          product_uom_qty: l.qty,
          price_unit: l.price,
          tax_ids: [[6, 0, [taxFor(l.vat)]]],
        }]),
      }],
    });
    const opportunity = Number(form.get("opportunity"));
    if (Number.isInteger(opportunity) && opportunity > 0) {
      await odoo(key, "crm.lead", "algharb_link_quotation", { ids: [opportunity], order_id: orderId });
    }
    if (input.post) await odoo(key, "sale.order", "action_confirm", { ids: [orderId] });
    const [order] = await odoo<{ name: string }[]>(key, "sale.order", "read", { ids: [orderId], fields: ["name"] });
    name = order.name;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/sales/${orderId}?${input.post ? "confirmed" : "created"}=${encodeURIComponent(name)}`);
}
