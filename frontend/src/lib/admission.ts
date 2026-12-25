import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured, odooUrl } from "./odoo";
import type { Year } from "./school";
import { currentDb, routeHeaders } from "./tenant";

// Online admissions of a private school (algharb_school_ma): the public form for new families and the office's screens.

export type AdmissionState = "new" | "review" | "waitlist" | "accepted" | "refused" | "cancelled";
export type AdmissionLevel = { id: number; name: string; cycle: string; tuition: number; registration: number; insurance: number; full: boolean };
export type AdmissionInfo = {
  school: string; company_id?: number; logo?: boolean; open: boolean; year: { id: number; name: string; date_start: string } | null; levels: AdmissionLevel[];
  note: string; currency: string; transport: boolean; canteen: boolean; transport_fee: number; canteen_fee: number;
  insurance?: string; privacy?: string[]; fees?: PublicFees[];
};
export type PublicFees = { year: string; levels: { name: string; tuition: number; registration: number; reregistration: number; insurance: number }[] };
export type ApplyResult = { ok: true; ref: string; token: string; state: AdmissionState; emailed: boolean } | { ok: false; error: string; message?: string };
export type AdmissionStatus = {
  ok: true; ref: string; school: string; state: AdmissionState; child_name: string; level_name: string; year_name: string;
  date: string; decided_on: string | null; position: number | null; class_name: string; reason: string;
} | { ok: false; error: string };

type PublicPath = "/algharb/school/admission/info" | "/algharb/school/admission/apply" | "/algharb/school/admission/status";

/** Public calls (no login): the school is the database the visitor's address points to. */
export async function admissionPost<T>(path: PublicPath, params: Record<string, unknown>): Promise<T | null> {
  if (!odooConfigured()) return null;
  try {
    const res = await fetch(odooUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...routeHeaders(await currentDb()) },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params }),
      cache: "no-store",
    });
    const reply = (await res.json()) as { result?: T };
    return reply.result ?? null;
  } catch {
    return null;
  }
}

export const getAdmissionInfo = (lang: Locale) => admissionPost<AdmissionInfo>("/algharb/school/admission/info", { lang });
export const getAdmissionStatus = (lang: Locale, ref: string, token: string) =>
  admissionPost<AdmissionStatus>("/algharb/school/admission/status", { lang, ref, token });

// ------------------------------------------------------------------ office

export type Application = {
  id: number; name: string; state: AdmissionState; source: "web" | "office"; date: string | null;
  year_id: number; year_name: string; level_id: number; level_name: string;
  child_name: string; child_name_latin: string; birth_date: string; age: number | null; gender: "" | "female" | "male";
  previous_school: string; massar_code: string; transport: boolean; canteen: boolean; needs: string;
  guardian_name: string; guardian_phone: string; guardian_email: string; guardian_lang: Locale; city: string; message: string;
  family_id: number | null; family_name: string; internal_note: string; refusal_reason: string; decided_on: string | null;
  student_id: number | null; student_name: string; class_name: string; invoice_id: number | null; invoice_name: string;
  invoice_total: number; position: number | null; consent_on: string | null;
};
export type SeatRow = { level_id: number; level_name: string; classes: number; capacity: number | null; pupils: number; left: number | null; open: number; waitlist: number; accepted: number };
export type AdmissionSettings = { year_id: number | null; year_name: string; note: string; years: Year[];
  cndp_number: string; hosting: string; countries: { code: string; name: string }[]; can_edit: boolean };
export type Admissions = {
  settings: AdmissionSettings; year: Year | null; counts: Record<AdmissionState, number>; seats: SeatRow[]; applications: Application[];
};
export type AdmissionDetail = {
  application: Application; registration: number; insurance: number; currency: string;
  classes: { id: number; name: string; capacity: number; students: number; free: number | null }[];
  family: { id: number; name: string; phone: string; email: string; children: { id: number; name: string; class_name: string }[] } | null;
};

const M = "algharb.student";

export const getAdmissions = (locale: Locale, key: string, q: { state?: string; search?: string }) =>
  odoo<Admissions>(key, M, "algharb_school_admissions", { state: q.state || false, search: q.search || false }, locale);
export const getAdmission = (locale: Locale, key: string, id: number) =>
  odoo<AdmissionDetail>(key, M, "algharb_school_admission_detail", { application_id: id }, locale);
