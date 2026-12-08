"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { OPENING_MODEL, openingRows, type OpeningPreview, type OpeningResult } from "@/lib/import";
import { acceptedFile } from "@/lib/import-template";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";
import type { ImportOutcome } from "./actions";

const CODES = new Set(["file_unreadable", "file_type", "too_many_rows", "empty", "file_too_large", "date", "no_file"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function fileParam(form: FormData, name: string) {
  const file = form.get(name);
  if (!(file instanceof File) || file.size === 0) return null;
  if (!acceptedFile(file.name, file.size)) return "invalid" as const;
  return { filename: file.name.slice(0, 200), data_b64: Buffer.from(await file.arrayBuffer()).toString("base64") };
}

async function request(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const start = String(form.get("start") ?? "");
  if (!isLocale(lang)) return { error: "generic" } as const;
  if (!DATE.test(start)) return { error: "date" } as const;
  const [balances, items] = await Promise.all([fileParam(form, "balances"), fileParam(form, "items")]);
  if (balances === "invalid" || items === "invalid") return { error: "file" } as const;
  if (!balances && !items) return { error: "no_file" } as const;
  if (!odooConfigured()) return { error: "demo" } as const;
  // Runs as the signed-in user: Odoo checks the accounting administrator right itself.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return { lang, key: session.key, params: { start_date: start, balances_file: balances, items_file: items } } as const;
}

const failure = (e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  return { ok: false as const, error: CODES.has(message) ? message : `generic:${message}` };
};

const trim = (part: OpeningPreview["balances"]) => part && { ...part, total: part.rows.length, rows: openingRows(part.rows) };

export async function previewOpening(form: FormData): Promise<ImportOutcome<OpeningPreview>> {
  const ctx = await request(form);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "generic" };
  try {
    const data = await odoo<OpeningPreview>(ctx.key, OPENING_MODEL, "algharb_opening_preview", ctx.params, ctx.lang);
    if (data.balances?.missing.length || data.items?.missing.length) return { ok: false, error: "missing" };
    return { ok: true, data: { ...data, balances: trim(data.balances), items: trim(data.items) } };
  } catch (e) {
    return failure(e);
  }
}

export async function applyOpening(form: FormData): Promise<ImportOutcome<OpeningResult>> {
  const ctx = await request(form);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "generic" };
  try {
    return { ok: true, data: await odoo<OpeningResult>(ctx.key, OPENING_MODEL, "algharb_opening_apply", ctx.params, ctx.lang) };
  } catch (e) {
    return failure(e);
  }
}
