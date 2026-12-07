"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type ActionState = { error?: string };

async function session(lang: string) {
  if (!odooConfigured()) return null;
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return s.key;
}

/** Where to come back after a decision: the inbox, or the order page it was taken from. */
function back(lang: string, form: FormData, id: number) {
  return form.get("from") === "order" ? `/${lang}/purchases/orders/${id}` : `/${lang}/approvals`;
}

async function decide(form: FormData, method: "algharb_approve" | "algharb_reject", banner: string): Promise<ActionState> {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  const key = await session(lang);
  if (!key) return { error: "demo" };
  let names: string[];
  try {
    names = await odoo<string[]>(key, "purchase.order", method, {
      ids: [id], ...(method === "algharb_reject" ? { reason: String(form.get("reason") ?? "").slice(0, 1000) } : {}),
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`${back(lang, form, id)}?${banner}=${encodeURIComponent(names.join(", "))}`);
}

export async function approveOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  return decide(form, "algharb_approve", "approved");
}

export async function rejectOrder(_prev: ActionState, form: FormData): Promise<ActionState> {
  return decide(form, "algharb_reject", "rejected");
}

export async function saveRule(_prev: ActionState, form: FormData): Promise<ActionState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid request." };
  const enabled = form.get("enabled") === "on";
  const amount = Number(form.get("amount"));
  if (enabled && !(Number.isFinite(amount) && amount > 0)) return { error: "amount" };
  const key = await session(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "res.company", "algharb_set_approval", { enabled, amount: enabled ? amount : 0 }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/approvals?saved=1`);
}
