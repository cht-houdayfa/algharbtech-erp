"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { ErrorNote } from "../../../school/error-note";
import { explainAbsence, type ParentFormState } from "../../actions";

/** The family writes why the child was absent; the school office accepts or refuses. */
export function AbsenceReason({ dict, locale, student, date }: { dict: Dictionary; locale: Locale; student: number; date: string }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(explainAbsence, {});
  const k = dict.parent.absence;
  return (
    <details className="w-full" open={state.error ? true : undefined}>
      <summary className="w-fit cursor-pointer text-xs font-semibold text-brand-700 hover:underline">{k.write}</summary>
      <form action={action} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="student" value={student} />
        <input type="hidden" name="date" value={date} />
        <input name="reason" required maxLength={200} defaultValue={state.values?.reason ?? ""} placeholder={k.placeholder} aria-label={k.write} className={inputClass} />
        <p className="text-xs text-ink-500">{k.help}</p>
        <ErrorNote t={dict.school} error={state.error} />
        <Button className="w-fit" disabled={pending}>{pending ? dict.school.form.working : k.send}</Button>
      </form>
    </details>
  );
}
