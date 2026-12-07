"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type ActionState = { error?: string };

async function run(form: FormData, method: string, params: (form: FormData) => Record<string, unknown>, banner: string) {
  const lang = String(form.get("lang") ?? "");
  const id = Number(form.get("id"));
  if (!isLocale(lang) || !Number.isInteger(id) || id <= 0) return { error: "Invalid request." };
  if (!odooConfigured()) return { error: "demo" };
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  try {
    await odoo(session.key, "crm.lead", method, { ids: [id], ...params(form) }, lang);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  redirect(`/${lang}/crm/${id}${banner ? `?${banner}=1` : ""}`);
}

const positive = (value: FormDataEntryValue | null) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : false;
};

export async function setStage(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(form, "algharb_set_stage", (f) => ({ stage_id: positive(f.get("stage")) || 0 }), "");
}

export async function markWon(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(form, "algharb_mark_won", () => ({}), "won");
}

export async function markLost(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(form, "algharb_mark_lost", (f) => ({
    reason_id: positive(f.get("reason")), note: String(f.get("note") ?? "").slice(0, 1000),
  }), "lost");
}

export async function reopen(_prev: ActionState, form: FormData): Promise<ActionState> {
  return run(form, "algharb_reopen", () => ({}), "");
}
