"use server";

import { isLocale, type Locale } from "@/i18n/config";
import { redirect } from "next/navigation";
import { odoo, OdooError } from "@/lib/odoo";
import type { ParentLive } from "@/lib/bus-types";
import { getParentBusLive, startCard, startCardSplit, type CardForm } from "@/lib/parent";
import { readHealthForm } from "@/lib/health-form";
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

/** A signed CMI order for the fees the family chose (a child, a service), across its invoices. */
export async function payChosen(items: { student_id: number; kind: string }[], lang: string): Promise<CardForm | { error: string }> {
  if (!isLocale(lang) || !Array.isArray(items) || !items.length || items.length > 40) return { error: "generic" };
  const clean = items.filter((i) => Number.isInteger(i.student_id) && i.student_id >= 0
    && ["registration", "insurance", "tuition", "transport", "canteen", "other"].includes(i.kind)).map((i) => ({ student_id: i.student_id, kind: i.kind }));
  if (clean.length !== items.length) return { error: "generic" };
  const session = await getSession();
  if (!session?.portal) return { error: "session" };
  const base = await requestBaseUrl();
  const back = `${base}/${lang}/parent/pay/{invoice}/return`;
  try {
    return await startCardSplit(lang, session.key, clean, `${back}?r=ok`, `${back}?r=fail`, `${base}/api/school-cmi`);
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

/** The family says their child will not take the bus on a day (one way or both), or cancels it. */
export async function parentRideSkip(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const values = { student: String(form.get("student") ?? "").slice(0, 9), date: String(form.get("date") ?? "").slice(0, 10),
    direction: String(form.get("direction") ?? "both").slice(0, 12), cancel: form.get("cancel") ? "1" : "" };
  if (!/^\d{1,9}$/.test(values.student) || !/^\d{4}-\d{2}-\d{2}$/.test(values.date) || !["both", "to_school", "home"].includes(values.direction)) {
    return { error: "generic", values };
  }
  const session = await getSession();
  if (!session?.portal) return { error: "generic", values };
  try {
    await odoo(session.key, "algharb.school.parent", "algharb_parent_ride_skip",
      { student_id: Number(values.student), date: values.date, direction: values.direction, cancel: Boolean(values.cancel) }, lang);
  } catch (e) {
    return { error: e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic", values };
  }
  redirect(`/${lang}/parent/services?done=${values.cancel ? "rideBack" : "rideSkip"}`);
}

async function parentCall(lang: Locale, method: string, params: Record<string, unknown>): Promise<string | null> {
  const session = await getSession();
  if (!session?.portal) return "generic";
  try {
    await odoo(session.key, "algharb.school.parent", method, params, lang);
    return null;
  } catch (e) {
    return e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic";
  }
}

/** The family asks that their child takes another route or stop on a day (the school office answers). */
export async function parentRideChange(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const values = { student: String(form.get("student") ?? "").slice(0, 9), date: String(form.get("date") ?? "").slice(0, 10),
    direction: String(form.get("direction") ?? "home").slice(0, 12), stop: String(form.get("stop") ?? "").slice(0, 20),
    note: String(form.get("note") ?? "").trim().slice(0, 200) };
  const [route, stop] = values.stop.split(":");
  if (!/^\d{1,9}$/.test(values.student) || !/^\d{4}-\d{2}-\d{2}$/.test(values.date) || !["both", "to_school", "home"].includes(values.direction)) {
    return { error: "generic", values };
  }
  if (!/^\d{1,9}$/.test(route ?? "") || !/^\d{1,9}$/.test(stop ?? "")) return { error: "stopChoice", values };
  const error = await parentCall(lang, "algharb_parent_ride_change", { student_id: Number(values.student), date: values.date,
    direction: values.direction, route_id: Number(route), stop_id: Number(stop), note: values.note });
  if (error) return { error, values };
  redirect(`/${lang}/parent/services?done=rideChangeAsked`);
}

export async function parentRideChangeCancel(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const student = String(form.get("student") ?? ""), change = String(form.get("change") ?? "");
  if (!/^\d{1,9}$/.test(student) || !/^\d{1,9}$/.test(change)) return { error: "generic" };
  const error = await parentCall(lang, "algharb_parent_ride_change_cancel", { student_id: Number(student), change_id: Number(change) });
  if (error) return { error };
  redirect(`/${lang}/parent/services?done=rideChangeCancelled`);
}

/** The family gives their door's position from their phone (after agreeing), or takes back one not checked yet. */
export async function parentDoorLocation(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const student = String(form.get("student") ?? ""), stop = String(form.get("stop") ?? "");
  if (!/^\d{1,9}$/.test(student) || !/^\d{1,9}$/.test(stop)) return { error: "generic" };
  const clear = Boolean(form.get("clear"));
  const num = (name: string) => {
    const n = Number(form.get(name));
    return form.get(name) !== null && form.get(name) !== "" && Number.isFinite(n) ? n : null;
  };
  const lat = num("lat"), lon = num("lon"), accuracy = num("accuracy");
  if (!clear && (lat === null || lon === null)) return { error: "noPosition" };
  const error = await parentCall(lang, "algharb_parent_door_location", { student_id: Number(student), stop_id: Number(stop),
    lat, lon, accuracy, consent: form.get("consent") === "1", clear });
  if (error) return { error };
  redirect(`/${lang}/parent/services?done=${clear ? "doorCleared" : "doorSent"}`);
}

/** The family fills in or checks a child's health record. */
export async function saveParentHealth(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  const student = String(form.get("student") ?? "");
  if (!isLocale(lang) || !/^\d{1,9}$/.test(student)) return { error: "generic" };
  const { values, vals, error } = readHealthForm(form);
  if (error) return { error, values };
  const session = await getSession();
  if (!session?.portal) return { error: "generic", values };
  try {
    await odoo(session.key, "algharb.school.parent", "algharb_parent_health_save", { student_id: Number(student), vals }, lang);
  } catch (e) {
    return { error: e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic", values };
  }
  redirect(`/${lang}/parent/child/${student}?done=healthSaved`);
}

const ODOO_ERR = (e: unknown) => (e instanceof OdooError && e.status !== 0 && e.status < 500 ? e.message : "generic");

/** The guardian signs a contract online: full name and the "I have read and accept" box. */
export async function signParentContract(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  const contract = String(form.get("contract") ?? "");
  if (!isLocale(lang) || !/^\d{1,9}$/.test(contract)) return { error: "generic" };
  const values = { name: String(form.get("name") ?? "").trim().slice(0, 120), agree: form.get("agree") === "1" ? "1" : "" };
  if (values.name.length < 3) return { error: "signerName", values };
  if (!values.agree) return { error: "agree", values };
  const session = await getSession();
  if (!session?.portal) return { error: "generic", values };
  try {
    await odoo(session.key, "algharb.school.parent", "algharb_parent_contract_sign", { contract_id: Number(contract), name: values.name, agree: true }, lang);
  } catch (e) {
    return { error: ODOO_ERR(e), values };
  }
  redirect(`/${lang}/parent/contract/${contract}?done=signed`);
}

/** The family asks for one of the child's documents (the school answers within 72 hours). */
export async function requestParentDoc(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "generic" };
  const values = { student: String(form.get("student") ?? "").slice(0, 9), kind: String(form.get("kind") ?? "").slice(0, 20),
    note: String(form.get("note") ?? "").trim().slice(0, 200) };
  if (!/^\d{1,9}$/.test(values.student) || !["certificate", "leaving", "report_card", "other"].includes(values.kind)) return { error: "generic", values };
  const session = await getSession();
  if (!session?.portal) return { error: "generic", values };
  try {
    await odoo(session.key, "algharb.school.parent", "algharb_parent_doc_request", { student_id: Number(values.student), kind: values.kind, note: values.note }, lang);
  } catch (e) {
    return { error: ODOO_ERR(e), values };
  }
  redirect(`/${lang}/parent/papers?done=requested`);
}

/** The family writes why their child was absent (the school office decides). */
export async function explainAbsence(_prev: ParentFormState, form: FormData): Promise<ParentFormState> {
  const lang = String(form.get("lang") ?? "");
  const student = String(form.get("student") ?? "");
  const date = String(form.get("date") ?? "");
  if (!isLocale(lang) || !/^\d{1,9}$/.test(student) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "generic" };
  const values = { reason: String(form.get("reason") ?? "").trim().slice(0, 200) };
  if (!values.reason) return { error: "absenceReason", values };
  const error = await parentCall(lang, "algharb_parent_absence_reason", { student_id: Number(student), date, reason: values.reason });
  if (error) return { error, values };
  redirect(`/${lang}/parent/child/${student}?done=reasonSent`);
}
