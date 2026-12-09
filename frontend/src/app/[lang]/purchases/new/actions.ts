"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { currencyId, customerId, purchaseTaxes, readDocumentForm, readForeign } from "@/lib/documents";
import { getAssetCategories } from "@/lib/assets";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type BillFormState = { error?: string };

export async function createBill(_prev: BillFormState, form: FormData): Promise<BillFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const key = session.key;
  const input = readDocumentForm(form);
  if ("error" in input) return input;
  // A supplier abroad (imports): billed in its currency, with no Moroccan ICE.
  const { currency, country } = readForeign(form);
  // Fixed asset lines go to their category's asset account (2xxx); the asset is created when the bill is posted.
  const assetLines = input.lines.filter((l) => l.nature === "assets");
  const categories = assetLines.length ? await getAssetCategories(lang, key) : [];
  const categoryOf = (l: (typeof input.lines)[number]) => categories.find((c) => c.id === l.assetCategory);
  if (assetLines.some((l) => !categoryOf(l))) return { error: "assetCategory" };

  let name: string;
  let moveId: number;
  try {
    const taxFor = await purchaseTaxes(key);
    const partnerId = await customerId(key, input.customer, input.ice, country);
    const foreignId = currency !== "MAD" ? await currencyId(key, currency) : null;
    if (currency !== "MAD" && !foreignId) return { error: "currency" };
    [moveId] = await odoo<number[]>(key, "account.move", "create", {
      vals_list: [{
        move_type: "in_invoice",
        partner_id: partnerId,
        ...(foreignId ? { currency_id: foreignId } : {}),
        ref: input.ref || false,
        // A vendor bill needs its date to be validated: default to today.
        invoice_date: input.date || new Date().toISOString().slice(0, 10),
        invoice_date_due: input.dueDate || false,
        invoice_line_ids: input.lines.map((l) => [0, 0, {
          ...(l.productId ? { product_id: l.productId } : {}),
          name: l.description.trim(),
          quantity: l.qty,
          price_unit: l.price,
          tax_ids: [[6, 0, taxFor(l.nature ?? "goods", l.vat)]],
          ...(l.nature === "assets" ? { account_id: categoryOf(l)!.account_id, algharb_asset_category_id: categoryOf(l)!.id } : {}),
        }]),
      }],
    });
    if (input.post) await odoo(key, "account.move", "action_post", { ids: [moveId] });
    const [move] = await odoo<{ name: string }[]>(key, "account.move", "read", { ids: [moveId], fields: ["name"] });
    name = move.name;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/purchases/${moveId}?created=${encodeURIComponent(name)}`);
}
