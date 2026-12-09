"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { creditNotePath, readLots, readQuantities, readReturn, readReturnLots } from "@/lib/operations-query";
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
  values.lots = String(form.get("lots") ?? "").slice(0, 100000);
  const tracked = String(form.get("tracked") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const lots = readLots(values.lots, tracked);
  if ("error" in lots) return { error: lots.error, values, move: lots.move };
  const plain = moves.filter((m) => !tracked.includes(m));
  const read = readQuantities(form, plain);
  const lotCount = Object.values(lots.lots).reduce((n, l) => n + l.length, 0);
  if ("error" in read && !(read.error === "empty" && lotCount)) return { error: read.error, values, move: "move" in read ? read.move : undefined };
  const quantities = "quantities" in read ? read.quantities : {};
  if (!ctx.key) return { error: "demo", values };
  let result: { name: string; backorder: { id: number; name: string } | false };
  try {
    result = await odoo(ctx.key, MODEL, "algharb_picking_validate", { ids: [ctx.id], quantities, backorder, lots: lots.lots }, ctx.lang);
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

export async function returnOperation(_p: OperationActionState, form: FormData): Promise<OperationActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const lines = String(form.get("moves") ?? "").split(",").map((part) => {
    const [move, max] = part.split(":").map(Number);
    return { move_id: move, returnable: max };
  }).filter((l) => Number.isInteger(l.move_id) && l.move_id > 0 && Number.isFinite(l.returnable));
  const reason = String(form.get("reason") ?? "").slice(0, 500);
  const values: Record<string, string> = Object.fromEntries(lines.map((l) => [`ret_${l.move_id}`, String(form.get(`qty_${l.move_id}`) ?? "").slice(0, 20)]));
  values.reason = reason;
  for (const key of form.keys()) if (key.startsWith("lot_")) values[key] = String(form.get(key) ?? "").slice(0, 20);
  const lots = readReturnLots(form);
  if ("error" in lots) return { error: lots.error, values, move: lots.move };
  const read = readReturn(form, lines);
  const lotCount = Object.values(lots.lots).reduce((n, l) => n + Object.keys(l).length, 0);
  if ("error" in read && !(read.error === "empty" && lotCount)) return { error: read.error, values, move: "move" in read ? read.move : undefined };
  const quantities = "quantities" in read ? read.quantities : {};
  if (!ctx.key) return { error: "demo", values };
  let result: { id: number; name: string };
  try {
    // Odoo checks the quantities again against what can still be returned.
    result = await odoo(ctx.key, MODEL, "algharb_picking_return", { ids: [ctx.id], quantities, reason, lots: lots.lots }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}/inventory/operations/${result.id}?done=returned`);
}

export async function makeCreditNote(_p: OperationActionState, form: FormData): Promise<OperationActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  // A return from a customer comes in (customer credit note); a return to a supplier goes out.
  const moveType = form.get("kind") === "outgoing" ? "in_refund" : "out_refund";
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_return_credit_note", { ids: [ctx.id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}${creditNotePath({ id, move_type: moveType })}`);
}
