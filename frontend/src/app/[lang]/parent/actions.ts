"use server";

import { isLocale } from "@/i18n/config";
import { redirect } from "next/navigation";
import { odoo, OdooError } from "@/lib/odoo";
import type { ParentLive } from "@/lib/bus-types";
import { getParentBusLive, startCard, type CardForm } from "@/lib/parent";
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

export type ParentFormState = { error?: string; values?: Record<string, string> };

/** The guardian writes to the school office (shown in the office's inbox, emailed to the school). */
export async function sendParentMessage(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const values = { body: String(form.get("body") ?? "").trim().slice(0, 4000), student: String(form.get("student") ?? "").slice(0, 9) };
  if (!values.body) return { error: "messageEmpty", values };
  const session = await getSession();
  if (!session?.portal) return { error: "generic", values };
  const student = /^\d{1,9}$/.test(values.student) ? Number(values.student) : false;
  try {
    await odoo(session.key, "algharb.school.parent", "algharb_parent_message_send", { body: values.body, student_id: student }, lang);
  } catch (e) {
    return { error: e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic", values };
  }
  redirect(`/${lang}/parent/messages?done=sent`);
}

/** Where the family's children's buses are now (polled by the services page). */
export async function parentBusLive(lang: string): Promise<ParentLive | null> {
  if (!isLocale(lang)) return null;
  const session = await getSession();
  if (!session?.portal) return null;
  try {
    return await getParentBusLive(lang, session.key);
  } catch {
    return null;
  }
}
