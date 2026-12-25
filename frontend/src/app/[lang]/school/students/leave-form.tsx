"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { issueLeaving, leaveStudent, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** Records that a pupil left the school (billed up to that month), or enrols them again. */
export function LeaveForm({ t, locale, student, left }: { t: Dictionary["school"]; locale: Locale; student: number; left: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(leaveStudent, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      {left ? <input type="hidden" name="back" value="1" /> : (
        <Field label={t.detail.leaveDate} help={t.detail.leaveHelp}>
          <input name="leave_date" type="date" dir="ltr" defaultValue={state.values?.leave_date ?? new Date().toISOString().slice(0, 10)} className={inputClass} />
        </Field>
      )}
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" disabled={pending}>{left ? t.detail.reenrol : t.detail.leave}</Button>
    </form>
  );
}

/** Issues the certificate of the departure recorded; asked again, the number stays. */
export function IssueLeavingButton({ t, locale, student }: { t: Dictionary["school"]; locale: Locale; student: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(issueLeaving, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <ErrorNote t={t} error={state.error} />
      <Button disabled={pending}>{pending ? t.form.working : t.leaving.issue}</Button>
    </form>
  );
}
