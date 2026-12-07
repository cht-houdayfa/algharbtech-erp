"use client";

import { useActionState } from "react";
import { Button, Field } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { goToCompany, type CompanyState } from "./company-action";

/** Main site in multi-company mode: ask which company, then continue at its own address. */
export function CompanyForm({ t, locale, root }: { t: Dictionary["saas"]["company"]; locale: Locale; root: string }) {
  const [state, action, pending] = useActionState<CompanyState, FormData>(goToCompany, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.address} error={state.invalid ? t.invalid : undefined}>
        <div className="flex items-center rounded-xl ring-1 ring-sand-200 focus-within:ring-2 focus-within:ring-brand-500" dir="ltr">
          <input name="slug" required autoFocus autoCapitalize="none" spellCheck={false} defaultValue={state.slug}
            aria-invalid={Boolean(state.invalid)}
            className="w-full min-w-0 rounded-s-xl bg-white px-3 py-2.5 text-ink-900 focus:outline-none" />
          <span className="shrink-0 pe-3 text-sm text-ink-500">.{root}</span>
        </div>
      </Field>
      <Button type="submit" disabled={pending} className="mt-2">{t.submit}</Button>
    </form>
  );
}
