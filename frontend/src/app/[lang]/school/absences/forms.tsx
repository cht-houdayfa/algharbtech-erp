"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { AbsenceReason, CoverCandidate, CoverState } from "@/lib/school";
import { deleteAbsence, saveAbsence, setCover, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
export type AbsenceDraft = { id: string; teacher: string; date_from: string; date_to: string; partial: string; start: string; end: string;
  reason: string; justified: string; note: string };

/** Records a teacher's absence: whole days, or part of one day. */
export function AbsenceForm({ t, locale, teachers, reasons, draft }: {
  t: T; locale: Locale; teachers: { id: number; name: string }[]; reasons: AbsenceReason[]; draft: AbsenceDraft;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAbsence, {});
  const v = { ...draft, ...state.values };
  const [partial, setPartial] = useState(v.partial === "1");
  const k = t.absences;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={v.id} />
      <Field label={k.teacher}>
        <select key={`t${v.teacher}`} name="teacher" required defaultValue={v.teacher} className={inputClass}>
          <option value="" disabled>—</option>
          {teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="partial" value="1" checked={partial} onChange={(e) => setPartial(e.target.checked)} className="size-4" />
        {k.partial}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={partial ? k.day : k.from}>
          <input name="date_from" type="date" required dir="ltr" defaultValue={v.date_from} className={inputClass} />
        </Field>
        {partial ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={k.fromTime}><input name="start" type="time" required dir="ltr" defaultValue={v.start} className={inputClass} /></Field>
            <Field label={k.toTime}><input name="end" type="time" required dir="ltr" defaultValue={v.end} className={inputClass} /></Field>
          </div>
        ) : (
          <Field label={k.to} help={k.toHelp}>
            <input name="date_to" type="date" dir="ltr" defaultValue={v.date_to} className={inputClass} />
          </Field>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.reason}>
          <select key={`r${v.reason}`} name="reason" defaultValue={v.reason} className={inputClass}>
            {reasons.map((r) => <option key={r} value={r}>{k.reasons[r]}</option>)}
          </select>
        </Field>
        <Field label={k.note}>
          <input name="note" dir="auto" maxLength={200} defaultValue={v.note} className={inputClass} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="justified" value="1" defaultChecked={v.justified === "1"} className="size-4" />
        {k.justified}
      </label>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : v.id ? t.setup.save : k.add}</Button>
    </form>
  );
}

export function DeleteAbsence({ t, locale, absence }: { t: T; locale: Locale; absence: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteAbsence, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="absence" value={absence} />
      <button disabled={pending} className="text-sm font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.absences.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** What happens to one missed lesson. Free teachers are listed best first (same subject, knows the class, fewest covers). */
export function CoverForm({ t, locale, absence, slot, date, current, candidates, states }: {
  t: T; locale: Locale; absence: number; slot: number; date: string; candidates: CoverCandidate[]; states: CoverState[];
  current: { state: CoverState; substitute_id: number | null; substitute_name: string; note: string } | null;
}) {
  const [res, action, pending] = useActionState<SchoolFormState, FormData>(setCover, {});
  const [state, setState] = useState<string>(res.values?.state ?? current?.state ?? (candidates.length ? "covered" : "study"));
  const k = t.absences;
  const options = [...candidates];
  if (current?.substitute_id && !options.some((c) => c.id === current.substitute_id)) {
    options.unshift({ id: current.substitute_id, name: current.substitute_name, same_subject: false, same_class: false, covers: 0 });
  }
  const hint = (c: CoverCandidate) => [c.same_subject && k.sameSubject, c.same_class && k.sameClass,
    k.coversMonth.replace("{n}", String(c.covers))].filter(Boolean).join(" · ");
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="absence" value={absence} />
      <input type="hidden" name="slot" value={slot} />
      <input type="hidden" name="date" value={date} />
      <label className="text-sm">
        <span className="mb-1 block text-ink-500">{k.decision}</span>
        <select name="state" value={state} onChange={(e) => setState(e.target.value)} className={`${inputClass} w-48`}>
          <option value="">{k.undecided}</option>
          {states.map((s) => <option key={s} value={s}>{k.states[s]}</option>)}
        </select>
      </label>
      {state === "covered" && (
        <label className="min-w-0 flex-1 text-sm">
          <span className="mb-1 block text-ink-500">{k.substitute}</span>
          {options.length === 0 ? <span className="block py-2.5 text-warning-700">{k.noneFree}</span> : (
            <select name="substitute" defaultValue={res.values?.substitute ?? current?.substitute_id ?? options[0].id} className={`${inputClass} w-full`}>
              {options.map((c) => <option key={c.id} value={c.id}>{c.name} — {hint(c)}</option>)}
            </select>
          )}
        </label>
      )}
      <label className="text-sm">
        <span className="mb-1 block text-ink-500">{k.note}</span>
        <input name="note" dir="auto" maxLength={200} defaultValue={res.values?.note ?? current?.note ?? ""} className={`${inputClass} w-48`} />
      </label>
      <Button disabled={pending || (state === "covered" && options.length === 0)}>{pending ? t.form.working : t.setup.save}</Button>
      <div className="basis-full"><ErrorNote t={t} error={res.error} /></div>
    </form>
  );
}
