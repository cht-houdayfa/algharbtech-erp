"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Named } from "@/lib/school";
import { ErrorNote } from "../../school/error-note";
import { sendParentMessage, type ParentFormState } from "../actions";

/** The guardian writes to the school office, optionally about one child. */
export function ParentMessageForm({ dict, locale, pupils }: { dict: Dictionary; locale: Locale; pupils: Named[] }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(sendParentMessage, {});
  const v = { body: "", student: "", ...state.values };
  const k = dict.school.messages;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      {pupils.length > 1 && (
        <Field label={k.about}>
          <select key={`c${v.student}`} name="student" defaultValue={v.student} className={inputClass}>
            <option value="">{k.aboutNone}</option>
            {pupils.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      )}
      {pupils.length === 1 && <input type="hidden" name="student" value={pupils[0].id} />}
      <Field label={dict.parent.writeToSchool} help={dict.parent.writeHelp}>
        <textarea name="body" required rows={4} maxLength={4000} dir="auto" defaultValue={v.body} className={inputClass} />
      </Field>
      <ErrorNote t={dict.school} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? dict.school.form.working : k.send}</Button>
    </form>
  );
}
