"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { coefficient, yearlyRate, type AssetMethod } from "@/lib/assets-query";
import { formatDate, formatMAD } from "@/lib/format";
import type { AssetCategory, AssetClosing } from "@/lib/assets";
import { bookDepreciation, createAsset, disposeAsset, updateAsset, type AssetActionState } from "./actions";

type T = Dictionary["assets"];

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

function RateHint({ t, years, method }: { t: T; years: number; method: AssetMethod }) {
  const rate = yearlyRate(years, method);
  if (rate === null) return null;
  const text = method === "degressive"
    ? t.rateDegressive.replace("{rate}", String(rate)).replace("{coef}", String(coefficient(years)))
    : t.rateLinear.replace("{rate}", String(rate));
  return <span>{text}</span>;
}

function MethodSelect({ t, method, setMethod, years, degressiveAllowed }: {
  t: T; method: AssetMethod; setMethod: (m: AssetMethod) => void; years: number; degressiveAllowed: boolean;
}) {
  const canDegressive = degressiveAllowed && coefficient(years) !== null;
  return (
    <Field label={t.method} help={degressiveAllowed ? undefined : t.noDegressive}>
      <select name="method" value={method} onChange={(e) => setMethod(e.target.value as AssetMethod)} className={inputClass}>
        <option value="linear">{t.methods.linear}</option>
        <option value="degressive" disabled={!canDegressive}>{t.methods.degressive}</option>
      </select>
    </Field>
  );
}

