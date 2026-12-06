"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, OdooError, odooConfigured } from "@/lib/odoo";

export type InvoiceFormState = { error?: string };

type LineInput = { description: string; qty: number; price: number; vat: number };

const ICE = /^\d{15}$/;

export async function createInvoice(_prev: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  // TODO(auth): check the signed-in user here once login is added. Until then this
  // runs with the server's API key and must only be exposed on a trusted network.
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  if (!odooConfigured()) return { error: "demo" };

  const customer = String(form.get("customer") ?? "").trim();
  const ice = String(form.get("ice") ?? "").trim();
  const invoiceDate = String(form.get("date") ?? "");
  const dueDate = String(form.get("dueDate") ?? "");
  const post = form.get("intent") === "post";
  let lines: LineInput[];
  try {
    lines = JSON.parse(String(form.get("lines") ?? "[]"));
  } catch {
    return { error: "Invalid lines." };
  }
  if (!customer) return { error: "customer" };
  if (ice && !ICE.test(ice)) return { error: "ice" };
  lines = lines.filter((l) => l.description?.trim() && l.qty > 0);
  if (!lines.length) return { error: "lines" };

  let name: string;
  try {
    const taxes = await odoo<Record<string, number>>("res.company", "algharb_ma_sale_taxes", { ids: [] });
    const taxFor = (rate: number) => {
      const id = taxes[String(Math.round(rate * 100))];
      if (!id) throw new OdooError(`No active sale tax for ${rate * 100}%.`);
      return id;
    };

    const found = await odoo<number[]>("res.partner", "search", {
      domain: ice ? [["ma_ice", "=", ice]] : [["name", "=ilike", customer], ["is_company", "=", true]],
      limit: 1,
    });
    const partnerId =
      found[0] ??
      (await odoo<number[]>("res.partner", "create", {
        vals_list: [{ name: customer, is_company: true, ...(ice ? { ma_ice: ice } : {}) }],
      }))[0];

    const [moveId] = await odoo<number[]>("account.move", "create", {
      vals_list: [{
        move_type: "out_invoice",
        partner_id: partnerId,
        invoice_date: invoiceDate || false,
        invoice_date_due: dueDate || false,
        invoice_line_ids: lines.map((l) => [0, 0, {
          name: l.description.trim(),
          quantity: l.qty,
          price_unit: l.price,
          tax_ids: [[6, 0, [taxFor(l.vat)]]],
        }]),
      }],
    });
    if (post) await odoo("account.move", "action_post", { ids: [moveId] });
    const [move] = await odoo<{ name: string }[]>("account.move", "read", { ids: [moveId], fields: ["name"] });
    name = move.name;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}?created=${encodeURIComponent(name)}`);
}
