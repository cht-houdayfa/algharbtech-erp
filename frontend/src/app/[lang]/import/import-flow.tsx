"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Field, inputClass, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ImportAction, ImportResult } from "@/lib/import";
import { acceptedFile, MAX_IMPORT_BYTES, type ImportKind, type SchoolImportKind } from "@/lib/import-template";
import { applyImport, previewImport, type PreviewState } from "./actions";

type T = Dictionary["import"];
const tones: Record<ImportAction, Tone> = { create: "success", update: "brand", skip: "neutral", error: "danger" };
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);

function ErrorText({ t, error }: { t: T; error: string | null }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  const text = error.startsWith("generic:") ? `${t.errors.generic} ${error.slice(8)}` : known[error] ?? `${t.errors.generic} ${error}`;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{text}</p>;
}

/** Rows of the school's lists: notes such as the family a pupil joins (from the School area). */
type School = { noRights: string; year: string; notes: Record<string, string> };

/** What names a row: its name, or for a lesson its class, subject and hours (each part isolated for mixed scripts). */
const rowName = (v: Record<string, string | number | boolean | null>): string[] =>
  v.class && v.day !== undefined ? [String(v.class), String(v.subject ?? ""), `${v.start ?? ""}–${v.end ?? ""}`]
    : v.level && v.name ? [String(v.name), String(v.level)]
      : [String(v.name || v.code || v.ice || v.cin || v.cnss || "—")];

export function ImportFlow({ t, locale, kind, school }: { t: T; locale: Locale; kind: ImportKind | SchoolImportKind; school?: School }) {
  const [file, setFile] = useState<File | null>(null);
  const [update, setUpdate] = useState(true);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [importing, startImport] = useTransition();

  const formData = () => {
    const form = new FormData();
    form.set("lang", locale);
    form.set("kind", kind);
    if (school) form.set("area", "school");
    if (file) form.set("file", file);
    if (update) form.set("update", "on");
    return form;
  };
  const reset = () => { setPreview(null); setResult(null); setError(null); };

  const check = () => {
    if (!file || !acceptedFile(file.name, file.size)) return setError("file");
    reset();
    startCheck(async () => {
      const outcome = await previewImport(formData());
      if (outcome.ok) setPreview(outcome.data); else setError(outcome.error);
    });
  };
  const run = () => {
    setError(null);
    startImport(async () => {
      const outcome = await applyImport(formData());
      if (outcome.ok) { setResult(outcome.data); setPreview(null); } else setError(outcome.error);
    });
  };

  const rowErrors = t.rowErrors as Record<string, string>;
  const toImport = preview ? preview.counts.create + preview.counts.update : 0;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-4 font-semibold">{t.step2}</h2>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); check(); }}>
          <Field label={t.file} help={t.fileHelp}>
            <input name="file" type="file" required
              accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              data-max={MAX_IMPORT_BYTES}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }}
              className={`${inputClass} file:me-3 file:rounded-lg file:border-0 file:bg-sand-100 file:px-3 file:py-1`} />
          </Field>
          {!school && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={update} onChange={(e) => { setUpdate(e.target.checked); setPreview(null); }} />
              {t.updateExisting}
            </label>
          )}
          <Button disabled={checking || importing || !file} className="self-start">{checking ? t.checking : t.check}</Button>
          <ErrorText t={t} error={error} />
        </form>
      </Card>

      {result && (
        <Card>
          <h2 className="mb-3 font-semibold">{t.step3}</h2>
          <p role="status" className="rounded-xl bg-success-100 px-3 py-2 text-sm font-medium text-success-700">
            {fill(t.done, { created: result.created, updated: result.updated, skipped: result.skipped })}
          </p>
          {result.failed.length > 0 && (
            <div className="mt-3 text-sm">
              <p className="mb-1 font-medium text-danger-700">{t.failed}</p>
              <ul className="list-disc ps-5">
                {result.failed.map((f) => <li key={f.line}>{t.line} {f.line} : {f.message}</li>)}
              </ul>
            </div>
          )}
        </Card>
      )}

      {preview && (
        <Card>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["create", "update", "skip", "error"] as const).map((a) => (
              <div key={a} className="rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
                <p className="text-xs text-ink-500">{t.counts[a]}</p>
                <p className="text-2xl font-bold tabular-nums">{preview.counts[a]}</p>
              </div>
            ))}
          </div>
          {school && preview.year && kind !== "teachers" && kind !== "subjects" && (
            <p className="mb-3 text-sm text-ink-500"><bdi>{school.year.replace("{year}", preview.year)}</bdi></p>
          )}
          {preview.unknown.length > 0 && (
            <p className="mb-3 text-sm text-ink-500">{fill(t.ignored, { columns: preview.unknown.join("، ") })}</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-start text-xs text-ink-500">
                <tr>
                  <th className="px-2 py-2 text-start font-medium">{t.line}</th>
                  <th className="px-2 py-2 text-start font-medium">{t.name}</th>
                  <th className="px-2 py-2 text-start font-medium">{t.status}</th>
                  <th className="px-2 py-2 text-start font-medium">{t.details}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.line} className="border-t border-sand-200 align-top">
                    <td className="px-2 py-2 tabular-nums">{row.line}</td>
                    <td className="px-2 py-2">{rowName(row.values).map((part, i) => <span key={i}>{i > 0 && " · "}<bdi>{part}</bdi></span>)}</td>
                    <td className="px-2 py-2"><Badge tone={tones[row.action]}>{t.actions[row.action]}</Badge></td>
                    <td className="px-2 py-2 text-ink-500">
                      {row.errors.length > 0
                        ? row.errors.map((code) => rowErrors[code] ?? code).join(" · ")
                        : row.match ? <bdi>{fill(t.existing, { name: row.match.name })}</bdi> : null}
                      {school && row.errors.length === 0 && row.notes?.map((n, i) => (
                        <span key={i} className="block"><bdi>{fill(school.notes[n.code] ?? n.code, { name: n.name })}</bdi></span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.total > preview.rows.length && (
            <p className="mt-2 text-xs text-ink-500">{fill(t.showing, { shown: preview.rows.length, total: preview.total })}</p>
          )}
          <div className="mt-5 border-t border-sand-200 pt-4">
            <h2 className="mb-2 font-semibold">{t.step3}</h2>
            {!preview.can_import ? (
              <p className="text-sm text-warning-700">{school ? school.noRights : kind === "employees" ? t.noRightsEmployees : t.noRights}</p>
            ) : toImport === 0 ? (
              <p className="text-sm text-ink-500">{t.nothingToImport}</p>
            ) : (
              <Button onClick={run} disabled={importing}>
                {importing ? t.importing : fill(t.importButton, { count: toImport })}
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
