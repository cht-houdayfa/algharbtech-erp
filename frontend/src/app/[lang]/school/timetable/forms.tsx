"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Named, TimetableSubject } from "@/lib/school";
import { WEEKDAYS, weekdayName } from "@/lib/school-query";
import { deleteLesson, saveAssignment, saveLesson, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Adds a lesson to the class's week. The subject's teacher and the class's room come by default. */
export function LessonForm({ t, locale, classId, back, subjects, teachers, rooms }: {
  t: T; locale: Locale; classId: number; back: string; subjects: TimetableSubject[]; teachers: Named[]; rooms: Named[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveLesson, {});
  const v = state.values ?? {};
  const k = t.timetable;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="back" value={back} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.day}>
          <select name="weekday" required defaultValue={v.weekday ?? "0"} className={inputClass}>
            {WEEKDAYS.map((d) => <option key={d} value={d}>{weekdayName(locale, d)}</option>)}
          </select>
        </Field>
        <Field label={k.start}><input name="start" required dir="ltr" inputMode="numeric" maxLength={5} placeholder="08:30" defaultValue={v.start ?? ""} className={inputClass} /></Field>
        <Field label={k.end}><input name="end" required dir="ltr" inputMode="numeric" maxLength={5} placeholder="10:30" defaultValue={v.end ?? ""} className={inputClass} /></Field>
      </div>
      <Field label={k.subject}>
        <select name="subject" required defaultValue={v.subject ?? ""} className={inputClass}>
          <option value="" disabled>—</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}{s.teacher_name ? ` · ${s.teacher_name}` : ""}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={k.teacher}>
          <select name="teacher" defaultValue={v.teacher ?? ""} className={inputClass}>
            <option value="">{k.subjectTeacher}</option>
            <option value="0">{k.nobody}</option>
            {teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label={k.room}>
          <select name="room" defaultValue={v.room ?? ""} className={inputClass}>
            <option value="">{k.classRoom}</option>
            <option value="0">{k.noRoom}</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.add}</Button>
    </form>
  );
}

export function RemoveLesson({ t, locale, lesson, back }: { t: T; locale: Locale; lesson: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteLesson, {});
  return (
    <form action={action} className="mt-1">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="lesson" value={lesson} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.teachers.remove}</button>
      {state.error && <p className="text-xs text-danger-700">{state.error}</p>}
    </form>
  );
}

/** Who teaches a subject of the class, and for how many hours a week: one line per subject. */
export function SubjectTeacherForm({ t, locale, classId, back, subject, teachers }: {
  t: T; locale: Locale; classId: number; back: string; subject: TimetableSubject; teachers: Named[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAssignment, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="grid grid-cols-[minmax(8rem,1fr)_4.5rem_auto] items-center gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="subject" value={subject.id} />
      <input type="hidden" name="back" value={back} />
      <select name="teacher" required aria-label={`${subject.name} · ${t.timetable.teacher}`} defaultValue={v.teacher ?? (subject.teacher_id ? String(subject.teacher_id) : "")} className={`${inputClass} py-1.5`}>
        <option value="" disabled>—</option>
        {teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <input name="hours" inputMode="decimal" dir="ltr" maxLength={5} aria-label={`${subject.name} · ${t.teachers.hoursWeek}`}
        defaultValue={v.hours ?? (subject.hours ? String(subject.hours) : "")} placeholder="h" className={`${inputClass} py-1.5 text-center`} />
      <button disabled={pending} className="whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">{t.setup.save}</button>
      {state.error && <div className="col-span-3"><ErrorNote t={t} error={state.error} /></div>}
    </form>
  );
}
