"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { AssessmentSettings } from "@/lib/school";
import { saveAssessment, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type T = Dictionary["school"];
type Level = AssessmentSettings["levels"][number];

function Hidden({ locale, section }: { locale: Locale; section: string }) {
  return <><input type="hidden" name="lang" value={locale} /><input type="hidden" name="section" value={section} /></>;
}

/** How a level is assessed: tests per term, scale, and the weight of the integrated activities and of the oral. */
export function LevelForm({ t, locale, level, disabled }: { t: T; locale: Locale; level: Level; disabled: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAssessment, {});
  const v = state.values ?? {};
  const g = t.grades;
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden locale={locale} section="level" />
      <input type="hidden" name="level" value={level.id} />
      <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-4">
        <Field label={g.testsPerTerm}>
          <select name="tests" defaultValue={v.tests ?? String(level.tests)} className={inputClass}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <Field label={g.scaleLabel}>
          <select name="scale" defaultValue={v.scale ?? level.scale} className={inputClass}>
            <option value="auto">{g.scaleAuto.replace("{n}", String(level.cycle === "primary" ? 10 : 20))}</option>
            <option value="10">{g.outOf.replace("{n}", "10")}</option>
            <option value="20">{g.outOf.replace("{n}", "20")}</option>
          </select>
        </Field>
        <Field label={g.activityWeight} help={g.weightHelp}><input name="activity_weight" inputMode="decimal" dir="ltr" defaultValue={v.activity_weight ?? String(level.activity_weight)} className={inputClass} /></Field>
        <Field label={g.oralWeight} help={g.weightHelp}><input name="oral_weight" inputMode="decimal" dir="ltr" defaultValue={v.oral_weight ?? String(level.oral_weight)} className={inputClass} /></Field>
      </fieldset>
      {level.subjects.length > 0 && (
        <fieldset disabled={disabled}>
          <legend className="mb-2 text-xs text-ink-500">{g.subjectTests}</legend>
          <div className="flex flex-wrap gap-3">
            {level.subjects.map((s) => (
              <label key={s.id} className="flex items-center gap-2 rounded-lg bg-sand-50 px-2.5 py-1.5 text-xs">
                <input type="hidden" name="subject" value={s.id} />
                <span>{s.name}</span>
                <select name={`tests_${s.id}`} defaultValue={v[`tests_${s.id}`] ?? String(s.tests)} className="rounded-md bg-white px-1.5 py-1 ring-1 ring-sand-200">
                  <option value="0">{g.asLevel}</option>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <ErrorNote t={t} error={state.error} />
      {!disabled && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
    </form>
  );
}

/** The dates by which the teachers hand in each term's marks. */
export function DeadlinesForm({ t, locale, year, disabled }: { t: T; locale: Locale; year: AssessmentSettings["years"][number]; disabled: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAssessment, {});
  const v = state.values ?? {};
  const g = t.grades;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3 sm:items-end">
      <Hidden locale={locale} section="year" />
      <input type="hidden" name="year" value={year.id} />
      <fieldset disabled={disabled} className="contents">
        <Field label={g.deadlineFor.replace("{term}", g.terms["1"])}><input type="date" name="deadline_1" dir="ltr" defaultValue={v.deadline_1 ?? year.deadline_1 ?? ""} className={inputClass} /></Field>
        <Field label={g.deadlineFor.replace("{term}", g.terms["2"])}><input type="date" name="deadline_2" dir="ltr" defaultValue={v.deadline_2 ?? year.deadline_2 ?? ""} className={inputClass} /></Field>
      </fieldset>
      {!disabled && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
      <div className="sm:col-span-3"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

/** The school's rules: absences without make-up test, council decisions and early warning (averages out of 20). */
export function RulesForm({ t, locale, rules, disabled }: { t: T; locale: Locale; rules: AssessmentSettings["rules"]; disabled: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAssessment, {});
  const v = state.values ?? {};
  const g = t.grades;
  const num = (name: keyof typeof rules, label: string) => (
    <Field label={label}><input name={name} inputMode="decimal" dir="ltr" defaultValue={v[name] ?? String(rules[name])} className={inputClass} /></Field>
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden locale={locale} section="rules" />
      <fieldset disabled={disabled} className="flex flex-col gap-4">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="absent_zero" value="1" defaultChecked={v.absent_zero !== undefined ? v.absent_zero === "1" : rules.absent_zero} className="mt-0.5 size-4 accent-brand-600" />
          <span>{g.absentZero}<span className="block text-xs text-ink-500">{g.absentZeroHelp}</span></span>
        </label>
        <div>
          <p className="mb-2 text-sm font-semibold">{g.distinctionRules}</p>
          <div className="grid gap-3 sm:grid-cols-4">
            {num("honour", g.honourFrom)}{num("congrats", g.congratsFrom)}{num("encourage", g.encourageFrom)}{num("warning", g.warningUnder)}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">{g.riskRules}</p>
          <div className="grid gap-3 sm:grid-cols-4">
            {num("risk_floor", g.riskFloor)}{num("risk_drop", g.riskDrop)}
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" name="risk_family" value="1" defaultChecked={v.risk_family !== undefined ? v.risk_family === "1" : rules.risk_family} className="mt-0.5 size-4 accent-brand-600" />
            <span>{g.riskFamily}</span>
          </label>
        </div>
        <p className="text-xs text-ink-500">{g.rulesHelp}</p>
      </fieldset>
      <ErrorNote t={t} error={state.error} />
      {!disabled && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
    </form>
  );
}
