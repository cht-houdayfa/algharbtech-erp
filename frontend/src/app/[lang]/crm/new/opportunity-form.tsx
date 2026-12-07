"use client";

import { useActionState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { createOpportunity, type LeadFormState } from "./actions";

export function OpportunityForm({ t, locale, deadline }: { t: Dictionary["crm"]; locale: Locale; deadline: string }) {
  const [state, action, pending] = useActionState<LeadFormState, FormData>(createOpportunity, {});
  const known = t.errors as Record<string, string>;
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <Card className="max-w-3xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t.name}><input name="name" required maxLength={200} className={inputClass} placeholder={t.namePlaceholder} /></Field>
          </div>
          <Field label={t.company}><input name="company" maxLength={200} className={inputClass} placeholder={t.companyPlaceholder} /></Field>
          <Field label={t.contact}><input name="contact" maxLength={200} className={inputClass} /></Field>
          <Field label={t.email}><input name="email" type="email" maxLength={200} className={inputClass} dir="ltr" /></Field>
          <Field label={t.phone}><input name="phone" type="tel" maxLength={50} className={inputClass} dir="ltr" placeholder="+212 6…" /></Field>
          <Field label={t.revenue}><input name="revenue" type="number" min={0} step="100" className={inputClass} /></Field>
          <Field label={t.deadline}><input name="deadline" type="date" className={inputClass} defaultValue={deadline} /></Field>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button disabled={pending}>{pending ? t.creating : t.create}</Button>
          {state.error && <p role="alert" className="text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
        </div>
      </Card>
    </form>
  );
}
