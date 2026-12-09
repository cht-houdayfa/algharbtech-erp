"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { readQuantities } from "@/lib/operations-query";
import { getSession } from "@/lib/session";

export type OperationActionState = { error?: string; values?: Record<string, string>; move?: number };
const MODEL = "stock.picking";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return null;
  if (!odooConfigured()) return { lang, id, key: null };
  // Every call runs as the signed-in user, so Odoo's own inventory rights apply.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, id, key: s.key };
}

export async function validateOperation(_p: OperationActionState, form: FormData): Promise<OperationActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const moves = String(form.get("moves") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  // Echo the typed values back: React resets the form after an action.
  const values: Record<string, string> = Object.fromEntries(moves.map((m) => [`qty_${m}`, String(form.get(`qty_${m}`) ?? "").slice(0, 20)]));
  const backorder = form.get("backorder") === "1";
  values.backorder = backorder ? "1" : "0";
  const read = readQuantities(form, moves);
  if ("error" in read) return { error: read.error, values, move: "move" in read ? read.move : undefined };
  if (!ctx.key) return { error: "demo", values };
  let result: { name: string; backorder: { id: number; name: string } | false };
  try {
    result = await odoo(ctx.key, MODEL, "algharb_picking_validate", { ids: [ctx.id], quantities: read.quantities, backorder }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  const sp = new URLSearchParams({ done: "validated" });
  if (result.backorder) sp.set("backorder", result.backorder.name);
  redirect(`/${ctx.lang}/inventory/operations/${ctx.id}?${sp}`);
}

export async function cancelOperation(_p: OperationActionState, form: FormData): Promise<OperationActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, "algharb_picking_cancel", { ids: [ctx.id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/inventory/operations/${ctx.id}?done=cancelled`);
}
