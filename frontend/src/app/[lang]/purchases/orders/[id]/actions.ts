"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type ActionState = { error?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return null;
  if (!odooConfigured()) return { lang, id, key: null };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return { lang, id, key: session.key };
}

const message = (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) });

export async function confirmPurchaseOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let name: string;
  let banner: string;
  try {
    await odoo(ctx.key, "purchase.order", "button_confirm", { ids: [ctx.id] });
    const [order] = await odoo<{ name: string; state: string }[]>(ctx.key, "purchase.order", "read", { ids: [ctx.id], fields: ["name", "state"] });
    name = order.name;
    banner = order.state === "to approve" ? "submitted" : "confirmed";
  } catch (e) {
    return message(e);
  }
  redirect(`/${ctx.lang}/purchases/orders/${ctx.id}?${banner}=${encodeURIComponent(name)}`);
}

export async function receivePurchaseOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let names: string[];
  try {
    names = await odoo<string[]>(ctx.key, "purchase.order", "algharb_validate_receipt", { ids: [ctx.id] }, ctx.lang);
  } catch (e) {
    return message(e);
  }
  redirect(`/${ctx.lang}/purchases/orders/${ctx.id}?received=${encodeURIComponent(names.join(", "))}`);
}

export async function billPurchaseOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  const ref = String(form.get("ref") ?? "").trim().slice(0, 64);
  const date = String(form.get("date") ?? "");
  let billId: number;
  try {
    [billId] = await odoo<number[]>(ctx.key, "purchase.order", "algharb_create_bill", {
      ids: [ctx.id], ref, bill_date: DATE.test(date) ? date : "",
    }, ctx.lang);
  } catch (e) {
    return message(e);
  }
  // The new bill is a draft: its page lets the user check and validate it.
  redirect(`/${ctx.lang}/purchases/${billId}`);
}
