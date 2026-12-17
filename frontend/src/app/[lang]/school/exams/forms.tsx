"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ExamChoice, ExamKind } from "@/lib/school";
import { deleteExam, saveExam, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
export type ExamDraft = { id: string; pair: string; date: string; kind: string; start: string; duration: string; test: string; topics: string };

/** Plans a class test or exam: class and subject, day and time, which of the term's four marks it gives, what to revise. */
export function ExamForm({ t, locale, back, choices, kinds, draft }: {
  t: T; locale: Locale; back: string; choices: ExamChoice[]; kinds: ExamKind[]; draft: ExamDraft;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveExam, {});
  const v = { ...draft, ...state.values };
  const k = t.exams;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="id" value={v.id} />
      <Field label={k.classSubject}>
        <select key={`p${v.pair}`} name="pair" required defaultValue={v.pair} className={inputClass}>
          <option value="" disabled>—</option>
          {choices.map((c) => (
            <option key={`${c.class_id}:${c.subject_id}`} value={`${c.class_id}:${c.subject_id}`}>{c.class_name} · {c.subject_name}</option>
          ))}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.kind}>
          <select key={`k${v.kind}`} name="kind" defaultValue={v.kind} className={inputClass}>
            {kinds.map((x) => <option key={x} value={x}>{k.kinds[x]}</option>)}
          </select>
        </Field>
        <Field label={k.test} help={k.testHelp}>
          <select key={`t${v.test}`} name="test" defaultValue={v.test} className={inputClass}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{k.testN.replace("{n}", String(n))}</option>)}
          </select>
        </Field>
        <Field label={k.date}>
          <input name="date" type="date" required dir="ltr" defaultValue={v.date} className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={k.start}>
            <input name="start" type="time" dir="ltr" defaultValue={v.start} className={inputClass} />
          </Field>
          <Field label={k.duration}>
            <input name="duration" type="number" min={5} max={480} step={5} dir="ltr" defaultValue={v.duration} className={inputClass} />
          </Field>
        </div>
      </div>
      <Field label={k.topics} help={k.topicsHelp}>
        <textarea name="topics" dir="auto" rows={2} maxLength={2000} defaultValue={v.topics} className={inputClass} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : v.id ? t.setup.save : k.add}</Button>
    </form>
  );
}

export function DeleteExam({ t, locale, exam, back }: { t: T; locale: Locale; exam: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteExam, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="exam" value={exam} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.exams.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
