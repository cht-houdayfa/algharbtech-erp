"use server";

import { isLocale } from "@/i18n/config";
import { startCardPayment, type CardForm, type SignupErrorCode } from "@/lib/saas";
import { requestBaseUrl } from "@/lib/tenant";

/** Signed form for CMI's payment page. The store key never leaves the control database. */
export async function payByCard(id: number, token: string, lang: string): Promise<CardForm | { error: SignupErrorCode }> {
  if (!isLocale(lang) || !Number.isInteger(id) || !/^[\w-]{8,80}$/.test(token)) return { error: "not_found" };
  const back = `${await requestBaseUrl()}/${lang}/pay/${id}/return?token=${encodeURIComponent(token)}`;
  return startCardPayment(id, token, lang, `${back}&r=ok`, `${back}&r=fail`);
}
