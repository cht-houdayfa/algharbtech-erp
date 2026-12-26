"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseAmount } from "@/lib/pos-query";
import { getSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type PayState = { error?: string; amount?: string };

/** Records what the customer pays back, at an open till; Odoo checks the amount against the debt. */
export async function payDebt(_prev: PayState, form: FormData): Promise<PayState> {
  const lang = String(form.get("lang") ?? "");
  const typed = String(form.get("amount") ?? "").slice(0, 20);
  if (!isLocale(lang)) return { error: "Invalid language." };
  const customer = parseWarehouseId(form.get("customer"));
  const [till, method] = String(form.get("till") ?? "").split(":").map((v) => parseWarehouseId(v));
  const amount = parseAmount(typed);
  if (!customer || !till || !method) return { error: "payment", amount: typed };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "amount", amount: typed };
  if (!odooConfigured()) return { error: "demo", amount: typed };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  let paid: number;
  try {
    paid = (await odoo<{ amount: number }>(session.key, "res.partner", "algharb_debt_pay",
      { ids: [customer], session_id: till, method_id: method, amount }, lang)).amount;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), amount: typed };
  }
  redirect(`/${lang}/debts/${customer}?paid=${paid}`);
}
