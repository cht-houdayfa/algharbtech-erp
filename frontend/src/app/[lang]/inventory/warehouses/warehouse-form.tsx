"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { createWarehouse, type WarehouseFormState } from "./actions";

export function WarehouseForm({ t, locale }: { t: Dictionary["warehouses"]; locale: Locale }) {
  const [state, action, pending] = useActionState<WarehouseFormState, FormData>(createWarehouse, {});
  const known = t.errors as Record<string, string>;
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.name}><input name="name" required maxLength={100} defaultValue={v.name} placeholder={t.namePlaceholder} className={inputClass} /></Field>
      <Field label={t.code} help={t.codeHelp}><input name="code" required maxLength={5} dir="ltr" defaultValue={v.code} placeholder="TNG" className={`${inputClass} uppercase`} /></Field>
      <Field label={t.street}><input name="street" maxLength={128} defaultValue={v.street} className={inputClass} /></Field>
      <Field label={t.city}><input name="city" maxLength={64} defaultValue={v.city} className={inputClass} /></Field>
      {state.error && (
        <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>
      )}
      <Button disabled={pending}>{pending ? t.working : t.create}</Button>
    </form>
  );
}
