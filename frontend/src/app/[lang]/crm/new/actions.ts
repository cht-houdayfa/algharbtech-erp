"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type LeadFormState = { error?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (form: FormData, name: string, max: number) => String(form.get(name) ?? "").trim().slice(0, max);

export async function createOpportunity(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const name = text(form, "name", 200);
  if (!name) return { error: "name" };
  if (!odooConfigured()) return { error: "demo" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const revenue = Number(form.get("revenue"));
  const deadline = text(form, "deadline", 10);
  let id: number;
  try {
    id = await odoo<number>(session.key, "crm.lead", "algharb_create_opportunity", {
      name, company: text(form, "company", 200), contact: text(form, "contact", 200),
      email: text(form, "email", 200), phone: text(form, "phone", 50),
      revenue: Number.isFinite(revenue) && revenue > 0 ? revenue : 0,
      deadline: DATE.test(deadline) ? deadline : "",
    }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/crm/${id}?created=${encodeURIComponent(name)}`);
}
