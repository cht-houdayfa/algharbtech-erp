"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { requestOrigin } from "@/lib/client-ip";
import { takeSignupSlot } from "@/lib/rate-limit";
import { checkSlug, signup, signupConfigured, type SignupErrorCode, type SignupInput } from "@/lib/saas";
import { companyUrl, tenantMode } from "@/lib/tenant";
import { SLUG } from "@/lib/tenant-host";

type PaymentOnly = "not_found" | "card_unavailable" | "already_paid" | "bad_return";
export type SignupError = Exclude<SignupErrorCode, PaymentOnly> | "limited";
const PAYMENT_ONLY: readonly string[] = ["not_found", "card_unavailable", "already_paid", "bad_return"];
const asSignupError = (code: SignupErrorCode): SignupError => (PAYMENT_ONLY.includes(code) ? "unavailable" : (code as SignupError));
export type SignupState = { error?: SignupError; values?: Omit<SignupInput, "password"> };

const FIELDS = ["company", "ice", "contact", "email", "slug", "plan", "phone", "city"] as const;

/** Same checks as the server (algharb_saas_ma/lib/ma_saas.py), to answer before the round trip. */
function firstError(v: SignupInput): SignupError | null {
  if (!v.company) return "company";
  if (!/^\d{15}$/.test(v.ice)) return "ice";
  if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$/i.test(v.email)) return "email";
  if (v.password.length < 10) return "password";
  if (!v.contact) return "contact";
  if (!SLUG.test(v.slug)) return "slug_format";
  return null;
}

export async function submitSignup(_prev: SignupState, form: FormData): Promise<SignupState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "unavailable" };
  const input = Object.fromEntries(FIELDS.map((f) => [f, String(form.get(f) ?? "").trim()])) as Omit<SignupInput, "password">;
  input.email = input.email.toLowerCase();
  input.slug = input.slug.toLowerCase();
  input.ice = input.ice.replace(/\s/g, "");
  const values = { ...input, password: String(form.get("password") ?? "") };
  if (form.get("website")) return { error: "unavailable", values: input }; // honeypot: only bots fill it
  if (!signupConfigured()) return { error: "unavailable", values: input };
  const error = firstError(values);
  if (error) return { error, values: input };
  if (!takeSignupSlot((await requestOrigin()).ip)) return { error: "limited", values: input };

  const result = await signup(values, lang);
  if ("error" in result) return { error: asSignupError(result.error), values: input };
  if (tenantMode()) redirect(companyUrl(result.db, `/${lang}/login?welcome=1`));
  redirect(`/${lang}/signup/done?db=${encodeURIComponent(result.db)}&until=${encodeURIComponent(result.trialEnd)}`);
}

/** Live check while the visitor types the address. */
export async function checkAddress(slug: string): Promise<{ ok: boolean; error: SignupError | null }> {
  if (!SLUG.test(slug)) return { ok: false, error: "slug_format" };
  if (!signupConfigured()) return { ok: false, error: "unavailable" };
  const result = await checkSlug(slug);
  return { ok: result.ok, error: result.error ? asSignupError(result.error) : null };
}
