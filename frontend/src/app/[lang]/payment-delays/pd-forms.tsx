"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { filePd, preparePd, recomputePd, reopenPd, setDisputed, setPolicyRate, type PdActionState } from "./actions";

type T = Dictionary["paymentDelays"];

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

export function PrepareForm({ t, locale, quarters, label }: {
  t: T; locale: Locale; quarters: { value: string; label: string }[]; label: string;
}) {
  const [state, action, pending] = useActionState<PdActionState, FormData>(preparePd, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.quarter}>
          <select name="quarter" defaultValue={quarters[0]?.value} className={`${inputClass} min-w-56`}>
            {quarters.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
          </select>
        </Field>
        <Button disabled={pending}>{pending ? t.working : label}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** Bank Al-Maghrib policy rate, rate of the first month of delay. Controlled, so a typed value survives an error. */
export function RateForm({ t, locale, rate }: { t: T; locale: Locale; rate: number }) {
  const [state, action, pending] = useActionState<PdActionState, FormData>(setPolicyRate, {});
  const [value, setValue] = useState(String(rate));
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.policyRate} help={t.policyRateHelp}>
          <input name="rate" inputMode="decimal" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)}
            aria-invalid={state.error === "rate"} className={`${inputClass} w-28 tabular-nums`} />
        </Field>
        <Button variant="secondary" disabled={pending}>{pending ? t.working : t.saveRate}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

const ACTIONS = { recompute: recomputePd, reopen: reopenPd };

export function PdButton({ t, locale, id, kind, label, variant = "primary", confirm }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; label: string; variant?: "primary" | "secondary"; confirm?: string;
}) {
  const [state, action, pending] = useActionState<PdActionState, FormData>(ACTIONS[kind], {});
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function DisputeButton({ t, locale, id, lineId, disputed }: { t: T; locale: Locale; id: number; lineId: number; disputed: boolean }) {
  const [state, action, pending] = useActionState<PdActionState, FormData>(setDisputed, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="line_id" value={lineId} />
      <input type="hidden" name="disputed" value={disputed ? "0" : "1"} />
      <button disabled={pending} className="whitespace-nowrap text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">
        {pending ? t.working : disputed ? t.undispute : t.dispute}
      </button>
      {state.error && <span role="alert" className="block text-xs text-danger-700">{(t.errors as Record<string, string>)[state.error] ?? state.error}</span>}
    </form>
  );
}

export function FileForm({ t, locale, id, today }: { t: T; locale: Locale; id: number; today: string }) {
  const [state, action, pending] = useActionState<PdActionState, FormData>(filePd, {});
  const [day, setDay] = useState(today);
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (!window.confirm(t.fileConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.filedOn}>
          <input type="date" name="filed_date" value={day} max={today} onChange={(e) => setDay(e.target.value)} dir="ltr"
            aria-invalid={state.error === "filedDate"} className={inputClass} />
        </Field>
        <Button disabled={pending}>{pending ? t.working : t.markFiled}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
