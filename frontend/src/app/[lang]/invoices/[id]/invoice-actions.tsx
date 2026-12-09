"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { MoveKind } from "@/lib/invoice-query";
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

export function PaymentForm({ t, locale, id, kind, residual, currency = "MAD", today, journals }: {
  t: T; locale: Locale; id: number; kind: MoveKind; residual: number; currency?: string; today: string; journals: Journal[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recordPayment, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <Field label={currency === "MAD" ? t.amount : `${t.amount} (${currency})`}>
        <input name="amount" type="number" min={0.01} step="0.01" required defaultValue={residual.toFixed(2)} dir="ltr" className={inputClass} />
      </Field>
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
