"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { IMPORT_VAT_RATES, importVat, parseAmount } from "@/lib/customs-query";
import { formatMoney } from "@/lib/format";
import { billPurchaseOrder, clearCustoms, confirmPurchaseOrder, receivePurchaseOrder, type ActionState, type CustomsState } from "./actions";

type T = Dictionary["po"];

const ACTIONS = { confirm: confirmPurchaseOrder, receive: receivePurchaseOrder };

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="max-w-xs text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function PoAction({ t, locale, id, kind, variant }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; variant?: "primary" | "secondary";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(ACTIONS[kind], {});
  const label = {
    confirm: pending ? t.confirming : t.confirm,
    receive: pending ? t.receiving : t.receive,
  }[kind];
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** The supplier's invoice number and date go on the bill: the VAT deduction statement lists both. */
export function BillForm({ t, locale, id, today }: { t: T; locale: Locale; id: number; today: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(billPurchaseOrder, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Field label={t.billRef}><input name="ref" maxLength={64} className={inputClass} dir="ltr" /></Field>
      <Field label={t.billDate}><input name="date" type="date" className={inputClass} defaultValue={today} /></Field>
      <p className="text-xs text-ink-500">{t.billHint}</p>
      <Button disabled={pending}>{pending ? t.creatingBill : t.createBill}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** Customs clearance (DUM) of the received goods. Controlled, so typed values survive an error. */
export function CustomsForm({ t, locale, id, today, suggested }: {
  t: T; locale: Locale; id: number; today: string; suggested: number;
}) {
  const c = t.customs;
  const [state, action, pending] = useActionState<CustomsState, FormData>(clearCustoms, {});
  const v = state.values;
  const [dum, setDum] = useState(v?.dum ?? "");
  const [date, setDate] = useState(v?.date ?? today);
  const [value, setValue] = useState(v?.value ?? (suggested ? suggested.toFixed(2) : ""));
  const [duty, setDuty] = useState(v?.duty ?? "");
  const [fees, setFees] = useState(v?.fees ?? "");
  const [vat, setVat] = useState(v?.vat ?? "20");
  const vatAmount = importVat(parseAmount(value) ?? 0, parseAmount(duty) ?? 0, Number(vat));
  const invalid = (k: string) => state.error === `customs_${k}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <p className="text-xs text-ink-500">{c.hint}</p>
      <Field label={c.dum}>
        <input name="dum" maxLength={32} required dir="ltr" value={dum} onChange={(e) => setDum(e.target.value)} aria-invalid={invalid("dum")} className={inputClass} />
      </Field>
      <Field label={c.date}>
        <input name="date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={invalid("date")} className={inputClass} />
      </Field>
      <Field label={c.value}>
        <input name="value" inputMode="decimal" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={invalid("value")} className={`${inputClass} tabular-nums`} />
      </Field>
      {suggested > 0 && <p className="-mt-2 text-xs text-ink-500">{c.valueHint}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.duty}>
          <input name="duty" inputMode="decimal" dir="ltr" value={duty} onChange={(e) => setDuty(e.target.value)} aria-invalid={invalid("duty")} className={`${inputClass} tabular-nums`} />
        </Field>
        <Field label={c.fees}>
          <input name="fees" inputMode="decimal" dir="ltr" value={fees} onChange={(e) => setFees(e.target.value)} aria-invalid={invalid("fees")} className={`${inputClass} tabular-nums`} />
        </Field>
      </div>
      <Field label={c.vat}>
        <select name="vat" value={vat} onChange={(e) => setVat(e.target.value)} className={inputClass}>
          {IMPORT_VAT_RATES.map((r) => <option key={r} value={r}>{r ? `${r}%` : c.exempt}</option>)}
        </select>
      </Field>
      {Number(vat) > 0 && <p className="text-xs text-ink-500">{c.vatAmount.replace("{amount}", formatMoney(vatAmount, "MAD", locale))}</p>}
      <Button disabled={pending}>{pending ? c.recording : c.record}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
