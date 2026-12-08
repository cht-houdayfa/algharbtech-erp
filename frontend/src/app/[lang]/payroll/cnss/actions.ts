"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { acceptedPreetabli, cleanCin, cnssName, validCin } from "@/lib/declarations-query";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type DeclState = { error?: string; invalid?: string[]; values?: Record<string, string> };
const MODEL = "algharb.cnss.declaration";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  // Every call runs as the signed-in user: Odoo lets HR managers only.
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

export async function uploadPreetabli(_p: DeclState, form: FormData): Promise<DeclState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const file = form.get("file");
  if (!(file instanceof File) || !acceptedPreetabli(file.name, file.size)) return { error: "file" };
  if (!ctx.key) return { error: "demo" };
  let id: number;
  try {
    id = await odoo<number>(ctx.key, MODEL, "algharb_cnss_upload", {
      filename: file.name.slice(0, 120), data: Buffer.from(await file.arrayBuffer()).toString("base64"),
    }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payroll/cnss/${id}?done=loaded`);
}

type Method = "algharb_cnss_generate" | "algharb_cnss_reload";
const DONE: Record<Method, string> = { algharb_cnss_generate: "generated", algharb_cnss_reload: "reloaded" };

async function declarationAction(form: FormData, method: Method): Promise<DeclState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  if (!ctx || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await odoo(ctx.key, MODEL, method, { ids: [id] }, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/payroll/cnss/${id}?done=${DONE[method]}`);
}

export async function generateCnss(_p: DeclState, form: FormData) { return declarationAction(form, "algharb_cnss_generate"); }
export async function reloadCnss(_p: DeclState, form: FormData) { return declarationAction(form, "algharb_cnss_reload"); }

/** Latin name and CIN of a new employee, as the CNSS registers them. */
export async function saveEntrant(_p: DeclState, form: FormData): Promise<DeclState> {
  const ctx = await context(form);
  const id = Number(form.get("id"));
  const line = Number(form.get("line"));
  if (!ctx || !Number.isInteger(id) || id <= 0 || !Number.isInteger(line) || line <= 0) return { error: "Invalid request." };
  const values = { cnss_name: String(form.get("cnss_name") ?? ""), cin: String(form.get("cin") ?? "") };
  const name = cnssName(values.cnss_name);
  const cin = cleanCin(values.cin);
  const invalid = [...(name ? [] : ["cnss_name"]), ...(validCin(cin) ? [] : ["cin"])];
  if (invalid.length) return { error: "invalid", invalid, values };
  if (!ctx.key) return { error: "demo", values };
  try {
    await odoo(ctx.key, MODEL, "algharb_cnss_set_line", { ids: [id], line_id: line, cnss_name: name, cin }, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}/payroll/cnss/${id}?done=saved`);
}
