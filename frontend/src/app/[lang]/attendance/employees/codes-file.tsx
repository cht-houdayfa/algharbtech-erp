"use client";

import { useState, useTransition } from "react";
import { Button, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { EmployeeFilters } from "@/lib/employee-query";
import { codesImport, codesTemplate, type CodesSummary } from "./actions";
import { download } from "./table";

/** Device numbers from Excel: download the list, fill the number column, check, then record. */
export function CodesFile({ t, locale, filters }: { t: Dictionary["attendance"]; locale: Locale; filters: EmployeeFilters }) {
  const c = t.codesFile;
  const errors = c.errors as Record<string, string>;
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<CodesSummary & { committed?: boolean }>();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const send = (commit: boolean) => {
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    data.set("commit", commit ? "1" : "0");
    start(async () => {
      const res = await codesImport(locale, data);
      setError(res.error ?? "");
      setSummary(res.data && { ...res.data, committed: commit && res.data.ok });
    });
  };
  const template = () => start(async () => {
    const res = await codesTemplate(locale, filters);
    setError(res.error ?? "");
    if (res.data) {
      download(res.data.filename, Uint8Array.from(atob(res.data.content), (ch) => ch.charCodeAt(0)),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    }
  });

  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-semibold">{c.title}</summary>
        <div className="mt-3 flex flex-col gap-3 text-sm">
          <p className="text-ink-500">{c.help}</p>
          <Button type="button" variant="secondary" className="self-start" disabled={pending} onClick={template}>{c.template}</Button>
          <div className="flex flex-wrap items-center gap-3">
            <input type="file" accept=".xlsx,.csv" aria-label={c.file} onChange={(ev) => { setFile(ev.target.files?.[0] ?? null); setSummary(undefined); }} />
            <Button type="button" variant="secondary" disabled={pending || !file} onClick={() => send(false)}>{pending ? t.working : t.import.check}</Button>
          </div>
          {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-danger-700">{error}</p>}
          {summary && !summary.ok && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-danger-700">{errors[summary.error ?? ""] ?? errors.file_unreadable}</p>}
          {summary?.ok && (
            <div className="flex flex-col gap-2 rounded-xl bg-sand-100 p-4">
              <p role="status" className={`font-semibold ${summary.committed ? "text-success-700" : ""}`}>
                {(summary.committed ? c.done : c.found).replace("{n}", String(summary.change_count)).replace("{same}", String(summary.unchanged))}
              </p>
              {!summary.committed && !!summary.changes?.length && (
                <ul className="max-h-56 overflow-y-auto">
                  {summary.changes.map((x) => <li key={x.id}><bdi>{x.name}</bdi>: <bdi dir="ltr">{x.old || "—"} → {x.new}</bdi></li>)}
                </ul>
              )}
              {!!summary.error_count && (
                <div className="text-warning-700">
                  <p className="font-semibold">{c.badLines.replace("{n}", String(summary.error_count))}</p>
                  <ul className="max-h-40 overflow-y-auto">
                    {summary.errors?.map((x) => <li key={x.line}>{c.line.replace("{line}", String(x.line))}: {errors[x.error] ?? x.error}</li>)}
                  </ul>
                </div>
              )}
              {!summary.committed && !!summary.change_count && <Button type="button" className="self-start" disabled={pending} onClick={() => send(true)}>{pending ? t.working : c.record}</Button>}
            </div>
          )}
        </div>
      </details>
    </Card>
  );
}
