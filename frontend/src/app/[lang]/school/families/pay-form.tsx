"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { recordPayment, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type Journal = { id: number; name: string; type: "cash" | "bank" };

/** What a family paid: settled on its oldest invoices first, one receipt per invoice. */
export function PayForm({ t, locale, family, balance, journals }: { t: Dictionary["school"]; locale: Locale; family: number; balance: number; journals: Journal[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(recordPayment, {});
  const v = state.values ?? {};
  const [method, setMethod] = useState(v.method ?? "cash");
  const choices = journals.filter((j) => (method === "cash" ? j.type === "cash" : j.type === "bank"));
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="family" value={family} />
      <Field label={t.pay.amount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={v.amount ?? (balance > 0 ? balance.toFixed(2) : "")} className={inputClass} /></Field>
      <Field label={t.pay.method}>
        <select name="method" value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
          {(["cash", "cheque", "transfer"] as const).map((m) => <option key={m} value={m}>{t.pay.methods[m]}</option>)}
        </select>
      </Field>
      {choices.length > 1 && (
        <Field label={t.pay.journal}>
          <select name="journal" defaultValue={v.journal ?? ""} className={inputClass}>
            {choices.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
        </Field>
      )}
      {method !== "cash" && <Field label={method === "cheque" ? t.pay.chequeNumber : t.pay.reference}><input name="reference" dir="ltr" maxLength={64} defaultValue={v.reference ?? ""} className={inputClass} /></Field>}
      <Field label={t.pay.date}><input name="date" type="date" dir="ltr" defaultValue={v.date ?? new Date().toISOString().slice(0, 10)} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button disabled={pending || balance <= 0}>{pending ? t.pay.working : t.pay.record}</Button>
      <p className="text-xs text-ink-500">{t.pay.help}</p>
    </form>
  );
}