/** Booking the depreciation of every running asset up to a fiscal year end. */
export function BookForm({ t, locale, closings }: { t: T; locale: Locale; closings: AssetClosing[] }) {
  const [state, action, pending] = useActionState<AssetActionState, FormData>(bookDepreciation, {});
  const choices = closings.filter((c) => c.pending > 0);
  const [date, setDate] = useState(choices[0]?.date ?? "");
  const chosen = closings.find((c) => c.date === date);
  if (!choices.length) return <p className="text-sm text-ink-500">{t.nothingToBook}</p>;
  return (
    <form action={action} className="flex flex-col gap-2"
      onSubmit={(e) => { if (!window.confirm(t.bookConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.bookUpTo}>
          <select name="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} min-w-44`}>
            {choices.map((c) => <option key={c.date} value={c.date}>{formatDate(c.date, locale)}</option>)}
          </select>
        </Field>
        <Button disabled={pending}>{pending ? t.working : t.book}</Button>
      </div>
      {chosen && (
        <p className="text-xs text-ink-500">
          {t.bookSummary.replace("{count}", String(chosen.pending_count)).replace("{amount}", formatMAD(chosen.pending, locale))}
        </p>
      )}
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** An asset already in the books (opening balances): value, start, depreciation already booked. */
export function NewAssetForm({ t, locale, categories, defaultOpening }: {
  t: T; locale: Locale; categories: AssetCategory[]; defaultOpening: string;
}) {
  const [state, action, pending] = useActionState<AssetActionState, FormData>(createAsset, {});
  const v = state.values ?? {};
  const [category, setCategory] = useState(v.category ?? String(categories[0]?.id ?? ""));
  const cat = categories.find((c) => String(c.id) === category);
  const [years, setYears] = useState(v.years ?? String(categories[0]?.years ?? 5));
  const [method, setMethod] = useState<AssetMethod>((v.method as AssetMethod) ?? "linear");
  const [name, setName] = useState(v.name ?? "");
  const [acquisition, setAcquisition] = useState(v.acquisition ?? "");
  const [gross, setGross] = useState(v.gross ?? "");
  const [opening, setOpening] = useState(v.opening ?? defaultOpening);
  const [openingDep, setOpeningDep] = useState(v.openingDepreciation ?? "");
  const err = state.error;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.name} error={err === "name" ? t.errors.name : undefined}>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputClass} placeholder={t.namePlaceholder} />
        </Field>
        <Field label={t.category}>
          <select name="category" value={category} className={inputClass} onChange={(e) => {
            setCategory(e.target.value);
            const c = categories.find((x) => String(x.id) === e.target.value);
            if (c) { setYears(String(c.years)); if (!c.degressive_allowed) setMethod("linear"); }
          }}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={t.acquisitionDate} help={t.startHelp} error={err === "acquisition" ? t.errors.acquisition : undefined}>
          <input type="date" name="acquisition" value={acquisition} onChange={(e) => setAcquisition(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t.grossValue} help={cat?.passenger_car ? t.carHint : t.grossHelp} error={err === "gross" ? t.errors.gross : undefined}>
          <input name="gross" inputMode="decimal" dir="ltr" value={gross} onChange={(e) => setGross(e.target.value)} className={`${inputClass} tabular-nums`} />
        </Field>
        <Field label={t.years} error={err === "years" ? t.errors.years : undefined}>
          <input name="years" inputMode="numeric" dir="ltr" value={years} onChange={(e) => setYears(e.target.value)} className={`${inputClass} w-28 tabular-nums`} />
        </Field>
        <MethodSelect t={t} method={method} setMethod={setMethod} years={Number(years)} degressiveAllowed={Boolean(cat?.degressive_allowed)} />
        <Field label={t.openingDate} help={t.openingHelp} error={err === "opening" ? t.errors.opening : undefined}>
          <input type="date" name="opening" value={opening} onChange={(e) => setOpening(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t.openingDepreciation} error={err === "openingDepreciation" ? t.errors.openingDepreciation : undefined}>
          <input name="opening_depreciation" inputMode="decimal" dir="ltr" value={openingDep} onChange={(e) => setOpeningDep(e.target.value)}
            disabled={!opening} className={`${inputClass} tabular-nums`} />
        </Field>
      </div>
      <p className="text-xs text-ink-500"><RateHint t={t} years={Number(years)} method={method} /></p>
      {err && !["name", "acquisition", "gross", "years", "opening", "openingDepreciation"].includes(err) && <ErrorText t={t} error={err} />}
      <div><Button disabled={pending}>{pending ? t.working : t.create}</Button></div>
    </form>
  );
}

/** Useful life and method, while no depreciation is booked. */
export function EditScheduleForm({ t, locale, id, years: initialYears, method: initialMethod, degressiveAllowed }: {
  t: T; locale: Locale; id: number; years: number; method: AssetMethod; degressiveAllowed: boolean;
}) {
  const [state, action, pending] = useActionState<AssetActionState, FormData>(updateAsset, {});
  const [years, setYears] = useState(state.values?.years ?? String(initialYears));
  const [method, setMethod] = useState<AssetMethod>((state.values?.method as AssetMethod) ?? initialMethod);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.years}>
          <input name="years" inputMode="numeric" dir="ltr" value={years} onChange={(e) => setYears(e.target.value)} className={`${inputClass} w-24 tabular-nums`} />
        </Field>
        <MethodSelect t={t} method={method} setMethod={setMethod} years={Number(years)} degressiveAllowed={degressiveAllowed} />
        <Button variant="secondary" disabled={pending}>{pending ? t.working : t.recompute}</Button>
      </div>
      <p className="text-xs text-ink-500"><RateHint t={t} years={Number(years)} method={method} /></p>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** Sale (with a price) or scrapping (price 0). */
export function DisposeForm({ t, locale, id, today }: { t: T; locale: Locale; id: number; today: string }) {
  const [state, action, pending] = useActionState<AssetActionState, FormData>(disposeAsset, {});
  const [date, setDate] = useState(state.values?.date ?? today);
  const [price, setPrice] = useState(state.values?.price ?? "");
  return (
    <form action={action} className="flex flex-col gap-2"
      onSubmit={(e) => { if (!window.confirm(t.disposeConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t.disposalDate}>
          <input type="date" name="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t.salePrice} help={t.salePriceHelp}>
          <input name="price" inputMode="decimal" dir="ltr" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputClass} w-36 tabular-nums`} />
        </Field>
        <Button variant="secondary" disabled={pending}>{pending ? t.working : t.dispose}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
