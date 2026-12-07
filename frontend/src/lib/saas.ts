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
  | "company" | "ice" | "contact" | "email" | "password" | "slug_format" | "slug_reserved" | "slug_taken" | "unavailable";
const KNOWN: readonly string[] = ["company", "ice", "contact", "email", "password", "slug_format", "slug_reserved", "slug_taken"];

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
