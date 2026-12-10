"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { readReplenishLines } from "@/lib/replenish-query";
import type { CreatedOrder } from "@/lib/replenishment";
import { getSession } from "@/lib/session";

export type ReplenishState = { error?: string; orders?: CreatedOrder[] };

export async function replenish(_prev: ReplenishState, form: FormData): Promise<ReplenishState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const lines = readReplenishLines(form.get("lines"));
  if ("error" in lines) return { error: lines.error };
  if (!odooConfigured()) return { error: "demo" };
  // Runs as the signed-in user: Odoo checks purchase and inventory rights.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  let orders: CreatedOrder[];
  try {
    orders = await odoo<CreatedOrder[]>(session.key, "stock.warehouse.orderpoint", "algharb_replenish", { lines: lines.lines }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(`/${lang}/purchases/replenishment`);
  return { orders };
}
