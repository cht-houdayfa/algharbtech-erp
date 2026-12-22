"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatCell, formatLogCode } from "@/lib/marks";
import type { Gradebook } from "@/lib/school";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { markbookAction, publishResults, saveGrades, saveSubject, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Marks of a class in a subject for a term: its tests, plus the integrated activities and the oral where the
 * level counts them, typed on the level's scale (10 or 20); "abs" for an absence (with the make-up mark after it),
 * "disp" for an exemption. */
export function MarksForm({ t, locale, book, area }: { t: T; locale: Locale; book: Gradebook; area?: "teacher" }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveGrades, {});
  const v = state.values ?? {};
  const g = t.grades;
  const mb = book.markbook;
  const editable = !mb || mb.can_edit;
  const cell = "mx-auto w-20 py-1.5 text-center tabular-nums";
  const input = (name: string, label: string, value: string) => (
    <input name={name} dir="ltr" maxLength={10} aria-label={label} readOnly={!editable}
      defaultValue={v[name] ?? value} className={`${inputClass} ${cell} ${editable ? "" : "bg-sand-50 text-ink-700"}`} />
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={book.class.id} />
      <input type="hidden" name="term" value={book.term} />
      <input type="hidden" name="subject" value={book.subject_id ?? ""} />
      <input type="hidden" name="tests" value={book.tests} />
      <input type="hidden" name="scale" value={book.scale} />
      {book.activity && <input type="hidden" name="has_activity" value="1" />}
      {book.oral && <input type="hidden" name="has_oral" value="1" />}
      {mb?.needs_reason && <input type="hidden" name="needs_reason" value="1" />}
      {area && <input type="hidden" name="area" value={area} />}
      <p className="text-xs text-ink-500">{g.typingHelp.replace("{scale}", String(book.scale))}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 text-start font-medium">{t.students.name}</th>
              {Array.from({ length: book.tests }, (_, i) => <th key={i} className="px-1 py-2 text-center font-medium">{g.test.replace("{n}", String(i + 1))}</th>)}
              {book.activity && <th className="px-1 py-2 text-center font-medium">{g.activity}</th>}
              {book.oral && <th className="px-1 py-2 text-center font-medium">{g.oral}</th>}
              <th className="py-2 text-end font-medium">{g.average} <span className="opacity-75">/ {book.scale}</span></th>
            </tr>
          </thead>
          <tbody>
            {book.pupils.map((p) => (
              <tr key={p.id} className="border-b border-sand-100 last:border-0">
                <td className="py-1.5 font-medium"><input type="hidden" name="pupil" value={p.id} />{p.name}</td>
                {Array.from({ length: book.tests }, (_, i) => (
                  <td key={i} className="px-1 py-1.5">{input(`m_${p.id}_${i + 1}`, `${p.name} ${g.test.replace("{n}", String(i + 1))}`, formatCell(p.cells[i], locale))}</td>
                ))}
                {book.activity && <td className="px-1 py-1.5">{input(`activity_${p.id}`, `${p.name} ${g.activity}`, formatCell(p.activity, locale))}</td>}
                {book.oral && <td className="px-1 py-1.5">{input(`oral_${p.id}`, `${p.name} ${g.oral}`, formatCell(p.oral, locale))}</td>}
                <td className="py-1.5 text-end font-semibold tabular-nums">{p.average === null ? "—" : p.average.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editable && mb?.needs_reason && (
        <Field label={g.reason} help={g.reasonHelp}>
          <input name="reason" required maxLength={200} defaultValue={v.reason ?? ""} className={inputClass} />
        </Field>
      )}
      <ErrorNote t={t} error={state.error} />
      {editable && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : g.saveMarks}</Button>}
    </form>
  );
}

const STATE_TONE = { open: "neutral", submitted: "brand", validated: "success" } as const;

/** Where the term's marks of the subject stand, and the steps the user may take: hand in, validate, reopen. */
export function MarkbookBar({ t, locale, book, area }: { t: T; locale: Locale; book: Gradebook; area?: "teacher" }) {
  const mb = book.markbook;
  if (!mb) return null;
  const g = t.grades;
  const when = (v: string | null) => (v ? formatDate(v.slice(0, 10), locale) : "");
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-sand-50 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={STATE_TONE[mb.state]}>{g.states[mb.state]}</Badge>
        {mb.state !== "open" && mb.submitted_by && <span className="text-ink-500">{g.handedInBy.replace("{name}", mb.submitted_by).replace("{date}", when(mb.submitted_on))}</span>}
        {mb.state === "validated" && mb.validated_by && <span className="text-ink-500">{g.validatedBy.replace("{name}", mb.validated_by).replace("{date}", when(mb.validated_on))}</span>}
        {mb.deadline && <span className={mb.late ? "font-semibold text-danger-700" : "text-ink-500"}>{(mb.late ? g.deadlinePassed : g.deadline).replace("{date}", formatDate(mb.deadline, locale))}</span>}
      </div>
      {(book.missing > 0 || book.makeup_pending > 0) && (
        <p className="text-xs text-ink-700">
          {book.missing > 0 && <span className="me-3">{g.missing.replace("{n}", String(book.missing))}</span>}
          {book.makeup_pending > 0 && <span>{(book.absent_zero ? g.makeupPendingZero : g.makeupPending).replace("{n}", String(book.makeup_pending))}</span>}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {mb.can_submit && <StepButton t={t} locale={locale} book={book} area={area} step="submit" label={g.submit} />}
        {mb.can_validate && <StepButton t={t} locale={locale} book={book} area={area} step="validate" label={g.validate} />}
        {mb.can_reopen && <StepButton t={t} locale={locale} book={book} area={area} step="reopen" label={g.reopen} secondary />}
      </div>
      <p className="text-xs text-ink-500">{g.states_help[mb.state]}</p>
    </div>
  );
}

function StepButton({ t, locale, book, area, step, label, secondary }: {
  t: T; locale: Locale; book: Gradebook; area?: "teacher"; step: "submit" | "validate" | "reopen"; label: string; secondary?: boolean;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(markbookAction, {});
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={book.class.id} />
      <input type="hidden" name="term" value={book.term} />
      <input type="hidden" name="subject" value={book.subject_id ?? ""} />
      <input type="hidden" name="action" value={step} />
      {area && <input type="hidden" name="area" value={area} />}
      <Button variant={secondary ? "secondary" : "primary"} disabled={pending}>{pending ? t.form.working : label}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** Changes made to validated marks: who, when, before, after and why. */
export function MarkLog({ t, locale, book }: { t: T; locale: Locale; book: Gradebook }) {
  const log = book.markbook?.log ?? [];
  if (log.length === 0) return null;
  const g = t.grades;
  const what = (kind: string, n: number) => (kind === "test" ? g.test.replace("{n}", String(n)) : kind === "activity" ? g.activity : g.oral);
  return (
    <details className="rounded-xl ring-1 ring-sand-200">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{g.logTitle} ({log.length})</summary>
      <ul className="divide-y divide-sand-100 px-4 pb-3 text-sm">
        {log.map((l, i) => (
          <li key={i} className="py-2">
            <span className="font-medium">{l.pupil}</span> · {what(l.kind, l.test)} : <bdi dir="ltr">{formatLogCode(l.before, book.scale, locale)} → {formatLogCode(l.after, book.scale, locale)}</bdi>
            <span className="block text-xs text-ink-500">{l.reason} · {l.user} · {l.on ? formatDate(l.on.slice(0, 10), locale) : ""}</span>
          </li>
        ))}
      </ul>
    </details>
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
