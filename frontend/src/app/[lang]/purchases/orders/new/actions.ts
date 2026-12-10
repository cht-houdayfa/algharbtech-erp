"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { currencyId, customerId, purchaseTaxes, readDocumentForm, readForeign } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type PoFormState = { error?: string };

export async function createPurchaseOrder(_prev: PoFormState, form: FormData): Promise<PoFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const key = session.key;
  const input = readDocumentForm(form);
  if ("error" in input) return input;
  // A supplier abroad (imports): the order, then its bill, in the supplier's currency.
  const { currency, country } = readForeign(form);

  let orderId: number;
  let name: string;
  let banner: string;
  try {
    const [taxFor, partnerId, productId, foreignId] = await Promise.all([
      purchaseTaxes(key),
      customerId(key, input.customer, input.ice, country),
      odoo<number>(key, "purchase.order", "algharb_frontend_product", { ids: [] }),
      currency !== "MAD" ? currencyId(key, currency) : Promise.resolve(null),
    ]);
    if (currency !== "MAD" && !foreignId) return { error: "currency" };
    const planned = input.dueDate ? `${input.dueDate} 08:00:00` : undefined;
    // Several warehouses: the goods are received at the chosen one (its receipt operation type).
    const warehouse = parseWarehouseId(form.get("warehouse"));
    const receipt = warehouse
      ? (await odoo<{ in_type_id: [number, string] | false }[]>(key, "stock.warehouse", "read", { ids: [warehouse], fields: ["in_type_id"] }))[0]?.in_type_id
      : false;
    [orderId] = await odoo<number[]>(key, "purchase.order", "create", {
      vals_list: [{
        partner_id: partnerId,
        ...(foreignId ? { currency_id: foreignId } : {}),
        partner_ref: input.ref || false,
        ...(receipt ? { picking_type_id: receipt[0] } : {}),
        // A day other than today is kept (backdated order); today keeps Odoo's own timestamp.
        ...(input.date && input.date !== new Date().toISOString().slice(0, 10) ? { date_order: `${input.date} 08:00:00` } : {}),
        order_line: input.lines.map((l) => [0, 0, {
          // A picked product is received into stock; free text uses the generic frontend product.
          product_id: l.productId ?? productId,
          name: l.description.trim(),
          product_qty: l.qty,
          price_unit: l.price,
          tax_ids: [[6, 0, taxFor(l.nature ?? "goods", l.vat)]],
          ...(planned ? { date_planned: planned } : {}),
        }]),
      }],
    });
    if (input.post) await odoo(key, "purchase.order", "button_confirm", { ids: [orderId] });
    const [order] = await odoo<{ name: string; state: string }[]>(key, "purchase.order", "read", { ids: [orderId], fields: ["name", "state"] });
    name = order.name;
    banner = order.state === "to approve" ? "submitted" : input.post ? "confirmed" : "created";
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/purchases/orders/${orderId}?${banner}=${encodeURIComponent(name)}`);
}
