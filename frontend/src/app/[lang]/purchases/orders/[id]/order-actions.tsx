"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { billPurchaseOrder, confirmPurchaseOrder, receivePurchaseOrder, type ActionState } from "./actions";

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
