"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { billMonth, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** Posts the month's invoices, one per family. */
export function BillForm({ t, locale, month, families }: { t: Dictionary["school"]; locale: Locale; month: string; families: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(billMonth, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="month" value={month} />
      <Field label={t.billing.invoiceDate}>
        <input name="invoice_date" type="date" dir="ltr" defaultValue={state.values?.invoice_date ?? new Date().toISOString().slice(0, 10)} className={inputClass} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button disabled={pending || families === 0}>{pending ? t.billing.working : t.billing.bill.replace("{n}", String(families))}</Button>
    </form>
  );
}
