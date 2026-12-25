"use server";

import { redirect } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";
import { parseCurrencyCode } from "@/lib/currency-query";
import { creditLines } from "@/lib/invoice-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type ActionState = { error?: string };

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return null;
  // Vendor bills share these actions; only the page they return to differs.
  const page = `/${lang}/${form.get("kind") === "purchase" ? "purchases" : "invoices"}/${id}`;
  if (!odooConfigured()) return { page, id, key: null };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return { page, id, key: session.key };
}

async function moveName(key: string, id: number) {
  const [move] = await odoo<{ name: string }[]>(key, "account.move", "read", { ids: [id], fields: ["name"] });
  return move?.name ?? "";
}

export async function validateInvoice(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  let name: string;
  try {
    await odoo(ctx.key, "account.move", "action_post", { ids: [ctx.id] });
    name = await moveName(ctx.key, ctx.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`${ctx.page}?validated=${encodeURIComponent(name)}`);
}

/** Corrects a posted customer invoice with a credit note, then opens the credit note. */
export async function creditInvoice(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  const lang = String(form.get("lang")) as Locale;
  const reason = String(form.get("reason") ?? "").trim();
  const date = String(form.get("date") ?? "");
  const lines = form.get("scope") === "part" ? creditLines(form) : false;
  if (!reason) return { error: "reason" };
  if (lines === null) return { error: "lines" };
  let note: { id: number; name: string };
  try {
    note = await odoo(ctx.key, "account.move", "algharb_credit_create", {
      ids: [ctx.id], reason, ...(lines ? { lines } : {}), rest: form.get("rest") === "refund" ? "refund" : "keep",
      ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}), ...(form.has("rebill") ? { rebill: form.get("rebill") === "1" } : {}),
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/invoices/${note.id}?credited=${encodeURIComponent(note.name)}`);
}

export async function recordPayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  const amount = Number(form.get("amount"));
  const date = String(form.get("date") ?? "");
  const journalId = Number(form.get("journal"));
  if (!(amount > 0)) return { error: "amount" };
  // A foreign-currency document paid in another currency (an export invoice credited in dirhams):
  // Odoo books the gap as an exchange difference when the payment settles the document.
  const paidIn = parseCurrencyCode(form.get("paid_in"));
  const docCurrency = parseCurrencyCode(form.get("doc_currency"));
  let name: string;
  try {
    if (paidIn && docCurrency && paidIn !== docCurrency) {
      await odoo(ctx.key, "account.move", "algharb_register_payment", {
        ids: [ctx.id], amount, currency: paidIn,
        date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : false,
        journal_id: Number.isInteger(journalId) && journalId > 0 ? journalId : false,
        settle: form.get("settle") === "1",
      });
    } else {
      // Odoo's own payment wizard: it creates the payment and reconciles it with the invoice.
      const wizardContext = { active_model: "account.move", active_ids: [ctx.id] };
      const [wizardId] = await odoo<number[]>(ctx.key, "account.payment.register", "create", {
        vals_list: [{
          amount,
          ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { payment_date: date } : {}),
          ...(Number.isInteger(journalId) && journalId > 0 ? { journal_id: journalId } : {}),
        }],
        context: wizardContext,
      });
      await odoo(ctx.key, "account.payment.register", "action_create_payments", { ids: [wizardId], context: wizardContext });
    }
    name = await moveName(ctx.key, ctx.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`${ctx.page}?paid=${encodeURIComponent(name)}`);
}
