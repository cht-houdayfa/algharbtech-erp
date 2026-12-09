"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { currencyId, customerId, readDocumentForm, readForeign, saleTaxes } from "@/lib/documents";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type InvoiceFormState = { error?: string };

export async function createInvoice(_prev: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const key = session.key;
  const input = readDocumentForm(form);
  if ("error" in input) return input;
  // A customer abroad (export invoice): its country, so Odoo does not ask for a Moroccan ICE.
  const { currency, country } = readForeign(form);

  let name: string;
  let moveId: number;
  try {
    const taxFor = await saleTaxes(key);
    const partnerId = await customerId(key, input.customer, input.ice, country);
    const foreignId = currency !== "MAD" ? await currencyId(key, currency) : null;
    if (currency !== "MAD" && !foreignId) return { error: "currency" };
    [moveId] = await odoo<number[]>(key, "account.move", "create", {
      vals_list: [{
        move_type: "out_invoice",
        partner_id: partnerId,
        ...(foreignId ? { currency_id: foreignId } : {}),
        invoice_date: input.date || false,
        invoice_date_due: input.dueDate || false,
        invoice_line_ids: input.lines.map((l) => [0, 0, {
          ...(l.productId ? { product_id: l.productId } : {}),
          name: l.description.trim(),
          quantity: l.qty,
          price_unit: l.price,
          tax_ids: [[6, 0, [taxFor(l.vat)]]],
        }]),
      }],
    });
    if (input.post) await odoo(key, "account.move", "action_post", { ids: [moveId] });
    const [move] = await odoo<{ name: string }[]>(key, "account.move", "read", { ids: [moveId], fields: ["name"] });
    name = move.name;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/invoices/${moveId}?created=${encodeURIComponent(name)}`);
}
