"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { IMPORT_MODEL, previewRows, SCHOOL_IMPORT_MODEL, type ImportPreview, type ImportResult, type ImportRow } from "@/lib/import";
import { acceptedFile, isImportKind, isSchoolImportKind } from "@/lib/import-template";
import { odoo, odooConfigured } from "@/lib/odoo";
import { getSession } from "@/lib/session";

export type PreviewState = Omit<ImportPreview, "rows"> & { rows: ImportRow[]; total: number };
export type ImportOutcome<T> = { ok: true; data: T } | { ok: false; error: string };

const FILE_ERRORS = new Set(["file_unreadable", "file_type", "too_many_rows", "empty", "file_too_large"]);

async function request(form: FormData) {
  const lang = String(form.get("lang") ?? "");
  const kind = form.get("kind");
  const file = form.get("file");
  // the school's lists go to algharb_school_ma, the company's own to algharb_import_ma
  const school = form.get("area") === "school";
  if (!isLocale(lang) || !(school ? isSchoolImportKind(kind) : isImportKind(kind))) return { error: "generic" } as const;
  if (!(file instanceof File) || !acceptedFile(file.name, file.size)) return { error: "file" } as const;
  if (!odooConfigured()) return { error: "demo" } as const;
  // Every read and write runs as the signed-in user, so Odoo's own access rights apply.
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  const params: Record<string, unknown> = {
    kind,
    filename: file.name.slice(0, 200),
    data_b64: Buffer.from(await file.arrayBuffer()).toString("base64"),
  };
  if (!school) params.update_existing = form.get("update") === "on";
  const target = school
    ? { model: SCHOOL_IMPORT_MODEL, preview: "algharb_school_import_preview", apply: "algharb_school_import_apply" }
    : { model: IMPORT_MODEL, preview: "algharb_import_preview", apply: "algharb_import_apply" };
  return { lang, key: session.key, params, target } as const;
}

const failure = (e: unknown) => {
  const message = e instanceof Error ? e.message : String(e);
  return { ok: false as const, error: FILE_ERRORS.has(message) ? message : `generic:${message}` };
};

export async function previewImport(form: FormData): Promise<ImportOutcome<PreviewState>> {
  const ctx = await request(form);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "generic" };
  try {
    const data = await odoo<ImportPreview>(ctx.key, ctx.target.model, ctx.target.preview, ctx.params, ctx.lang);
    if (data.missing.length) return { ok: false, error: "missing" };
    if (!data.rows.length) return { ok: false, error: "empty" };
    return { ok: true, data: { ...data, total: data.rows.length, rows: previewRows(data.rows) } };
  } catch (e) {
    return failure(e);
  }
}

export async function applyImport(form: FormData): Promise<ImportOutcome<ImportResult>> {
  const ctx = await request(form);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "generic" };
  try {
    return { ok: true, data: await odoo<ImportResult>(ctx.key, ctx.target.model, ctx.target.apply, ctx.params, ctx.lang) };
  } catch (e) {
    return failure(e);
  }
}
