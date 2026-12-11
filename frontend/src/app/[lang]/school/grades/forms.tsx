"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { publishResults, saveGrades, saveRemarks, saveSubject, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
const fmt = (n: number | null) => (n === null ? "" : String(n));

/** Marks of a class in a subject: four tests per term, out of 20. */
export function MarksForm({ t, locale, classId, term, subjectId, tests, pupils, area }: {
  t: T; locale: Locale; classId: number; term: string; subjectId: number; tests: number; area?: "teacher";
  pupils: { id: number; name: string; marks: (number | null)[]; average: number | null }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveGrades, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="term" value={term} />
      <input type="hidden" name="subject" value={subjectId} />
      <input type="hidden" name="tests" value={tests} />
      {area && <input type="hidden" name="area" value={area} />}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 text-start font-medium">{t.students.name}</th>
              {Array.from({ length: tests }, (_, i) => <th key={i} className="px-1 py-2 text-center font-medium">{t.grades.test.replace("{n}", String(i + 1))}</th>)}
              <th className="py-2 text-end font-medium">{t.grades.average}</th>
            </tr>
          </thead>
          <tbody>
            {pupils.map((p) => (
              <tr key={p.id} className="border-b border-sand-100 last:border-0">
                <td className="py-1.5 font-medium"><input type="hidden" name="pupil" value={p.id} />{p.name}</td>
                {Array.from({ length: tests }, (_, i) => (
                  <td key={i} className="px-1 py-1.5">
                    <input name={`m_${p.id}_${i + 1}`} inputMode="decimal" dir="ltr" maxLength={5} aria-label={`${p.name} ${t.grades.test.replace("{n}", String(i + 1))}`}
                      defaultValue={v[`m_${p.id}_${i + 1}`] ?? fmt(p.marks[i])} className={`${inputClass} mx-auto w-20 py-1.5 text-center tabular-nums`} />
                  </td>
                ))}
                <td className="py-1.5 text-end font-semibold tabular-nums">{p.average === null ? "—" : p.average.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.grades.saveMarks}</Button>
    </form>
  );
}

/** The class council's remark for each pupil of the term. */
export function RemarksForm({ t, locale, classId, term, children, pupils }: {
  t: T; locale: Locale; classId: number; term: string; children: React.ReactNode; pupils: { id: number; remark: string }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRemarks, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="term" value={term} />
      {pupils.map((p) => <input key={p.id} type="hidden" name="pupil" value={p.id} />)}
      {children}
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.grades.saveRemarks}</Button>
    </form>
  );
}

type SubjectInit = { id: number; name: string; coefficient: number; sequence: number; active: boolean };

export function SubjectForm({ t, locale, levelId, back, subject }: { t: T; locale: Locale; levelId: number; back: string; subject?: SubjectInit }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveSubject, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="level_id" value={levelId} />
      <input type="hidden" name="back" value={back} />
      {subject && <input type="hidden" name="id" value={subject.id} />}
      <Field label={t.grades.subject}><input name="name" required maxLength={64} defaultValue={v.name ?? subject?.name ?? ""} className={inputClass} /></Field>
      <Field label={t.grades.coefficient}><input name="coefficient" inputMode="decimal" dir="ltr" defaultValue={v.coefficient ?? String(subject?.coefficient ?? 1)} className={inputClass} /></Field>
      <Field label={t.setup.order}><input name="sequence" inputMode="numeric" dir="ltr" defaultValue={v.sequence ?? String(subject?.sequence ?? 10)} className={inputClass} /></Field>
      <div className="flex flex-col gap-2">
        {subject && <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="active" value="0" defaultChecked={!subject.active} className="size-4 accent-brand-600" />{t.setup.archive}</label>}
        <Button disabled={pending}>{subject ? t.setup.save : t.grades.addSubject}</Button>
      </div>
      <div className="sm:col-span-4"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

/** The director shows a term's marks and report cards to the parents, or hides them again. */
export function PublishForm({ t, locale, classId, term, published }: { t: T; locale: Locale; classId: number; term: string; published: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(publishResults, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="term" value={term} />
      <input type="hidden" name="publish" value={published ? "0" : "1"} />
      <ErrorNote t={t} error={state.error} />
      <Button variant={published ? "secondary" : "primary"} disabled={pending}>{pending ? t.form.working : published ? t.grades.unpublish : t.grades.publish}</Button>
    </form>
  );
}
