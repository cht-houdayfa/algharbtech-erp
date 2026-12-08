"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import {
  exportReturn, fileReturn, prepareReturn, recomputeReturn, reopenReturn, saveCorrections, type VatState,
} from "./actions";

type T = Dictionary["vat"];
type Action = (prev: VatState, form: FormData) => Promise<VatState>;
const ACTIONS: Record<string, Action> = { recompute: recomputeReturn, export: exportReturn, file: fileReturn, reopen: reopenReturn };

export function ErrorText({ t, error }: { t: T; error?: string }) {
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

export function PrepareForm({ t, locale, quarterly, periods, selected, label }: {
  t: T; locale: Locale; quarterly: boolean; periods: { key: string; label: string }[]; selected: string; label: string;
}) {
  const [state, action, pending] = useActionState<VatState, FormData>(prepareReturn, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="quarterly" value={quarterly ? "1" : "0"} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.period}>
          <select name="period" defaultValue={selected} className={`${inputClass} min-w-48 capitalize`}>
            {periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </Field>
        <Button disabled={pending}>{pending ? t.working : label}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function ReturnButton({ t, locale, id, kind, label, variant = "primary", confirm }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; label: string; variant?: "primary" | "secondary"; confirm?: string;
}) {
  const [state, action, pending] = useActionState<VatState, FormData>(ACTIONS[kind], {});
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function CorrectionsForm({ t, locale, id, previousCredit, prorata }: { t: T; locale: Locale; id: number; previousCredit: number; prorata: number }) {
  const [state, action, pending] = useActionState<VatState, FormData>(saveCorrections, {});
  const invalid = new Set(state.invalid ?? []);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Field label={t.previousCredit} help={t.previousCreditHelp} error={invalid.has("previous_credit") ? t.invalidValue : undefined}>
        <input name="previous_credit" inputMode="decimal" dir="ltr" defaultValue={state.values?.previous_credit ?? String(previousCredit)}
          aria-invalid={invalid.has("previous_credit")} className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label={t.prorata} help={t.prorataHelp} error={invalid.has("prorata") ? t.invalidValue : undefined}>
        <input name="prorata" inputMode="numeric" dir="ltr" defaultValue={state.values?.prorata ?? String(prorata)}
          aria-invalid={invalid.has("prorata")} className={`${inputClass} tabular-nums`} />
      </Field>
      <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button variant="secondary" disabled={pending}>{pending ? t.working : t.saveCorrections}</Button></div>
    </form>
  );
}
