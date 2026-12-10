"use server";

import { isLocale } from "@/i18n/config";
import { OdooError } from "@/lib/odoo";
import { startCard, type CardForm } from "@/lib/parent";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

/** A signed CMI order for one of the family's invoices. The store key stays in Odoo. */
export async function payInvoice(invoiceId: number, lang: string): Promise<CardForm | { error: string }> {
  if (!isLocale(lang) || !Number.isInteger(invoiceId) || invoiceId <= 0) return { error: "generic" };
  const session = await getSession();
  if (!session?.portal) return { error: "session" };
  const base = await requestBaseUrl();
  const back = `${base}/${lang}/parent/pay/${invoiceId}/return`;
  try {
    return await startCard(lang, session.key, invoiceId, `${back}?r=ok`, `${back}?r=fail`, `${base}/api/school-cmi`);
  } catch (e) {
    return { error: e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic" };
  }
}
