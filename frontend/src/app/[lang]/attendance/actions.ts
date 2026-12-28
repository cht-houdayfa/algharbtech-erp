"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { timeToHour } from "@/lib/attendance-format";
import { odoo } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

export type ImportSummary = {
  ok: boolean; error?: string; count?: number; added?: number; duplicates?: number; rejected?: number;
  unknown?: string[]; errors?: { line: number; error: string }[]; error_count?: number; first?: string; last?: string;
  committed?: boolean;
};
export type ActionState = {
  error?: string; done?: boolean; url?: string; login?: string; token?: string; summary?: ImportSummary;
};

const id = (form: FormData, name: string) => Number(form.get(name)) || 0;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Every change of the attendance screens: Odoo checks the right (attendance managers) and the values. */
export async function attendanceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const lang = text(form, "lang");
  if (!isLocale(lang)) return { error: "Invalid request." };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const call = <T>(method: string, params: Record<string, unknown>) =>
    odoo<T>(session.key, "algharb.attendance", method, params, lang);
  const out: ActionState = { done: true };
  try {
    switch (text(form, "op")) {
      case "assign":
        await call("algharb_assign", { code: text(form, "code"), employee_id: id(form, "employee_id") });
        break;
      case "correct":
        await call("algharb_correct", { employee_id: id(form, "employee_id"), date: text(form, "date"), time: text(form, "time"), direction: text(form, "direction"), reason: text(form, "reason") });
        break;
      case "cancelPunch":
        await call("algharb_cancel_punch", { punch_id: id(form, "punch_id"), reason: text(form, "reason") });
        break;
      case "decide":
        await call("algharb_correction_decide", { correction_id: id(form, "correction_id"), approve: text(form, "approve") === "1" });
        break;
      case "employee":
        await call("algharb_employee_save", { employee_id: id(form, "employee_id"), schedule_id: id(form, "schedule_id") || false, code: text(form, "code") });
        break;
      case "invite": {
        const made = await call<{ url: string; login: string }>("algharb_mobile_invite", { employee_id: id(form, "employee_id"), lang, link_base: await requestBaseUrl() });
        out.url = made.url;
        out.login = made.login;
        break;
      }
      case "resetPhone":
        await call("algharb_mobile_reset_phone", { employee_id: id(form, "employee_id") });
        break;
      case "disableMobile":
        await call("algharb_mobile_disable", { employee_id: id(form, "employee_id") });
        break;
      case "site":
        await call("algharb_site_save", { vals: { id: id(form, "id") || false, name: text(form, "name"), latitude: Number(text(form, "latitude")) || 0, longitude: Number(text(form, "longitude")) || 0, radius: id(form, "radius") } });
        break;
      case "schedule":
        await call("algharb_schedule_save", { vals: { id: id(form, "id") || false, name: text(form, "name"), start: timeToHour(text(form, "start")) || 0, end: timeToHour(text(form, "end")) || 0, break: id(form, "break"), grace: id(form, "grace"), default: form.get("default") === "on", days: form.getAll("days").map(Number) } });
        break;
      case "source":
        out.token = (await call<{ token: string }>("algharb_source_add", { name: text(form, "name") })).token;
        break;
      case "archive":
        await call("algharb_archive", { kind: text(form, "kind"), record_id: id(form, "id") });
        break;
      case "import": {
        const file = form.get("file");
        if (!(file instanceof File) || !file.size) return { error: "nofile" };
        if (file.size > 5 * 1024 * 1024) return { summary: { ok: false, error: "file_too_large" } };
        const commit = text(form, "commit") === "1";
        const summary = await call<ImportSummary>("algharb_import", { content: Buffer.from(await file.arrayBuffer()).toString("base64"), filename: file.name, commit });
        out.summary = { ...summary, committed: commit && summary.ok };
        break;
      }
      default:
        return { error: "Invalid request." };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(`/${lang}/attendance`, "layout");
  return out;
}
