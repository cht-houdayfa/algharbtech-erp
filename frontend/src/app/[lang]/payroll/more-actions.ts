"use server";

import { redirect } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { parseAmount, parsePercent } from "@/lib/payroll-query";
import { getSession } from "@/lib/session";
import type { PayrollState } from "./actions";

// Salary elements, advances and the payroll file of an employee. Every call runs as the
// signed-in user; Odoo lets HR managers only.

const SLIP = "algharb.payslip";
const ELEMENT = "algharb.payroll.element";
const ADVANCE = "algharb.salary.advance";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const text = (form: FormData, name: string, max = 120) => String(form.get(name) ?? "").trim().slice(0, max);
const positiveId = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  if (!isLocale(lang)) return null;
  if (!odooConfigured()) return { lang, key: null };
  const s = await getSession();
  if (!s) redirect(`/${lang}/login`);
  return { lang, key: s.key };
}

/** Runs an Odoo call, then goes to `to`; errors come back to the form with what was typed. */
async function run(form: FormData, fields: string[], call: (key: string, lang: Locale) => Promise<unknown>, to: (result: unknown) => string,
  invalid: string[] = []): Promise<PayrollState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  const values = Object.fromEntries(fields.map((k) => [k, String(form.get(k) ?? "").slice(0, 120)]));
  if (invalid.length) return { error: "invalid", invalid, values };
  if (!ctx.key) return { error: "demo", values };
  let result: unknown;
  try {
    result = await call(ctx.key, ctx.lang);
  } catch (e) {
    return { error: message(e), values };
  }
  redirect(`/${ctx.lang}${to(result)}`);
}

// ------------------------------------------------------------------ payslip lines
export async function addLine(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("id"));
  const element = positiveId(form.get("element"));
  const amount = parseAmount(form.get("amount"));
  const days = parseAmount(form.get("days")) ?? 0;
  if (!id) return { error: "Invalid request." };
  const invalid = [...(element ? [] : ["element"]), ...(amount && amount > 0 ? [] : ["amount"]), ...(days > 31 ? ["days"] : [])];
  return run(form, ["element", "amount", "days"], (key, lang) => odoo(key, SLIP, "algharb_line_add", {
    ids: [id], element_id: element, amount, days, recurring: form.get("recurring") === "1",
  }, lang), () => `/payroll/${id}?done=lineAdded`, invalid);
}

export async function removeLine(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("id"));
  const line = positiveId(form.get("line"));
  if (!id || !line) return { error: "Invalid request." };
  return run(form, [], (key, lang) => odoo(key, SLIP, "algharb_line_remove", { ids: [id], line_id: line }, lang),
    () => `/payroll/${id}?done=lineRemoved`);
}

export async function removeOvertime(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("id"));
  const entry = positiveId(form.get("entry"));
  if (!id || !entry) return { error: "Invalid request." };
  return run(form, [], (key, lang) => odoo(key, SLIP, "algharb_overtime_remove", { ids: [id], entry_id: entry }, lang),
    () => `/payroll/${id}?done=lineRemoved`);
}

export async function setRepayment(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("id"));
  const repayment = positiveId(form.get("repayment"));
  const amount = parseAmount(form.get("amount"));
  if (!id || !repayment) return { error: "Invalid request." };
  return run(form, ["amount"], (key, lang) => odoo(key, SLIP, "algharb_repayment_set", { ids: [id], repayment_id: repayment, amount }, lang),
    () => `/payroll/${id}?done=repaymentSaved`, amount === null ? ["amount"] : []);
}

// ------------------------------------------------------------------ catalogue
export async function saveElement(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const kind = form.get("kind") === "exempt" ? "exempt" : "taxable";
  const name = text(form, "name");
  const capRaw = (k: string) => String(form.get(k) ?? "").trim();
  const irCap = capRaw("ir_cap") === "" ? null : parseAmount(capRaw("ir_cap"));
  const cnssCap = capRaw("cnss_cap") === "" ? null : parseAmount(capRaw("cnss_cap"));
  const invalid = [
    ...(name ? [] : ["name"]),
    ...(capRaw("ir_cap") !== "" && irCap === null ? ["ir_cap"] : []),
    ...(capRaw("cnss_cap") !== "" && cnssCap === null ? ["cnss_cap"] : []),
  ];
  const id = positiveId(form.get("element"));
  return run(form, ["name", "code", "kind", "ir_cap", "cnss_cap", "per_day"], (key, lang) => odoo(key, ELEMENT, "algharb_element_save", {
    vals: { id, name, code: text(form, "code", 20), kind, per_day: form.get("per_day") === "1", ir_cap: irCap, cnss_cap: cnssCap },
  }, lang), () => "/payroll/elements?done=elementSaved", invalid);
}

export async function archiveElement(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("element"));
  if (!id) return { error: "Invalid request." };
  return run(form, [], (key, lang) => odoo(key, ELEMENT, "algharb_element_archive", { element_id: id, active: false }, lang),
    () => "/payroll/elements?done=elementArchived");
}

// ------------------------------------------------------------------ advances
const ADVANCE_FIELDS = ["employee", "kind", "amount", "installment", "date", "start_month", "note", "journal"];

