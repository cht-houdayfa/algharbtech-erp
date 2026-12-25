"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { admissionPost, type ApplyResult } from "@/lib/admission";
import { requestOrigin } from "@/lib/client-ip";
import { odooConfigured } from "@/lib/odoo";
import { takeAdmissionSlot } from "@/lib/rate-limit";
import { validMassar } from "@/lib/school-query";
import { currentDb, requestBaseUrl } from "@/lib/tenant";

export type AdmissionError = "level" | "child" | "birth" | "guardian" | "phone" | "email" | "massar" | "consent" | "limited" | "unavailable" | "server";
export type AdmissionFormState = { error?: AdmissionError; message?: string; values?: Record<string, string> };

const FIELDS = ["level_id", "child_name", "child_name_latin", "birth_date", "gender", "previous_school", "massar_code", "needs",
  "guardian_name", "guardian_phone", "guardian_email", "guardian_lang", "city", "message"] as const;
const LONG = new Set(["needs", "message"]);

/** Same first checks as Odoo (algharb.school.application._algharb_clean), to answer before the round trip. */
function firstError(v: Record<string, string>, consent: boolean): AdmissionError | null {
  if (!/^\d{1,9}$/.test(v.level_id)) return "level";
  if (v.child_name.length < 3) return "child";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.birth_date)) return "birth";
  if (v.guardian_name.length < 3) return "guardian";
  if (v.guardian_phone.replace(/\D/g, "").length < 9) return "phone";
  if (v.guardian_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.guardian_email)) return "email";
  if (!validMassar(v.massar_code)) return "massar";
  if (!consent) return "consent";
  return null;
}

export async function submitAdmission(_prev: AdmissionFormState, form: FormData): Promise<AdmissionFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "unavailable" };
  const values = Object.fromEntries(FIELDS.map((f) => [f, String(form.get(f) ?? "").trim().slice(0, LONG.has(f) ? 1000 : 120)]));
  values.transport = form.get("transport") === "1" ? "1" : "";
  values.canteen = form.get("canteen") === "1" ? "1" : "";
  if (form.get("website")) return { error: "unavailable", values }; // honeypot: only robots fill it
  if (!odooConfigured()) return { error: "unavailable", values };
  const error = firstError(values, form.get("consent") === "1");
  if (error) return { error, values };
  if (!takeAdmissionSlot((await currentDb()) ?? "-", (await requestOrigin()).ip)) return { error: "limited", values };

  const result = await admissionPost<ApplyResult>("/algharb/school/admission/apply", {
    lang, link_base: await requestBaseUrl(),
    vals: { ...values, level_id: Number(values.level_id), transport: values.transport === "1", canteen: values.canteen === "1", consent: true },
  });
  if (!result) return { error: "unavailable", values };
  if (!result.ok) return { error: "server", message: result.message, values };
  redirect(`/${lang}/admission/status?${new URLSearchParams({ ref: result.ref, token: result.token, sent: result.emailed ? "email" : "1" })}`);
}
