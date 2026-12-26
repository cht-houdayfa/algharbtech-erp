"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { IsCategory } from "@/lib/corporate-tax-query";
import { postIs, prepareIs, resetIs, saveIs, type IsState } from "./actions";

type T = Dictionary["corporateTax"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const done = useSearchParams().get("done");
  const texts = t.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  return <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{texts[done]}</p>;
}

export function PrepareForm({ t, locale, closings, selected, label, variant = "primary" }: {
  t: T; locale: Locale; closings: { value: string; label: string }[]; selected: string; label: string; variant?: "primary" | "secondary";
}) {
  const [state, action, pending] = useActionState<IsState, FormData>(prepareIs, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        {closings.length > 1 ? (
          <Field label={t.fiscalYear}>
            <select name="date_to" defaultValue={selected} className={`${inputClass} min-w-56`}>
              {closings.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
        ) : <input type="hidden" name="date_to" value={selected} />}
        <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

const ACTIONS = { post: postIs, reset: resetIs };

export function IsButton({ t, locale, id, kind, label, variant = "primary", confirm }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; label: string; variant?: "primary" | "secondary"; confirm?: string;
}) {
  const [state, action, pending] = useActionState<IsState, FormData>(ACTIONS[kind], {});
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

type Row = { kind: "add" | "deduct"; name: string; amount: string };
const amountText = (n: number) => (n ? String(n) : "");

/** Options, add-backs and deductions, typed amounts. Controlled, so typed values survive an error. */
export function SettingsForm({ t, locale, id, initial }: {
  t: T; locale: Locale; id: number;
  initial: { category: IsCategory; cm_reduced: boolean; cm_exempt: boolean; losses_carried: number; instalments_paid: number;
    adjustments: { kind: "add" | "deduct"; name: string; amount: number }[] };
}) {
  const [state, action, pending] = useActionState<IsState, FormData>(saveIs, {});
  const [category, setCategory] = useState<IsCategory>(initial.category);
  const [cmReduced, setCmReduced] = useState(initial.cm_reduced);
  const [cmExempt, setCmExempt] = useState(initial.cm_exempt);
  const [losses, setLosses] = useState(amountText(initial.losses_carried));
  const [instalments, setInstalments] = useState(amountText(initial.instalments_paid));
  const [rows, setRows] = useState<Row[]>(initial.adjustments.map((a) => ({ kind: a.kind, name: a.name, amount: String(a.amount) })));
  const invalid = new Set(state.invalid ?? []);
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="adjustments" value={JSON.stringify(rows)} />

      <div>
        <h3 className="mb-2 text-sm font-semibold">{t.adjustmentsTitle}</h3>
        <p className="mb-3 text-xs text-ink-500">{t.adjustmentsHelp}</p>
        <div className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[8.5rem_minmax(10rem,1fr)_9rem_auto] items-center gap-2">
              <select aria-label={t.direction} value={r.kind} onChange={(e) => update(i, { kind: e.target.value as Row["kind"] })} className={`${inputClass} py-1.5`}>
                <option value="add">{t.add}</option>
                <option value="deduct">{t.deduct}</option>
              </select>
              <input aria-label={t.description} placeholder={t.description} value={r.name} onChange={(e) => update(i, { name: e.target.value })}
                aria-invalid={invalid.has(`adjustment-${i}`)} className={`${inputClass} order-first col-span-full py-1.5 sm:order-none sm:col-span-1`} />
              <input aria-label={t.amount} placeholder="0,00" inputMode="decimal" dir="ltr" value={r.amount} onChange={(e) => update(i, { amount: e.target.value })}
                aria-invalid={invalid.has(`adjustment-${i}`)} className={`${inputClass} py-1.5 tabular-nums`} />
              <button type="button" onClick={() => setRows(rows.filter((_r, j) => j !== i))}
                className="rounded-lg px-2 py-1 text-sm text-danger-700 hover:bg-danger-100" aria-label={t.remove}>×</button>
            </div>
          ))}
          <button type="button" onClick={() => setRows([...rows, { kind: "add", name: "", amount: "" }])}
            className="self-start text-sm font-semibold text-brand-700 hover:underline">{t.addRow}</button>
          {[...invalid].some((k) => k.startsWith("adjustment")) && <p className="text-xs text-danger-700">{t.adjustmentInvalid}</p>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.category}>
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value as IsCategory)} className={inputClass}>
            <option value="standard">{t.categories.standard}</option>
            <option value="financial">{t.categories.financial}</option>
          </select>
        </Field>
        <Field label={t.lossesCarried} help={t.lossesHelp} error={invalid.has("losses_carried") ? t.invalidValue : undefined}>
          <input name="losses_carried" inputMode="decimal" dir="ltr" value={losses} onChange={(e) => setLosses(e.target.value)}
            aria-invalid={invalid.has("losses_carried")} className={`${inputClass} tabular-nums`} />
        </Field>
        <Field label={t.instalmentsPaid} help={t.instalmentsHelp} error={invalid.has("instalments_paid") ? t.invalidValue : undefined}>
          <input name="instalments_paid" inputMode="decimal" dir="ltr" value={instalments} onChange={(e) => setInstalments(e.target.value)}
            aria-invalid={invalid.has("instalments_paid")} className={`${inputClass} tabular-nums`} />
        </Field>
        <div className="flex flex-col gap-2 pt-6 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" name="cm_reduced" checked={cmReduced} onChange={(e) => setCmReduced(e.target.checked)} className="mt-1" />
            <span>{t.cmReduced}<span className="block text-xs text-ink-500">{t.cmReducedHelp}</span></span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="cm_exempt" checked={cmExempt} onChange={(e) => setCmExempt(e.target.checked)} className="mt-1" />
            <span>{t.cmExempt}<span className="block text-xs text-ink-500">{t.cmExemptHelp}</span></span>
          </label>
        </div>
      </div>
      <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? t.working : t.saveCompute}</Button></div>
    </form>
  );
}
