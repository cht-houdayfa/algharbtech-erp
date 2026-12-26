"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { remindAllFamilies, remindFamily, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** Emails a fee reminder with the statement attached: to one family, or to every family with overdue fees. */
export function RemindForm({ t, locale, family, recent }: { t: Dictionary["school"]; locale: Locale; family?: number; recent?: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(family ? remindFamily : remindAllFamilies, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      {family && <input type="hidden" name="family" value={family} />}
      {family && recent && (
        <label className="flex items-center gap-2 text-xs text-ink-500">
          <input type="checkbox" name="force" value="1" className="rounded" /> {t.remind.force}
        </label>
      )}
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" disabled={pending}>{pending ? t.form.working : family ? t.remind.one : t.remind.all}</Button>
    </form>
  );
}
