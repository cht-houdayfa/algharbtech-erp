"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { MoveKind } from "@/lib/invoice-query";
import { formatMoney } from "@/lib/format";
import type { Journal } from "@/lib/invoices";
import { recordPayment, validateInvoice, type ActionState } from "./actions";

type T = Dictionary["invoices"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function ValidateButton({ t, locale, id, kind }: { t: T; locale: Locale; id: number; kind: MoveKind }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(validateInvoice, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <Button disabled={pending}>{pending ? t.validating : t.validate}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function PaymentForm({ t, locale, id, kind, residual, currency = "MAD", rate = null, today, journals }: {
  t: T; locale: Locale; id: number; kind: MoveKind; residual: number; currency?: string;
  /** Dirhams for one unit of a foreign-currency document, at today's rate: offers payment in MAD. */
  rate?: number | null; today: string; journals: Journal[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recordPayment, {});
  const inMad = currency !== "MAD" && Boolean(rate);
  const expectedMad = rate ? Math.round(residual * rate * 100) / 100 : 0;
  const [paidIn, setPaidIn] = useState(currency);
  const [amount, setAmount] = useState(residual.toFixed(2));
  const [settle, setSettle] = useState(true);
  const switchTo = (code: string) => {
    setPaidIn(code);
    setAmount((code === currency ? residual : expectedMad).toFixed(2));
  };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="doc_currency" value={currency} />
      {inMad && (
        <Field label={t.paidIn}>
          <select name="paid_in" value={paidIn} onChange={(e) => switchTo(e.target.value)} className={inputClass}>
            <option value={currency}>{currency}</option>
            <option value="MAD">MAD</option>
          </select>
        </Field>
      )}
      <Field label={paidIn === "MAD" ? t.amount : `${t.amount} (${paidIn})`}>
        <input name="amount" type="number" min={0.01} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)}
          dir="ltr" className={inputClass} />
      </Field>
      {inMad && paidIn === "MAD" && (
        <>
          <p className="text-xs text-ink-500">{t.atRate.replace("{amount}", formatMoney(expectedMad, "MAD", locale))}</p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="settle" value="1" checked={settle} onChange={(e) => setSettle(e.target.checked)} className="mt-1" />
            <span>{t.settle}</span>
          </label>
        </>
      )}
      <Field label={t.paymentDate}>
        <input name="date" type="date" defaultValue={today} className={inputClass} />
      </Field>
      {journals.length > 0 && (
        <Field label={t.journal}>
          <select name="journal" className={inputClass} defaultValue={journals[0].id}>
            {journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
        </Field>
      )}
      <Button disabled={pending}>{pending ? t.recording : t.record}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
