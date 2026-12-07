"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type ActionState = { error?: string };

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return null;
  if (!odooConfigured()) return { lang, id, key: null };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return { lang, id, key: session.key };
}

export async function confirmOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let name: string;
  try {
    await odoo(ctx.key, "sale.order", "action_confirm", { ids: [ctx.id] });
    const [order] = await odoo<{ name: string }[]>(ctx.key, "sale.order", "read", { ids: [ctx.id], fields: ["name"] });
    name = order.name;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${ctx.lang}/sales/${ctx.id}?confirmed=${encodeURIComponent(name)}`);
}

export async function invoiceOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let invoiceId: number;
  try {
    [invoiceId] = await odoo<number[]>(ctx.key, "sale.order", "algharb_create_invoice", { ids: [ctx.id] });
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  // The new invoice is a draft: its page lets the user check and validate it.
  redirect(`/${ctx.lang}/invoices/${invoiceId}`);
}

export async function deliverOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let names: string[];
  try {
    names = await odoo<string[]>(ctx.key, "sale.order", "algharb_validate_delivery", { ids: [ctx.id] }, ctx.lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${ctx.lang}/sales/${ctx.id}?delivered=${encodeURIComponent(names.join(", "))}`);
}
