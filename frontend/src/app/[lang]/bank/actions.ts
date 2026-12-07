"use server";

import { redirect } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";
import type { Candidate } from "@/lib/bank";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type BankState = { error?: string; created?: number; skipped?: number; candidates?: Candidate[] };

const MAX_FILE = 1024 * 1024;
const LINE = "account.bank.statement.line";

async function context(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const journal = Number(form.get("journal"));
  if (!isLocale(lang) || !Number.isInteger(journal) || journal <= 0) return null;
  if (!odooConfigured()) return { lang, journal, key: null };
  // Every write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return { lang, journal, key: session.key };
}

function lineId(form: FormData) {
  const id = Number(form.get("line"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function importStatement(_prev: BankState, form: FormData): Promise<BankState> {
  const ctx = await context(form);
  if (!ctx) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_FILE) return { error: "file" };
  try {
    const content = Buffer.from(await file.arrayBuffer()).toString("base64");
    const result = await odoo<{ created: number; skipped: number }>(ctx.key, LINE, "algharb_import_csv", {
      journal_id: ctx.journal, content, filename: file.name.slice(0, 200),
    }, ctx.lang);
    return { created: result.created, skipped: result.skipped };
  } catch (e) {
    return { error: message(e) };
  }
}

type Run = (key: string, id: number, lang: Locale) => Promise<unknown>;

async function lineAction(form: FormData, run: Run, banner: "matched" | "undone"): Promise<BankState> {
  const ctx = await context(form);
  const id = lineId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  try {
    await run(ctx.key, id, ctx.lang);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/${ctx.lang}/bank?journal=${ctx.journal}&done=${banner}`);
}

export async function matchLine(_prev: BankState, form: FormData): Promise<BankState> {
  const aml = Number(form.get("aml"));
  if (!Number.isInteger(aml) || aml <= 0) return { error: "choose" };
  return lineAction(form, (key, id, lang) => odoo(key, LINE, "algharb_reconcile", { ids: [id], aml_ids: [aml] }, lang), "matched");
}

export async function bankFees(_prev: BankState, form: FormData): Promise<BankState> {
  return lineAction(form, (key, id, lang) => odoo(key, LINE, "algharb_write_off", { ids: [id], kind: "bank_fees" }, lang), "matched");
}

export async function undoLine(_prev: BankState, form: FormData): Promise<BankState> {
  return lineAction(form, (key, id, lang) => odoo(key, LINE, "algharb_undo", { ids: [id] }, lang), "undone");
}

export async function findCandidates(_prev: BankState, form: FormData): Promise<BankState> {
  const ctx = await context(form);
  const id = lineId(form);
  if (!ctx || !id) return { error: "Invalid request." };
  if (!ctx.key) return { error: "demo" };
  const query = String(form.get("q") ?? "").trim().slice(0, 100);
  if (!query) return { candidates: [] };
  try {
    const candidates = await odoo<Candidate[]>(ctx.key, LINE, "algharb_candidates", { ids: [id], query, limit: 8 }, ctx.lang);
    return { candidates };
  } catch (e) {
    return { error: message(e) };
  }
}
