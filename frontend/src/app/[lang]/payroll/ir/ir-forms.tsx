"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { ErrorText } from "../declaration-feedback";
import { generateIr, prepareIr, type DeclState } from "./actions";

type T = Dictionary["declarations"];

export function PrepareForm({ t, locale, years, selected, label, variant = "primary", hideYear = false }: {
  t: T; locale: Locale; years: number[]; selected: number; label: string; variant?: "primary" | "secondary"; hideYear?: boolean;
}) {
  const [state, action, pending] = useActionState<DeclState, FormData>(prepareIr, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        {hideYear ? <input type="hidden" name="year" value={selected} /> : (
          <Field label={t.ir.year}>
            <select name="year" defaultValue={selected} className={`${inputClass} min-w-32 tabular-nums`}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
        )}
        <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function GenerateButton({ t, locale, id, label }: { t: T; locale: Locale; id: number; label: string }) {
  const [state, action, pending] = useActionState<DeclState, FormData>(generateIr, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
