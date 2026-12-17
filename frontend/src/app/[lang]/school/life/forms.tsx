"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CareAction, ExitReason, Incident, IncidentKind, LifePupil, Measure, Relation } from "@/lib/school";
import { decideIncident, exitBack, reportIncident, saveExit, saveVisit, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Pupils grouped by class. */
function PupilSelect({ pupils, value, label }: { pupils: LifePupil[]; value?: string; label: string }) {
  const classes = [...new Set(pupils.map((p) => p.class_name))];
  return (
    <Field label={label}>
      <select key={`p${value}`} name="student" required defaultValue={value ?? ""} className={inputClass}>
        <option value="" disabled>—</option>
        {classes.map((c) => (
          <optgroup key={c} label={c}>
            {pupils.filter((p) => p.class_name === c).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

const Hidden = ({ locale, back }: { locale: Locale; back: string }) => (
  <><input type="hidden" name="lang" value={locale} /><input type="hidden" name="back" value={back} /></>
);

export function IncidentForm({ t, locale, back, pupils, kinds, today }: { t: T; locale: Locale; back: string; pupils: LifePupil[]; kinds: IncidentKind[]; today: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(reportIncident, {});
  const v = state.values ?? {};
  const k = t.life;
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden locale={locale} back={back} />
      <PupilSelect pupils={pupils} value={v.student} label={k.pupil} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.kind}>
          <select key={`k${v.kind}`} name="kind" defaultValue={v.kind ?? "behaviour"} className={inputClass}>
            {kinds.map((x) => <option key={x} value={x}>{k.kinds[x]}</option>)}
          </select>
        </Field>
        <Field label={k.date}><input name="date" type="date" dir="ltr" max={today} defaultValue={v.date ?? today} className={inputClass} /></Field>
      </div>
      <Field label={k.description} help={k.descriptionHelp}>
        <textarea name="description" dir="auto" rows={3} maxLength={2000} required defaultValue={v.description} className={inputClass} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.report}</Button>
    </form>
  );
}

export function DecideForm({ t, locale, back, incident, measures, today }: { t: T; locale: Locale; back: string; incident: Incident; measures: Measure[]; today: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(decideIncident, {});
  const v = state.values ?? {};
  const [decision, setDecision] = useState(v.state ?? (incident.state === "reported" ? "decided" : incident.state));
  const [measure, setMeasure] = useState(v.measure ?? incident.measure ?? "note");
  const k = t.life;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Hidden locale={locale} back={back} />
      <input type="hidden" name="incident" value={incident.id} />
      <label className="text-sm">
        <span className="mb-1 block text-ink-500">{k.decision}</span>
        <select name="state" value={decision} onChange={(e) => setDecision(e.target.value)} className={`${inputClass} w-40`}>
          <option value="decided">{k.states.decided}</option>
          <option value="dismissed">{k.states.dismissed}</option>
          <option value="reported">{k.states.reported}</option>
        </select>
      </label>
      {decision === "decided" && (
        <label className="text-sm">
          <span className="mb-1 block text-ink-500">{k.measure}</span>
          <select name="measure" value={measure} onChange={(e) => setMeasure(e.target.value as Measure)} className={`${inputClass} w-52`}>
            {measures.map((m) => <option key={m} value={m}>{k.measures[m]}</option>)}
          </select>
        </label>
      )}
      {decision === "decided" && measure === "exclusion" && (
        <>
          <label className="text-sm"><span className="mb-1 block text-ink-500">{k.exclusionFrom}</span>
            <input name="exclusion_from" type="date" dir="ltr" min={today} required defaultValue={v.exclusion_from ?? incident.exclusion_from ?? ""} className={`${inputClass} w-40`} /></label>
          <label className="text-sm"><span className="mb-1 block text-ink-500">{k.exclusionDays}</span>
            <input name="exclusion_days" type="number" min={1} max={30} dir="ltr" required defaultValue={v.exclusion_days ?? (incident.exclusion_days || 1)} className={`${inputClass} w-24`} /></label>
        </>
      )}
      <label className="min-w-48 flex-1 text-sm">
        <span className="mb-1 block text-ink-500">{k.decisionNote}</span>
        <input name="note" dir="auto" maxLength={1000} defaultValue={v.note ?? incident.decision_note} className={`${inputClass} w-full`} />
      </label>
      <Button disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
      <div className="basis-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function ExitForm({ t, locale, back, pupils, reasons, relations }: { t: T; locale: Locale; back: string; pupils: LifePupil[]; reasons: ExitReason[]; relations: Relation[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveExit, {});
  const v = state.values ?? {};
  const k = t.life;
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden locale={locale} back={back} />
      <PupilSelect pupils={pupils} value={v.student} label={k.pupil} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.reason}>
          <select key={`r${v.reason}`} name="reason" defaultValue={v.reason ?? "family"} className={inputClass}>
            {reasons.map((x) => <option key={x} value={x}>{k.reasons[x]}</option>)}
          </select>
        </Field>
        <Field label={k.outAt} help={k.nowHelp}><input name="out_at" type="datetime-local" dir="ltr" defaultValue={v.out_at} className={inputClass} /></Field>
        <Field label={k.pickedBy}><input name="picked_by" dir="auto" required maxLength={120} defaultValue={v.picked_by} className={inputClass} /></Field>
        <Field label={k.relation}>
          <select key={`l${v.relation}`} name="relation" defaultValue={v.relation ?? "father"} className={inputClass}>
            {relations.map((x) => <option key={x} value={x}>{k.relations[x]}</option>)}
          </select>
        </Field>
        <Field label={k.idNumber}><input name="id_number" dir="ltr" maxLength={20} defaultValue={v.id_number} className={inputClass} /></Field>
        <Field label={k.note}><input name="note" dir="auto" maxLength={200} defaultValue={v.note} className={inputClass} /></Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.allowExit}</Button>
    </form>
  );
}

export function ExitBackButton({ t, locale, back, exit }: { t: T; locale: Locale; back: string; exit: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(exitBack, {});
  return (
    <form action={action}>
      <Hidden locale={locale} back={back} />
      <input type="hidden" name="exit" value={exit} />
      <button disabled={pending} className="rounded-lg bg-white px-3 py-1 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">{t.life.markBack}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function VisitForm({ t, locale, back, pupils, actions }: { t: T; locale: Locale; back: string; pupils: LifePupil[]; actions: CareAction[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveVisit, {});
  const v = state.values ?? {};
  const k = t.life;
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden locale={locale} back={back} />
      <PupilSelect pupils={pupils} value={v.student} label={k.pupil} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.complaint}><input name="complaint" dir="auto" required maxLength={200} defaultValue={v.complaint} className={inputClass} /></Field>
        <Field label={k.at} help={k.nowHelp}><input name="at" type="datetime-local" dir="ltr" defaultValue={v.at} className={inputClass} /></Field>
      </div>
      <Field label={k.action}>
        <select key={`a${v.action}`} name="action" defaultValue={v.action ?? "returned"} className={inputClass}>
          {actions.map((x) => <option key={x} value={x}>{k.actions[x]}</option>)}
        </select>
      </Field>
      <Field label={k.careNote} help={k.careNoteHelp}>
        <textarea name="care_note" dir="auto" rows={2} maxLength={2000} defaultValue={v.care_note} className={inputClass} />
      </Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.saveVisit}</Button>
    </form>
  );
}
