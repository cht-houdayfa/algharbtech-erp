"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { activateCurrency, fetchRates, saveKey, setRate, type FxState } from "./actions";

type T = Dictionary["fx"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const params = useSearchParams();
  const done = params.get("done");
  const texts = t.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  const failed = done === "fetchFailed";
  return (
    <p role="status" className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium ${failed ? "bg-warning-100 text-warning-700" : "bg-success-100 text-success-700"}`}>
      {texts[done].replace("{code}", params.get("code") ?? "")}
    </p>
  );
}

/** Rate typed by hand for one currency. Controlled, so typed values survive an error. */
export function RateForm({ t, locale, code, today, current }: { t: T; locale: Locale; code: string; today: string; current?: string }) {
  const [state, action, pending] = useActionState<FxState, FormData>(setRate, {});
  const [rate, setRateValue] = useState(state.values?.rate ?? "");
  const [day, setDay] = useState(state.values?.day ?? "");
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="code" value={code} />
      <div className="flex flex-wrap items-center gap-1.5">
        <input name="rate" inputMode="decimal" dir="ltr" aria-label={t.rateFor.replace("{code}", code)} placeholder={current ?? t.ratePlaceholder}
          value={rate} onChange={(e) => setRateValue(e.target.value)} aria-invalid={state.error === "rate"} className={`${inputClass} w-28 py-1.5 tabular-nums`} />
        <input type="date" name="day" dir="ltr" aria-label={t.rateDay} max={today} value={day}
          onChange={(e) => setDay(e.target.value)} aria-invalid={state.error === "day"} className={`${inputClass} w-40 py-1.5`} />
        <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">
          {pending ? t.working : t.saveRate}
        </button>
      </div>
      {state.error && <span role="alert" className="text-xs text-danger-700">{(t.errors as Record<string, string>)[state.error] ?? state.error}</span>}
    </form>
  );
}

export function ActivateForm({ t, locale, available }: { t: T; locale: Locale; available: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState<FxState, FormData>(activateCurrency, {});
  const [code, setCode] = useState(available[0]?.code ?? "");
  if (!available.length) return null;
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.addCurrency}>
          <select name="code" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass}>
            {available.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </select>
        </Field>
        <Button variant="secondary" disabled={pending}>{pending ? t.working : t.activate}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function DeactivateButton({ t, locale, code }: { t: T; locale: Locale; code: string }) {
  const [state, action, pending] = useActionState<FxState, FormData>(activateCurrency, {});
  return (
    <form action={action} onSubmit={(e) => { if (!window.confirm(t.deactivateConfirm.replace("{code}", code))) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="active" value="0" />
      <button disabled={pending} className="text-xs text-ink-500 hover:text-danger-700 hover:underline disabled:opacity-50">{t.deactivate}</button>
      {state.error && <span role="alert" className="block max-w-48 text-xs text-danger-700">{(t.errors as Record<string, string>)[state.error] ?? state.error}</span>}
    </form>
  );
}

export function FetchButton({ t, locale }: { t: T; locale: Locale }) {
  const [state, action, pending] = useActionState<FxState, FormData>(fetchRates, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div><Button disabled={pending}>{pending ? t.fetching : t.fetchNow}</Button></div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function KeyForm({ t, locale, configured }: { t: T; locale: Locale; configured: boolean }) {
  const [state, action, pending] = useActionState<FxState, FormData>(saveKey, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.apiKey}>
        <input name="api_key" type="password" autoComplete="off" dir="ltr" maxLength={200}
          placeholder={configured ? t.apiKeyKept : t.apiKeyPlaceholder} className={inputClass} />
      </Field>
      <p className="text-xs text-ink-500">{t.apiKeyHelp}</p>
      <ErrorText t={t} error={state.error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={pending}>{pending ? t.working : t.saveKey}</Button>
        {configured && <Button variant="ghost" name="clear" value="1" disabled={pending}>{t.clearKey}</Button>}
      </div>
    </form>
  );
}
