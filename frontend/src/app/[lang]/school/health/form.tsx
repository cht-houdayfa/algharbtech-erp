"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { HealthRecord } from "@/lib/school";
import { ErrorNote } from "../error-note";

type State = { error?: string; values?: Record<string, string> };
const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

/** The health record form, for the office (action saveHealth) and the family (saveParentHealth). */
export function HealthForm({ dict, locale, record, action: save, family = false }: {
  dict: Dictionary; locale: Locale; record: HealthRecord; action: (prev: State, form: FormData) => Promise<State>; family?: boolean;
}) {
  const [state, action, pending] = useActionState<State, FormData>(save, {});
  const t = dict.school;
  const k = t.health;
  const r = record;
  const v: Record<string, string> = { ...Object.fromEntries(Object.entries(r).map(([key, x]) => [key, typeof x === "boolean" ? (x ? "1" : "") : String(x ?? "")])), ...state.values };
  const text = (name: string, label: string, opts: { help?: string; phone?: boolean; max?: number } = {}) => (
    <Field label={label} help={opts.help}>
      <input name={name} defaultValue={v[name]} maxLength={opts.max ?? 300} type={opts.phone ? "tel" : "text"} dir={opts.phone ? "ltr" : "auto"}
        inputMode={opts.phone ? "tel" : undefined} className={inputClass} />
    </Field>
  );
  const check = (name: string, label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} value="1" defaultChecked={v[name] === "1"} className="size-4" /> {label}
    </label>
  );
  return (
    <form action={action} className="flex flex-col gap-6" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={r.student_id} />
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 font-semibold">{k.allergiesTitle}</legend>
        <Field label={k.allergyLevel}>
          <select name="allergy_level" defaultValue={v.allergy_level || "none"} className={inputClass}>
            {(["none", "mild", "severe"] as const).map((x) => <option key={x} value={x}>{k.levels[x]}</option>)}
          </select>
        </Field>
        {text("allergies", k.allergies, { help: k.allergiesHelp })}
        {check("epipen", k.epipen)}
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-semibold">{k.conditionsTitle}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {check("asthma", k.asthma)}{check("diabetes", k.diabetes)}{check("epilepsy", k.epilepsy)}{check("heart", k.heart)}
        </div>
        {text("conditions_note", k.conditionsNote, { max: 200 })}
        <Field label={k.specialNeeds} help={k.specialNeedsHelp}>
          <textarea name="special_needs" rows={2} maxLength={1000} defaultValue={v.special_needs} dir="auto" className={inputClass} />
        </Field>
        <Field label={k.medication} help={k.medicationHelp}>
          <textarea name="medication" rows={2} maxLength={1000} defaultValue={v.medication} dir="auto" className={inputClass} />
        </Field>
        <Field label={k.emergencyPlan} help={k.emergencyPlanHelp}>
          <textarea name="emergency_plan" rows={2} maxLength={1000} defaultValue={v.emergency_plan} dir="auto" className={inputClass} />
        </Field>
        <Field label={k.bloodGroup}>
          <select name="blood_group" defaultValue={v.blood_group} className={inputClass}>
            <option value="">{k.unknown}</option>
            {BLOOD.map((g) => <option key={g} value={g} dir="ltr">{g}</option>)}
          </select>
        </Field>
      </fieldset>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 font-semibold">{k.contactsTitle}</legend>
        <p className="-mt-2 text-xs text-ink-500">{k.contactsHelp}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          {text("contact1_name", k.contactName, { max: 120 })}{text("contact1_relation", k.relation, { max: 60 })}{text("contact1_phone", k.phone, { phone: true, max: 20 })}
          {text("contact2_name", k.contact2Name, { max: 120 })}{text("contact2_relation", k.relation, { max: 60 })}{text("contact2_phone", k.phone, { phone: true, max: 20 })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("doctor_name", k.doctor, { max: 120 })}{text("doctor_phone", k.doctorPhone, { phone: true, max: 20 })}
        </div>
        {text("insurance", k.insurance, { help: k.insuranceHelp, max: 120 })}
        {check("vaccines_ok", k.vaccinesOk)}
        {text("vaccines_note", k.vaccinesNote, { max: 200 })}
      </fieldset>
      <fieldset className="flex flex-col gap-2 rounded-xl bg-sand-100 p-4">
        <legend className="sr-only">{k.shareTitle}</legend>
        {check("share_alerts", k.share)}
        <p className="text-xs text-ink-500">{k.shareHelp}</p>
        {r.consent_by && r.share_alerts && <p className="text-xs text-ink-500">{k.agreedBy.replace("{name}", r.consent_by)}</p>}
      </fieldset>
      {family && <p className="text-xs text-ink-500">{k.familyConfirm}</p>}
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : family ? k.saveFamily : t.setup.save}</Button>
    </form>
  );
}

/** The alert line, red when it can be life-threatening. */
export function HealthAlerts({ alerts, severe }: { alerts: string[]; severe?: boolean }) {
  if (alerts.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${severe ? "bg-danger-100 text-danger-700" : "bg-warning-100 text-warning-700"}`}>
      <span aria-hidden>⚕</span>{alerts.join(" · ")}
    </span>
  );
}
