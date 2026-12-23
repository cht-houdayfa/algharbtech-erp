"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import type { Promised } from "@/lib/school";
import { promiseAction, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

const TONES = { pending: "warning", kept: "success", broken: "danger", replaced: "neutral", cancelled: "neutral" } as const;

/** What a late family promised to pay: the form to record a promise, and the family's promises. */
export function Promises({ t, locale, family, overdue, currency, rows }: {
  t: Dictionary["school"]; locale: Locale; family: number; overdue: number; currency: string; rows: Promised[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(promiseAction, {});
  const k = t.promise;
  const money = (n: number) => <bdi>{formatMoney(n, currency, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const open = rows.find((r) => r.status !== "cancelled");
  const hidden = (
    <>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="family" value={family} />
    </>
  );
  return (
    <div className="flex flex-col gap-3">
      <ErrorNote t={t} error={state.error} />
      {overdue > 0 && (
        <form action={action} key={JSON.stringify(state.values ?? rows.length)} className="flex flex-col gap-2">
          {hidden}
          <Field label={k.date}><input name="date" type="date" required min={today} dir="ltr" defaultValue={state.values?.date} className={inputClass} /></Field>
          <Field label={k.amount} help={k.amountHelp}><input name="amount" inputMode="decimal" dir="ltr" placeholder={String(overdue)} defaultValue={state.values?.amount} className={inputClass} /></Field>
          <Field label={k.note}><input name="note" maxLength={200} defaultValue={state.values?.note} className={inputClass} /></Field>
          <Button variant="secondary" disabled={pending}>{pending ? t.form.working : k.save}</Button>
        </form>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-sand-100 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="py-2">
              <div className="flex items-center justify-between gap-2">
                <span><bdi>{formatDate(r.date, locale)}</bdi> · <span className="tabular-nums">{money(r.amount)}</span></span>
                <Badge tone={TONES[r.status]}>{k.status[r.status]}</Badge>
              </div>
              <p className="text-xs text-ink-500">{r.by}{r.note && <> · {r.note}</>}{r.received > 0 && r.status !== "cancelled" && <> · {k.received} {money(r.received)}</>}</p>
              {r.id === open?.id && (r.status === "pending" || r.status === "broken") && (
                <form action={action}>
                  {hidden}
                  <input type="hidden" name="cancel" value={r.id} />
                  <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline">{k.cancel}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
