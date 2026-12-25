"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import type { CashExpense, CashKind } from "@/lib/school";
import { cashAction, moveCash, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
const EXPENSES: CashExpense[] = ["office", "cleaning", "repairs", "transport", "phone", "reception", "other"];
const Hidden = ({ fields }: { fields: Record<string, string | number> }) => (
  <>{Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}</>
);

/** Money that leaves the drawer (small expense, deposit at the bank) or comes from the bank. */
export function MoveForm({ t, locale, date }: { t: T; locale: Locale; date: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(moveCash, {});
  const k = t.cash;
  const v = state.values ?? {};
  const [kind, setKind] = useState<CashKind>((v.kind as CashKind) || "expense");
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden fields={{ lang: locale, date }} />
      <Field label={k.moveKind}>
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as CashKind)} className={inputClass}>
          {(["expense", "deposit", "topup"] as const).map((x) => <option key={x} value={x}>{k.kinds[x]}</option>)}
        </select>
      </Field>
      {kind === "expense" && (
        <Field label={k.category}>
          <select name="category" key={v.category} defaultValue={v.category ?? "office"} className={inputClass}>
            {EXPENSES.map((x) => <option key={x} value={x}>{k.categories[x]}</option>)}
          </select>
        </Field>
      )}
      <Field label={k.amount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={v.amount ?? ""} className={inputClass} /></Field>
      <Field label={k.reasons[kind as "expense" | "deposit" | "topup"]}><input name="reason" required maxLength={120} defaultValue={v.reason ?? ""} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button disabled={pending}>{pending ? t.form.working : k.record}</Button>
    </form>
  );
}

/** The notes and coins counted, the difference with what should be there, and why. */
export function CountForm({ t, locale, date, expected, denominations, currency }: {
  t: T; locale: Locale; date: string; expected: number; denominations: string[]; currency: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(cashAction, {});
  const k = t.cash;
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(denominations.map((d) => [d, state.values?.[`n_${d}`] ?? ""])));
  const counted = denominations.reduce((sum, d) => sum + Math.round(Number(d) * 100) * (Number(counts[d]) || 0), 0) / 100;
  const difference = Math.round((counted - expected) * 100) / 100;
  const money = (n: number) => n < 0 ? <bdi dir="ltr">−{formatMoney(-n, currency, locale)}</bdi> : <bdi>{formatMoney(n, currency, locale)}</bdi>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden fields={{ lang: locale, date, action: "close", expected }} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {denominations.map((d) => (
          <label key={d} className="flex flex-col gap-1 text-xs text-ink-500">
            <bdi dir="ltr">{d}</bdi>
            <input name={`n_${d}`} inputMode="numeric" pattern="\d{0,6}" dir="ltr" value={counts[d]} onChange={(e) => setCounts({ ...counts, [d]: e.target.value })} className={inputClass} />
          </label>
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm" aria-live="polite">
        <div><dt className="text-ink-500">{k.expected}</dt><dd className="font-semibold tabular-nums">{money(expected)}</dd></div>
        <div><dt className="text-ink-500">{k.counted}</dt><dd className="font-semibold tabular-nums">{money(counted)}</dd></div>
        <div><dt className="text-ink-500">{k.difference}</dt><dd className={`font-semibold tabular-nums ${difference ? "text-danger-700" : "text-success-700"}`}>{money(difference)}</dd></div>
      </dl>
      {difference !== 0 && <Field label={k.explain}><input name="reason" required maxLength={200} defaultValue={state.values?.reason ?? ""} className={inputClass} /></Field>}
      <p className="text-xs text-ink-500">{k.closeHelp}</p>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.close}</Button>
    </form>
  );
}

export function ReopenForm({ t, locale, date, closing }: { t: T; locale: Locale; date: string; closing: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(cashAction, {});
  const k = t.cash;
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden fields={{ lang: locale, date, action: "reopen", id: closing }} />
      <Field label={k.reopenReason}><input name="reason" required maxLength={200} defaultValue={state.values?.reason ?? ""} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : k.reopen}</Button>
    </form>
  );
}

export function StartForm({ t, locale, date }: { t: T; locale: Locale; date: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(cashAction, {});
  const k = t.cash;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Hidden fields={{ lang: locale, date, action: "start" }} />
      <Field label={k.startAmount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={state.values?.amount ?? ""} className={inputClass} /></Field>
      <Button variant="secondary" disabled={pending}>{pending ? t.form.working : k.start}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function CancelButton({ t, locale, date, move }: { t: T; locale: Locale; date: string; move: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(cashAction, {});
  return (
    <form action={action}>
      <Hidden fields={{ lang: locale, date, action: "cancel", id: move }} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline">{t.cash.cancel}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
