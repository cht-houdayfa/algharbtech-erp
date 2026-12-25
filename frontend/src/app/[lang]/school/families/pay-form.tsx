"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Owed } from "@/lib/school";
import { recordPayment, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";
import { SplitFields } from "./split-fields";

type Journal = { id: number; name: string; type: "cash" | "bank" };

/** What a family paid: settled on its oldest invoices first, or split by pupil and fee as the family asks. */
export function PayForm({ t, locale, family, balance, journals, owed = [] }: { t: Dictionary["school"]; locale: Locale; family: number; balance: number; journals: Journal[]; owed?: Owed[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(recordPayment, {});
  const v = state.values ?? {};
  const [method, setMethod] = useState(v.method ?? "cash");
  const [split, setSplit] = useState(v.split === "1");
  const [total, setTotal] = useState(() => Object.entries(v).filter(([k]) => k.startsWith("s_")).reduce((sum, [, x]) => sum + (Number(String(x).replace(",", ".")) || 0), 0));
  // Cash always goes to the school's register; only cheques and transfers choose a bank.
  const choices = method === "cash" ? [] : journals.filter((j) => j.type === "bank");
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="family" value={family} />
      {owed.length > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="split" value="1" checked={split} onChange={(e) => setSplit(e.target.checked)} className="size-4 accent-brand-600" />
          {t.pay.splitToggle}
        </label>
      )}
      {split ? (
        <SplitFields t={t} locale={locale} owed={owed} values={v} onTotal={setTotal} />
      ) : (
        <Field label={t.pay.amount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={v.amount ?? (balance > 0 ? balance.toFixed(2) : "")} className={inputClass} /></Field>
      )}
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
      <Button disabled={pending || balance <= 0 || (split && total <= 0)}>{pending ? t.pay.working : t.pay.record}</Button>
      <p className="text-xs text-ink-500">{split ? t.pay.splitReceipt : t.pay.help}</p>
    </form>
  );
}
