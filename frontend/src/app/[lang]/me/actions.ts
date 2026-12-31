"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import { requestBaseUrl } from "@/lib/tenant";

export type ActionState = { error?: string; done?: boolean; url?: string; login?: string };

const id = (form: FormData, name: string) => Number(form.get(name)) || 0;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const MAX_FILE = 5 * 1024 * 1024;

/** Every change of the self-service screens: Odoo checks who may do it and the values. */
export async function selfAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const lang = text(form, "lang");
  if (!isLocale(lang)) return { error: "Invalid request." };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const call = <T>(method: string, params: Record<string, unknown>) =>
    odoo<T>(session.key, "algharb.self", method, params, lang);
  const out: ActionState = { done: true };
  let next = "";
  try {
    switch (text(form, "op")) {
      case "send": {
        const file = form.get("file");
        let upload = {};
        if (file instanceof File && file.size) {
          if (file.size > MAX_FILE) return { error: "file" };
          upload = { file: Buffer.from(await file.arrayBuffer()).toString("base64"), file_name: file.name };
        }
        const lines = [];
        let size = file instanceof File ? file.size : 0;
        for (let i = 0; i < Math.min(id(form, "line_count"), 10); i++) {
          const receipt = form.get(`line_file_${i}`);
          let proof = {};
          if (receipt instanceof File && receipt.size) {
            size += receipt.size;
            if (size > MAX_FILE) return { error: "file" };
            proof = { file: Buffer.from(await receipt.arrayBuffer()).toString("base64"), file_name: receipt.name };
          }
          lines.push({
            id: id(form, `line_id_${i}`) || false, date: text(form, `line_date_${i}`) || false,
            category: text(form, `line_category_${i}`), note: text(form, `line_note_${i}`),
            amount: Number(text(form, `line_amount_${i}`).replace(/\s/g, "").replace(",", ".")) || 0, ...proof,
          });
        }
        const requestId = await call<number>("algharb_send", {
          vals: {
            id: id(form, "request_id") || false, code: text(form, "code"), date_from: text(form, "date_from") || false,
            date_to: text(form, "date_to") || false, event: text(form, "event"), lang: text(form, "cert_lang"),
            amount: Number(text(form, "amount").replace(/\s/g, "").replace(",", ".")) || 0, months: id(form, "months"),
            note: text(form, "note"), hour_from: text(form, "hour_from"), hour_to: text(form, "hour_to"), ...(lines.length ? { lines } : {}), ...upload,
          },
        });
        next = `/${lang}/me/requests/${requestId}?sent=1`;
        break;
      }
      case "cancel":
        await call("algharb_cancel", { request_id: id(form, "request_id") });
        break;
      case "decide":
        await call("algharb_decide", { request_id: id(form, "request_id"), action: text(form, "decision"), note: text(form, "note") });
        break;
      case "standing":
        await call("algharb_substitute_standing", { user_id: id(form, "user_id") || false });
        break;
      case "substitute":
        await call("algharb_substitute_add", { user_id: id(form, "user_id"), date_from: text(form, "date_from"), date_to: text(form, "date_to") });
        break;
      case "substituteRemove":
        await call("algharb_substitute_remove", { delegation_id: id(form, "delegation_id") });
        break;
      case "employee": {
        const vals: Record<string, unknown> = { manager_id: id(form, "manager_id") || false };
        if (text(form, "opening_date")) Object.assign(vals, { opening: Number(text(form, "opening").replace(",", ".")) || 0, opening_date: text(form, "opening_date") });
        await call("algharb_hr_employee_save", { employee_id: id(form, "employee_id"), vals });
        break;
      }
      case "invite": {
        const made = await call<{ url: string; login: string }>("algharb_hr_invite", { employee_id: id(form, "employee_id"), lang, link_base: await requestBaseUrl() });
        out.url = made.url;
        out.login = made.login;
        break;
      }
      case "chain": {
        const steps = [0, 1, 2, 3, 4, 5].filter((i) => text(form, `kind_${i}`)).map((i) => ({
          kind: text(form, `kind_${i}`), user_id: id(form, `user_${i}`) || false,
          min_days: Number(text(form, `days_${i}`).replace(",", ".")) || 0,
          min_amount: Number(text(form, `amount_${i}`).replace(",", ".")) || 0, remind_hours: id(form, `hours_${i}`) || 48,
        }));
        await call("algharb_hr_type_save", { type_id: id(form, "type_id"), steps, active: form.get("active") === "on" });
        break;
      }
      case "advanceLimit":
        await call("algharb_hr_advance_limit", { salaries: Number(text(form, "salaries").replace(",", ".")) || 0 });
        break;
      case "weeklyRest":
        await call("algharb_hr_weekly_rest", { day: text(form, "day") });
        break;
      case "holidayAdd":
        await call("algharb_hr_holiday_add", { date: text(form, "date"), name: text(form, "name") });
        break;
      case "holidayRemove":
        await call("algharb_hr_holiday_remove", { holiday_id: id(form, "holiday_id") });
        break;
      default:
        return { error: "Invalid request." };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  if (next) redirect(next);
  revalidatePath(`/${lang}/me`, "layout");
  revalidatePath(`/${lang}/self-service`);
  return out;
}
