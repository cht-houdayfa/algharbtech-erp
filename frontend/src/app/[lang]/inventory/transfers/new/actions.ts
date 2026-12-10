"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { readTransferLines } from "@/lib/warehouse-query";

export type TransferFormState = { error?: string };

export async function createTransfer(_prev: TransferFormState, form: FormData): Promise<TransferFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const from = Number(form.get("from"));
  const to = Number(form.get("to"));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from <= 0 || to <= 0) return { error: "warehouses" };
  if (from === to) return { error: "same" };
  const lines = readTransferLines(form.get("lines"));
  if ("error" in lines) return { error: lines.error };
  if (!odooConfigured()) return { error: "demo" };
  // Every write runs as the signed-in user, so Odoo's own inventory rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  let id: number;
  try {
    id = await odoo<number>(session.key, "stock.picking", "algharb_transfer_create", {
      from_warehouse_id: from, to_warehouse_id: to, lines: lines.lines, note: String(form.get("note") ?? "").slice(0, 100),
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/inventory/operations/${id}`);
}
