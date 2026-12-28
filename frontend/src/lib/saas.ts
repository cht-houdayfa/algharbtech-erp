import "server-only";
import { connection } from "next/server";
import type { Locale } from "@/i18n/config";
import { odooUrl } from "./odoo";
import { routeHeaders } from "./tenant";

// Calls to algharbtech's own control database (addon algharb_saas_ma), which sells the
// subscriptions and creates each company's database. They run as a technical user that can
// only check addresses, list plans and sign up: SAAS_CONTROL_DB + SAAS_SIGNUP_KEY.

const odooLang: Record<Locale, string> = { ar: "ar_001", fr: "fr_FR", en: "en_US" };

export type Plan = { code: string; name: string; price: number; maxUsers: number; features: string[] };
export type SignupInput = {
  company: string; ice: string; contact: string; email: string; password: string;
  slug: string; plan: string; phone: string; city: string;
};
export type SignupErrorCode =
  | "company" | "ice" | "contact" | "email" | "password" | "slug_format" | "slug_reserved" | "slug_taken" | "unavailable"
  | "not_found" | "card_unavailable" | "already_paid" | "bad_return";
const KNOWN: readonly string[] = [
  "company", "ice", "contact", "email", "password", "slug_format", "slug_reserved", "slug_taken",
  "not_found", "card_unavailable", "already_paid", "bad_return",
];

export function signupConfigured() {
  return Boolean(process.env.ODOO_URL && process.env.SAAS_CONTROL_DB && process.env.SAAS_SIGNUP_KEY);
}

class ControlError extends Error {
  constructor(readonly code: SignupErrorCode) {
    super(code);
  }
}

async function control<T>(model: string, method: string, params: Record<string, unknown>, locale?: Locale): Promise<T> {
  const db = process.env.SAAS_CONTROL_DB!;
  let res: Response;
  try {
    res = await fetch(odooUrl(`/json/2/${model}/${method}`), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.SAAS_SIGNUP_KEY}`,
        "Content-Type": "application/json",
        ...routeHeaders(db),
      },
      body: JSON.stringify(locale ? { ...params, context: { lang: odooLang[locale] } } : params),
      cache: "no-store",
    });
  } catch {
    throw new ControlError("unavailable");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data && typeof data === "object" && "message" in data ? String(data.message) : "";
    throw new ControlError(KNOWN.includes(message) ? (message as SignupErrorCode) : "unavailable");
  }
  return data as T;
}

export async function getPlans(locale: Locale): Promise<Plan[]> {
  await connection(); // prices change in the control database: read them at request time
  if (!signupConfigured()) return [];
  return control<Plan[]>("algharb.saas.plan", "algharb_public_plans", {}, locale).catch(() => []);
}

export async function checkSlug(slug: string): Promise<{ ok: boolean; error: SignupErrorCode | null }> {
  try {
    return await control("algharb.saas.tenant", "algharb_check_slug", { slug });
  } catch (e) {
    return { ok: false, error: e instanceof ControlError ? e.code : "unavailable" };
  }
}

export async function signup(input: SignupInput, locale: Locale): Promise<{ db: string; trialEnd: string } | { error: SignupErrorCode }> {
  try {
    return await control("algharb.saas.tenant", "algharb_signup", { ...input, lang: odooLang[locale] }, locale);
  } catch (e) {
    return { error: e instanceof ControlError ? e.code : "unavailable" };
  }
}

export type SubscriptionStatus = { state: "trial" | "active" | "suspended" | "cancelled" | ""; trialEnd: string };

/** The company's subscription, as its own database knows it (algharb_saas_tenant_ma). */
export async function subscriptionStatus(db: string | null): Promise<SubscriptionStatus | null> {
  if (!process.env.ODOO_URL || !db) return null;
  try {
    const res = await fetch(odooUrl("/algharb/saas/status"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...routeHeaders(db) },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: {} }),
      cache: "no-store",
    });
    const reply = (await res.json()) as { result?: SubscriptionStatus };
    return reply.result ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- subscription invoices (algharb_saas_cmi_ma)

export type PublicInvoice = {
  id: number; number: string; date: string | null; due: string | null; untaxed: number; total: number;
  residual: number; paid: boolean; customer: string; address: string; lines: string[]; seller: string;
  bank: { name: string; account: string; holder: string } | null; reference: string; card: boolean; lastCard: string;
};

/** The invoice behind a payment link (id + secret token), or null when the link is wrong. */
export async function lookupInvoice(id: number, token: string, locale: Locale): Promise<PublicInvoice | null> {
  await connection();
  if (!signupConfigured()) return null;
  return control<PublicInvoice>("algharb.saas.tenant", "algharb_invoice_lookup", { invoice_id: id, token }, locale)
    .catch(() => null);
}

export type CardForm = { url: string; fields: Record<string, string> };

export async function startCardPayment(
  id: number, token: string, locale: Locale, okUrl: string, failUrl: string,
): Promise<CardForm | { error: SignupErrorCode }> {
  try {
    return await control<CardForm>("algharb.saas.tenant", "algharb_card_payment",
      { invoice_id: id, token, lang: locale, ok_url: okUrl, fail_url: failUrl }, locale);
  } catch (e) {
    return { error: e instanceof ControlError ? e.code : "unavailable" };
  }
}

export type TenantBilling = {
  plan: string; price: number; nextInvoice: string | null;
  addons?: { name: string; price: number; perEmployee: boolean }[];
  invoices: { id: number; number: string; date: string | null; due: string | null; total: number; residual: number; paid: boolean; payPath: string }[];
};

export async function tenantBilling(slug: string): Promise<TenantBilling | null> {
  if (!signupConfigured()) return null;
  return control<TenantBilling>("algharb.saas.tenant", "algharb_tenant_invoices", { slug }).catch(() => null);
}

export async function sendPayLink(slug: string): Promise<{ sent: boolean; email: string } | null> {
  if (!signupConfigured()) return null;
  return control<{ sent: boolean; email: string }>("algharb.saas.tenant", "algharb_send_pay_link", { slug }).catch(() => null);
}