export async function createAdvance(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const employee = positiveId(form.get("employee"));
  const amount = parseAmount(form.get("amount"));
  const installment = parseAmount(form.get("installment"));
  const date = text(form, "date", 10);
  const start = text(form, "start_month", 7);
  const invalid = [
    ...(employee ? [] : ["employee"]),
    ...(amount && amount > 0 ? [] : ["amount"]),
    ...(installment && installment > 0 && (!amount || installment <= amount) ? [] : ["installment"]),
    ...(isDate(date) ? [] : ["date"]),
    ...(/^\d{4}-\d{2}$/.test(start) ? [] : ["start_month"]),
  ];
  return run(form, ADVANCE_FIELDS, (key, lang) => odoo<number>(key, ADVANCE, "algharb_advance_create", {
    vals: {
      employee_id: employee, kind: form.get("kind") === "loan" ? "loan" : "advance", amount, installment, date,
      start_month: `${start}-01`, note: text(form, "note", 200), journal_id: positiveId(form.get("journal")),
    },
  }, lang), (id) => `/payroll/advances/${id}?done=advanceCreated`, invalid);
}

export async function updateAdvance(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("advance"));
  const installment = parseAmount(form.get("installment"));
  if (!id) return { error: "Invalid request." };
  return run(form, ["installment"], (key, lang) => odoo(key, ADVANCE, "algharb_advance_update", { ids: [id], vals: { installment } }, lang),
    () => `/payroll/advances/${id}?done=advanceUpdated`, installment && installment > 0 ? [] : ["installment"]);
}

export async function payAdvance(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("advance"));
  const journal = positiveId(form.get("journal"));
  if (!id) return { error: "Invalid request." };
  return run(form, ["journal"], (key, lang) => odoo(key, ADVANCE, "algharb_advance_pay", { ids: [id], journal_id: journal }, lang),
    () => `/payroll/advances/${id}?done=advancePaid`, journal ? [] : ["journal"]);
}

export async function deleteAdvance(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("advance"));
  if (!id) return { error: "Invalid request." };
  return run(form, [], (key, lang) => odoo(key, ADVANCE, "algharb_advance_delete", { ids: [id] }, lang),
    () => "/payroll/advances?done=advanceDeleted");
}

// ------------------------------------------------------------------ employee file
const PROFILE_FIELDS = ["cimr_rate", "cimr_employer_rate", "mutual_employee", "mutual_employer"];

export async function saveProfile(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("employee"));
  if (!id) return { error: "Invalid request." };
  const vals: Record<string, number> = {};
  const invalid: string[] = [];
  for (const k of PROFILE_FIELDS) {
    const raw = String(form.get(k) ?? "").trim();
    const value = k.startsWith("cimr") ? parsePercent(raw === "" ? "0" : raw) : parseAmount(raw === "" ? "0" : raw);
    if (value === null) invalid.push(k);
    else vals[k] = value;
  }
  return run(form, PROFILE_FIELDS, (key, lang) => odoo(key, SLIP, "algharb_employee_profile_save", { employee_id: id, vals }, lang),
    () => `/payroll/employees/${id}?done=profileSaved`, invalid);
}

export async function addRecurring(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("employee"));
  const element = positiveId(form.get("element"));
  const amount = parseAmount(form.get("amount"));
  if (!id) return { error: "Invalid request." };
  const invalid = [...(element ? [] : ["element"]), ...(amount && amount > 0 ? [] : ["amount"])];
  return run(form, ["element", "amount"], (key, lang) => odoo(key, SLIP, "algharb_employee_element_add", {
    employee_id: id, element_id: element, amount,
  }, lang), () => `/payroll/employees/${id}?done=recurringAdded`, invalid);
}

export async function removeRecurring(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("employee"));
  const rec = positiveId(form.get("recurring"));
  if (!id || !rec) return { error: "Invalid request." };
  return run(form, [], (key, lang) => odoo(key, SLIP, "algharb_employee_element_remove", { employee_id: id, recurring_id: rec }, lang),
    () => `/payroll/employees/${id}?done=recurringRemoved`);
}

const FILE_FIELDS = ["name", "job", "phone", "email", "cin", "cnss", "hire_date", "contract_type_id", "wage", "rib", "marital",
  "children", "license_number", "license_expiry", "active"];

/** Creates or changes an employee's file (HR managers). */
export async function saveEmployee(_p: PayrollState, form: FormData): Promise<PayrollState> {
  const id = positiveId(form.get("employee"));
  const vals: Record<string, string | number | boolean> = {};
  const invalid: string[] = [];
  for (const k of ["name", "job", "phone", "email", "cin", "cnss", "rib", "marital", "license_number"]) vals[k] = text(form, k);
  for (const k of ["hire_date", "license_expiry"]) {
    const value = text(form, k, 10);
    if (value && !isDate(value)) invalid.push(k);
    vals[k] = value;
  }
  const wage = parseAmount(text(form, "wage") || "0");
  if (wage === null) invalid.push("wage"); else vals.wage = wage;
  const children = Number(text(form, "children", 3) || "0");
  if (!Number.isInteger(children) || children < 0 || children > 20) invalid.push("children"); else vals.children = children;
  vals.contract_type_id = positiveId(form.get("contract_type_id")) ?? 0;
  if (!vals.name) invalid.push("name");
  if (id) { vals.id = id; vals.active = form.get("left") !== "1"; }
  return run(form, FILE_FIELDS, (key, lang) => odoo(key, SLIP, "algharb_employee_file_save", { vals }, lang),
    (row) => {
      const saved = row as { id: number; active: boolean };
      return saved.active ? `/payroll/employees/${saved.id}?done=employeeSaved` : "/payroll/employees?done=employeeSaved";
    }, invalid);
}
