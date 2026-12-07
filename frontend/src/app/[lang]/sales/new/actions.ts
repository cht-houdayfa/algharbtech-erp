"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { customerId, readDocumentForm, saleTaxes } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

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

  let orderId: number;
  let name: string;
  try {
    const [taxFor, partnerId, productId] = await Promise.all([
      saleTaxes(key),
      customerId(key, input.customer, input.ice),
      odoo<number>(key, "sale.order", "algharb_frontend_product", { ids: [] }),
    ]);
    [orderId] = await odoo<number[]>(key, "sale.order", "create", {
      vals_list: [{
        partner_id: partnerId,
        // A day other than today is kept (backdated quotation); today keeps Odoo's own timestamp.
        ...(input.date && input.date !== new Date().toISOString().slice(0, 10) ? { date_order: `${input.date} 08:00:00` } : {}),
        validity_date: input.dueDate || false,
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
