"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseHours } from "@/lib/project-query";
import { getSession } from "@/lib/session";
import { parseWarehouseId as parseId } from "@/lib/warehouse-query";

export type ProjectFormState = { error?: string; values?: Record<string, string>; ok?: number };
export type CustomerHit = { id: number; name: string; ice: string; city: string };

/** Every call runs as the signed-in user, so Odoo's Project and Timesheets rights apply. */
async function keyFor(lang: string) {
  if (!odooConfigured()) return null;
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session.key;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const text = (form: FormData, name: string, max = 128) => String(form.get(name) ?? "").trim().slice(0, max);
const isDate = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function searchProjectCustomers(lang: string, query: string): Promise<CustomerHit[]> {
  const q = String(query ?? "").trim().slice(0, 64);
  if (q.length < 2 || !isLocale(lang) || !odooConfigured()) return [];
  const session = await getSession();
  if (!session) return [];
  try {
    return await odoo<CustomerHit[]>(session.key, "project.project", "algharb_project_customers", { query: q }, lang);
  } catch {
    return [];
  }
}

export async function createProject(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const values = { name: text(form, "name"), hours: text(form, "hours", 12), rate: text(form, "rate", 12), start: text(form, "start", 10), deadline: text(form, "deadline", 10) };
  if (!values.name) return { error: "name", values };
  const hours = parseHours(values.hours);
  const rate = parseHours(values.rate);
  if (hours === null) return { error: "hours", values };
  if (rate === null) return { error: "rate", values };
  if (!isDate(values.start) || !isDate(values.deadline)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let id: number;
  try {
    id = await odoo<number>(key, "project.project", "algharb_project_create", {
      vals: { name: values.name, partner_id: parseId(form.get("customer")) ?? false, allocated_hours: hours, rate, date_start: values.start || false, date: values.deadline || false },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/projects/${id}`);
}

export async function addTask(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const project = parseId(form.get("project"));
  const values = { name: text(form, "name", 200), hours: text(form, "hours", 12), deadline: text(form, "deadline", 10), user: text(form, "user", 12) };
  if (!project) return { error: "generic", values };
  if (!values.name) return { error: "taskName", values };
  const hours = parseHours(values.hours);
  if (hours === null) return { error: "hours", values };
  if (!isDate(values.deadline)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  const user = parseId(values.user);
  try {
    await odoo(key, "project.project", "algharb_task_create", {
      ids: [project], vals: { name: values.name, allocated_hours: hours, deadline: values.deadline || false, user_ids: user ? [user] : [], priority: form.get("priority") === "1" },
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/projects/${project}?added=1`);
}

export async function moveTask(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const project = parseId(form.get("project"));
  const task = parseId(form.get("task"));
  const stage = parseId(form.get("stage"));
  if (!project || !task || !stage) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "project.task", "algharb_task_move", { ids: [task], stage_id: stage }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/projects/${project}`);
}

export async function logTime(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const project = parseId(form.get("project"));
  const values = { task: text(form, "task", 12), date: text(form, "date", 10), hours: text(form, "hours", 12), description: text(form, "description", 200), employee: text(form, "employee", 12) };
  const task = parseId(values.task);
  if (!project) return { error: "generic", values };
  if (!task) return { error: "task", values };
  const hours = parseHours(values.hours);
  if (!hours || hours > 24) return { error: "logHours", values };
  if (!isDate(values.date)) return { error: "date", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  try {
    await odoo(key, "project.task", "algharb_task_log", {
      ids: [task], hours, date: values.date || false, description: values.description, employee_id: parseId(values.employee) ?? false,
    }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/projects/${project}?logged=1`);
}

export async function invoiceTime(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const project = parseId(form.get("project"));
  const values = { until: text(form, "until", 10), vat: text(form, "vat", 3) };
  if (!project) return { error: "generic", values };
  if (!isDate(values.until)) return { error: "date", values };
  const vat = Number(values.vat || 20);
  if (![0, 10, 20].includes(vat)) return { error: "generic", values };
  const key = await keyFor(lang);
  if (!key) return { error: "demo", values };
  let invoice: number;
  try {
    invoice = await odoo<number>(key, "project.project", "algharb_invoice_time", { ids: [project], date_to: values.until || false, vat_rate: vat }, lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${lang}/invoices/${invoice}`);
}

export async function archiveProject(_prev: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return { error: "Invalid language." };
  const project = parseId(form.get("project"));
  if (!project) return { error: "generic" };
  const key = await keyFor(lang);
  if (!key) return { error: "demo" };
  try {
    await odoo(key, "project.project", "algharb_project_archive", { ids: [project], active: form.get("active") === "1" }, lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${lang}/projects/${project}`);
}
