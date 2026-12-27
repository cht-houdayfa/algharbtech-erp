"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseAmount, readSale } from "@/lib/pos-query";
import { getSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";

export type PosFormState = { error?: string };

/** Every call runs as the signed-in user, so Odoo's Point of Sale rights apply. */
async function keyFor(lang: string) {
  if (!odooConfigured()) return null;
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session.key;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function createRegister(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const name = String(form.get("name") ?? "").trim().slice(0, 64);
  if (!name) return { error: "name" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.config", "algharb_pos_create", { name, warehouse_id: parseWarehouseId(form.get("warehouse")) ?? false }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos`);
}

export async function openRegister(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("register"));
  const cash = parseAmount(form.get("cash") || "0");
  if (!id) return { error: "register" };
  if (!Number.isFinite(cash) || cash < 0) return { error: "cash" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let session: number;
  try {
    session = await odoo<number>(key, "pos.config", "algharb_pos_open", { ids: [id], opening_cash: cash }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/${session}`);
}

export async function sell(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const session = parseWarehouseId(form.get("session"));
  const sale = readSale(form.get("lines"), form.get("payments"));
  if (!session) return { error: "empty" };
  if ("error" in sale) return { error: sale.error };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let order: number;
  try {
    const partner = parseWarehouseId(form.get("partner"));
    const t = await odoo<{ id: number }>(key, "pos.session", "algharb_pos_sell", {
      ids: [session], lines: sale.lines, payments: sale.payments, partner_id: partner ?? false, invoice: form.get("invoice") === "1",
    }, lang);
    order = t.id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/ticket/${order}?new=1`);
}

export async function closeSession(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("session"));
  const counted = parseAmount(form.get("counted"));
  if (!id) return { error: "cash" };
  if (!Number.isFinite(counted) || counted < 0) return { error: "cash" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.session", "algharb_pos_close", { ids: [id], counted_cash: counted, notes: String(form.get("notes") ?? "").slice(0, 500) }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/sessions/${id}?closed=1`);
}

export type CatalogItem = { id: number; name: string; code: string; barcode: string; price: number; vat: number; uom: string; qty: number | null; tracking: string; weighed: boolean; image: number | false };

export async function searchCatalog(lang: string, session: number, query: string, category: number | null = null): Promise<CatalogItem[]> {
  if (!isLocale(lang) || !Number.isInteger(session) || session <= 0) return [];
  const key = await keyFor(lang);
  if (!key) return [];
  try {
    return await odoo<CatalogItem[]>(key, "pos.session", "algharb_pos_catalog", { ids: [session], query: String(query ?? "").slice(0, 100), limit: category ? 60 : 24, category_id: category ?? false }, lang);
  } catch {
    return [];
  }
}

export async function cashMove(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("session"));
  const kind = form.get("kind") === "out" ? "out" : "in";
  const amount = parseAmount(form.get("amount"));
  const reason = String(form.get("reason") ?? "").trim().slice(0, 100);
  if (!id || !Number.isFinite(amount) || amount <= 0) return { error: "amount" };
  if (!reason) return { error: "reason" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.session", "algharb_pos_cash_move", { ids: [id], kind, amount, reason }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/sessions/${id}?moved=1`);
}

export async function refund(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("order"));
  const method = parseWarehouseId(form.get("method"));
  if (!id || !method) return { error: "payment" };
  const quantities: Record<string, number> = {};
  for (const [name, value] of form.entries()) {
    const m = /^line_(\d+)$/.exec(name);
    if (!m) continue;
    const qty = parseAmount(value);
    if (String(value).trim() === "") continue;
    if (!Number.isFinite(qty) || qty < 0) return { error: "qty" };
    if (qty > 0) quantities[m[1]] = qty;
  }
  if (!Object.keys(quantities).length) return { error: "refundEmpty" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  let back: number;
  try {
    back = (await odoo<{ id: number }>(key, "pos.order", "algharb_pos_refund", { ids: [id], quantities, method_id: method }, lang)).id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos/ticket/${back}?refunded=1`);
}

export type CustomerHit = { id: number; name: string; ice: string; city: string; phone: string; is_company: boolean; balance: number };

export async function searchCustomers(lang: string, session: number, query: string): Promise<CustomerHit[]> {
  if (!isLocale(lang) || !Number.isInteger(session) || session <= 0 || String(query ?? "").trim().length < 2) return [];
  const key = await keyFor(lang);
  if (!key) return [];
  try {
    return await odoo<CustomerHit[]>(key, "pos.session", "algharb_pos_customers", { ids: [session], query: String(query).slice(0, 100) }, lang);
  } catch {
    return [];
  }
}

/** A new customer from the till; the message when Odoo refuses (name missing, phone already known). */
export async function createCustomer(lang: string, session: number, name: string, phone: string): Promise<{ customer?: CustomerHit; error?: string }> {
  if (!isLocale(lang) || !Number.isInteger(session) || session <= 0) return { error: "Invalid request." };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    return { customer: await odoo<CustomerHit>(key, "pos.session", "algharb_pos_customer_create",
      { ids: [session], name: String(name ?? "").slice(0, 128), phone: String(phone ?? "").slice(0, 32) }, lang) };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Turns selling on credit on or off for a till. */
export async function setCredit(_prev: PosFormState, form: FormData): Promise<PosFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const id = parseWarehouseId(form.get("register"));
  if (!id) return { error: "register" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "pos.config", "algharb_pos_set_credit", { ids: [id], enabled: form.get("enabled") === "1" }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/pos`);
}
