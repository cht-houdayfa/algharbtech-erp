"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import type { EmployeeFilters } from "@/lib/employee-query";
import { odoo, OdooError } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

export type Invited = { id: number; name: string; login: string; url: string; phone: string };
export type Skipped = { id: number; name: string; reason: string };
export type CodesSummary = {
  ok: boolean; error?: string; change_count?: number; unchanged?: number; error_count?: number;
  changes?: { id: number; name: string; old: string; new: string }[]; errors?: { line: number; error: string }[];
};
type Result<T> = { data: T; error?: never } | { error: string; data?: never };

/** Runs one call as the signed-in manager (Odoo checks the right and the values). */
async function run<T>(lang: string, method: string, params: Record<string, unknown>, changes = false): Promise<Result<T>> {
  if (!isLocale(lang)) return { error: "Invalid request." };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  let data: T;
  try {
    data = await odoo<T>(session.key, "algharb.attendance", method, params, lang);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${lang}/login`);
    return { error: e instanceof Error ? e.message : String(e) };
  }
  if (changes) revalidatePath(`/${lang}/attendance`, "layout");
  return { data };
}

const ids = (list: number[]) => (Array.isArray(list) ? list.filter(Number.isInteger) : []);

export async function selectAll(lang: string, filters: EmployeeFilters) {
  return run<number[]>(lang, "algharb_employee_ids", { filters });
}

export async function bulkSchedule(lang: string, employees: number[], schedule: number) {
  return run<number>(lang, "algharb_bulk_schedule", { employee_ids: ids(employees), schedule_id: schedule || false }, true);
}

export async function bulkDepartment(lang: string, employees: number[], department: number, name: string) {
  return run<number>(lang, "algharb_bulk_department", { employee_ids: ids(employees), department_id: department || false, name: String(name) }, true);
}

export async function bulkDisable(lang: string, employees: number[]) {
  return run<number>(lang, "algharb_bulk_mobile_disable", { employee_ids: ids(employees) }, true);
}

/** One group of invitations; the screen is refreshed after the last one. */
export async function bulkInvite(lang: string, employees: number[], last: boolean) {
  return run<{ invited: Invited[]; skipped: Skipped[] }>(lang, "algharb_bulk_mobile_invite",
    { employee_ids: ids(employees), lang, link_base: await requestBaseUrl() }, last);
}

export async function codesTemplate(lang: string, filters: EmployeeFilters) {
  return run<{ filename: string; content: string }>(lang, "algharb_codes_template", { filters });
}

export async function codesImport(lang: string, form: FormData): Promise<Result<CodesSummary>> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { data: { ok: false, error: "empty" } };
  if (file.size > 5 * 1024 * 1024) return { data: { ok: false, error: "file_too_large" } };
  const commit = form.get("commit") === "1";
  return run<CodesSummary>(lang, "algharb_codes_import",
    { content: Buffer.from(await file.arrayBuffer()).toString("base64"), filename: file.name, commit }, commit);
}
