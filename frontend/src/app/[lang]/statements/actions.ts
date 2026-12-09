"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type StatementsState = { error?: string };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Computes (or computes again) the statements closing on the chosen date. Odoo lets accounting administrators only. */
export async function prepareStatements(_p: StatementsState, form: FormData): Promise<StatementsState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid request." };
  const dateTo = String(form.get("date_to") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) return { error: "invalid" };
  if (!odooConfigured()) return { error: "demo" };
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  let id: number;
  try {
    id = await odoo<number>(s.key, "algharb.financial.statement", "algharb_fs_prepare", { date_to: dateTo }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/statements/${id}?done=computed`);
}
