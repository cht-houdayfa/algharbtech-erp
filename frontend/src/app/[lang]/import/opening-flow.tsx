"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Field, inputClass, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import type { OpeningAction, OpeningPart, OpeningPreview, OpeningResult } from "@/lib/import";
import { acceptedFile } from "@/lib/import-template";
import { applyOpening, previewOpening } from "./opening-actions";

type T = Dictionary["import"];
const tones: Record<OpeningAction, Tone> = { line: "success", detail: "brand", skip: "neutral", create: "warning", error: "danger" };
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);
const fileClass = `${inputClass} file:me-3 file:rounded-lg file:border-0 file:bg-sand-100 file:px-3 file:py-1`;
const ACCEPT = ".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function defaultStart() {
  return `${new Date().getFullYear()}-01-01`;
}

function ErrorText({ t, error }: { t: T; error: string | null }) {
  if (!error) return null;
  const known = { ...t.errors, ...t.opening.errors } as Record<string, string>;
  const text = error.startsWith("generic:") ? `${t.errors.generic} ${error.slice(8)}` : known[error] ?? `${t.errors.generic} ${error}`;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{text}</p>;
}

function PartTable({ t, locale, part, kind }: { t: T; locale: Locale; part: OpeningPart; kind: "balances" | "items" }) {
  if (!part) return null;
  const o = t.opening;
  const errors = o.rowErrors as Record<string, string>;
  const amount = (v: Record<string, string | number | null>) =>
    kind === "balances" ? Number(v.debit || 0) - Number(v.credit || 0) : Number(v.amount || 0) * (v.role === "supplier" ? -1 : 1);
  return (
    <div className="mt-5">
      <h3 className="mb-2 font-semibold">{kind === "balances" ? o.balancesTitle : o.itemsTitle}</h3>
      {part.unknown.length > 0 && <p className="mb-2 text-sm text-ink-500">{fill(t.ignored, { columns: part.unknown.join("، ") })}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr>
              <th className="px-2 py-2 text-start font-medium">{t.line}</th>
              <th className="px-2 py-2 text-start font-medium">{kind === "balances" ? o.account : t.name}</th>
              <th className="px-2 py-2 text-end font-medium">{o.amount}</th>
              <th className="px-2 py-2 text-start font-medium">{t.status}</th>
              <th className="px-2 py-2 text-start font-medium">{t.details}</th>
            </tr>
          </thead>
          <tbody>
            {part.rows.map((row) => (
              <tr key={row.line} className="border-t border-sand-200 align-top">
                <td className="px-2 py-2 tabular-nums">{row.line}</td>
                <td className="px-2 py-2">
                  {kind === "balances"
                    ? <bdi>{row.account ? `${row.account.code} ${row.account.name}` : `${row.values.code ?? ""} ${row.values.label ?? ""}`}</bdi>
                    : <bdi>{`${row.partner?.name ?? row.values.partner ?? row.values.ice ?? "—"}${row.values.ref ? ` · ${row.values.ref}` : ""}`}</bdi>}
                </td>
                <td className="px-2 py-2 text-end tabular-nums"><bdi>{formatMAD(amount(row.values), locale)}</bdi></td>
                <td className="px-2 py-2"><Badge tone={tones[row.action]}>{o.actions[row.action]}</Badge></td>
                <td className="px-2 py-2 text-ink-500">{row.errors.map((code) => errors[code] ?? code).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(part.total ?? 0) > part.rows.length && (
        <p className="mt-2 text-xs text-ink-500">{fill(t.showing, { shown: part.rows.length, total: part.total ?? 0 })}</p>
      )}
    </div>
  );
}

export function OpeningFlow({ t, locale }: { t: T; locale: Locale }) {
  const o = t.opening;
  const [start, setStart] = useState(defaultStart);
  const [balances, setBalances] = useState<File | null>(null);
  const [items, setItems] = useState<File | null>(null);
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  const [result, setResult] = useState<OpeningResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [recording, startRecord] = useTransition();

  const formData = () => {
    const form = new FormData();
    form.set("lang", locale);
    form.set("start", start);
    if (balances) form.set("balances", balances);
    if (items) form.set("items", items);
    return form;
  };
  const reset = () => { setPreview(null); setResult(null); setError(null); };
  const check = () => {
    if (!balances && !items) return setError("no_file");
    if ([balances, items].some((f) => f && !acceptedFile(f.name, f.size))) return setError("file");
    reset();
    startCheck(async () => {
      const outcome = await previewOpening(formData());
      if (outcome.ok) setPreview(outcome.data); else setError(outcome.error);
    });
  };
  const record = () => {
    setError(null);
    startRecord(async () => {
      const outcome = await applyOpening(formData());
      if (outcome.ok) { setResult(outcome.data); setPreview(null); } else setError(outcome.error);
    });
  };

  const s = preview?.summary;
  const blocked = s ? s.errors > 0 || s.checks.length > 0 || s.locked : true;
  const money = (n: number) => formatMAD(n, locale);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-4 font-semibold">{o.step2}</h2>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); check(); }}>
          <Field label={o.startDate} help={o.startHelp}>
            <input type="date" name="start" required value={start} className={`${inputClass} max-w-xs`}
              onChange={(e) => { setStart(e.target.value); setPreview(null); }} />
          </Field>
          <Field label={o.balancesFile} help={o.balancesHelp}>
            <input type="file" name="balances" accept={ACCEPT} className={fileClass}
              onChange={(e) => { setBalances(e.target.files?.[0] ?? null); reset(); }} />
          </Field>
          <Field label={o.itemsFile} help={o.itemsHelp}>
            <input type="file" name="items" accept={ACCEPT} className={fileClass}
              onChange={(e) => { setItems(e.target.files?.[0] ?? null); reset(); }} />
          </Field>
          <Button disabled={checking || recording || (!balances && !items)} className="self-start">
            {checking ? t.checking : t.check}
          </Button>
          <ErrorText t={t} error={error} />
        </form>
      </Card>

      {result && (
        <Card>
          <h2 className="mb-3 font-semibold">{t.step3}</h2>
          <p role="status" className="rounded-xl bg-success-100 px-3 py-2 text-sm font-medium text-success-700">
            {fill(o.done, { name: result.name, date: formatDate(result.date, locale), lines: result.lines, debit: money(result.debit + Math.max(-result.difference, 0)) })}
          </p>
        </Card>
      )}

      {preview && s && (
        <Card>
          <p className="mb-3 text-sm font-medium">{fill(o.entryDate, { date: formatDate(s.date, locale) })}</p>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([["debit", s.debit], ["credit", s.credit], ["difference", s.difference]] as const).map(([key, value]) => (
              <div key={key} className="rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
                <p className="text-xs text-ink-500">{o[key]}</p>
                <p className="text-xl font-bold tabular-nums"><bdi>{money(value)}</bdi></p>
              </div>
            ))}
          </div>
          <p className="mb-2 text-sm text-ink-700">
            {s.difference ? fill(o.differenceNote, { amount: money(Math.abs(s.difference)), account: s.balancing_account }) : o.balanced}
          </p>
          {s.checks.map((c) => (
            <p key={c.kind} role="alert" className="mb-2 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">
              {fill(o.mismatch, { kind: o.kinds[c.kind], balance: money(Math.abs(c.balance)), detail: money(Math.abs(c.detail)) })}
            </p>
          ))}
          {s.existing && (
            <p className={`mb-2 rounded-xl px-3 py-2 text-sm ${s.locked ? "bg-danger-100 text-danger-700" : "bg-warning-100 text-warning-700"}`}>
              {fill(s.locked ? o.locked : o.replaces, { name: s.existing })}
            </p>
          )}
          <PartTable t={t} locale={locale} part={preview.balances} kind="balances" />
          <PartTable t={t} locale={locale} part={preview.items} kind="items" />
          <div className="mt-5 border-t border-sand-200 pt-4">
            <h2 className="mb-2 font-semibold">{t.step3}</h2>
            {!s.can_import ? (
              <p className="text-sm text-warning-700">{o.noRights}</p>
            ) : blocked ? (
              <p className="text-sm text-ink-500">{o.fixFirst}</p>
            ) : (
              <Button onClick={record} disabled={recording}>{recording ? o.recording : o.record}</Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
