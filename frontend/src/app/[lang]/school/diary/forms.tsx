"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { deleteDiary, saveDiary, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
export type DiaryDraft = { subject: string; date: string; content: string; homework: string; due_date: string };

/** Writes a lesson of the class diary: subject, day, what was done and the homework with its due date. */
export function DiaryForm({ t, locale, classId, back, subjects, draft, editing, min, max }: {
  t: T; locale: Locale; classId: number; back: string; subjects: { id: number; name: string }[];
  draft: DiaryDraft; editing: boolean; min: string; max: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveDiary, {});
  const v = { ...draft, ...state.values };
  const k = t.diary;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="back" value={back} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.subject}>
          <select key={`s${v.subject}`} name="subject" required defaultValue={v.subject} className={inputClass}>
            <option value="" disabled>—</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label={k.date}>
          <input name="date" type="date" required dir="ltr" min={min} max={max} defaultValue={v.date} className={inputClass} />
        </Field>
      </div>
      <Field label={k.content} help={k.contentHelp}>
        <textarea name="content" dir="auto" rows={3} maxLength={4000} defaultValue={v.content} className={inputClass} />
      </Field>
      <Field label={k.homework} help={k.homeworkHelp}>
        <textarea name="homework" dir="auto" rows={2} maxLength={4000} defaultValue={v.homework} className={inputClass} />
      </Field>
      <Field label={k.dueDate}>
        <input name="due_date" type="date" dir="ltr" min={v.date || min} defaultValue={v.due_date} className={`${inputClass} sm:w-56`} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : editing ? t.setup.save : k.add}</Button>
    </form>
  );
}

export function DeleteDiary({ t, locale, entry, back }: { t: T; locale: Locale; entry: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteDiary, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="entry" value={entry} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.diary.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
