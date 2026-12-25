"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { submitAdmission, type AdmissionError, type AdmissionFormState } from "./actions";

type T = Dictionary["admission"];
type Info = { levels: { id: number; name: string; full: boolean }[]; transport: boolean; canteen: boolean; privacy: string[]; details: string[] };

export function AdmissionForm({ t, locale, info }: { t: T; locale: Locale; info: Info }) {
  const [state, action, pending] = useActionState<AdmissionFormState, FormData>(submitAdmission, {});
  const v = state.values ?? {};
  // Uncontrolled, and remounted with the sent level: React resets a form after its action, and a select
  // only takes its default value when mounted. The state only drives the help under the select.
  const [level, setLevel] = useState("");
  const chosen = info.levels.find((l) => String(l.id) === (level || v.level_id));
  const err = (name: AdmissionError) => (state.error === name ? t.errors[name] : undefined);
  const invalid = (name: AdmissionError) => state.error === name;
  const general = state.error === "server" ? state.message || t.errors.unavailable
    : state.error === "limited" || state.error === "unavailable" || state.error === "consent" ? t.errors[state.error] : null;

  return (
    <form action={action} className="relative flex flex-col gap-6" noValidate>
      <input type="hidden" name="lang" value={locale} />
      <div aria-hidden className="pointer-events-none absolute size-0 overflow-hidden opacity-0">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <p className="-mb-2 text-xs text-ink-500">{t.requiredFields}</p>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-sm font-semibold text-brand-700">{t.sectionChild}</legend>
        <Field label={`${t.level} *`} error={err("level")} help={chosen?.full ? t.levelFull : undefined}>
          <select key={v.level_id ?? ""} name="level_id" required defaultValue={v.level_id ?? ""} onChange={(e) => setLevel(e.target.value)} className={inputClass} aria-invalid={invalid("level")}>
            <option value="" disabled>{t.chooseLevel}</option>
            {info.levels.map((l) => <option key={l.id} value={l.id}>{l.full ? `${l.name} · ${t.waitlistShort}` : l.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t.childName} *`} error={err("child")}>
            <input name="child_name" required maxLength={120} defaultValue={v.child_name} className={inputClass} aria-invalid={invalid("child")} />
          </Field>
          <Field label={t.childNameLatin} help={t.childNameLatinHelp}>
            <input name="child_name_latin" maxLength={120} dir="ltr" defaultValue={v.child_name_latin} className={inputClass} />
          </Field>
          <Field label={`${t.birthDate} *`} error={err("birth")}>
            <input name="birth_date" type="date" required dir="ltr" defaultValue={v.birth_date} className={inputClass} aria-invalid={invalid("birth")} />
          </Field>
          <Field label={t.gender}>
            <select key={`g${v.gender ?? ""}`} name="gender" defaultValue={v.gender ?? ""} className={inputClass}>
              <option value="">—</option>
              <option value="female">{t.girl}</option>
              <option value="male">{t.boy}</option>
            </select>
          </Field>
          <Field label={t.previousSchool}>
            <input name="previous_school" maxLength={120} defaultValue={v.previous_school} className={inputClass} />
          </Field>
          <Field label={t.massar} help={t.massarHelp} error={err("massar")}>
            <input name="massar_code" maxLength={12} dir="ltr" defaultValue={v.massar_code} className={inputClass} aria-invalid={invalid("massar")} />
          </Field>
        </div>
        {(info.transport || info.canteen) && (
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {info.transport && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="transport" value="1" defaultChecked={v.transport === "1"} className="size-4 accent-brand-600" />
                {t.transport}
              </label>
            )}
            {info.canteen && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="canteen" value="1" defaultChecked={v.canteen === "1"} className="size-4 accent-brand-600" />
                {t.canteen}
              </label>
            )}
          </div>
        )}
        <Field label={t.needs} help={t.needsHelp}>
          <textarea name="needs" rows={2} maxLength={1000} defaultValue={v.needs} className={inputClass} />
        </Field>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-sm font-semibold text-brand-700">{t.sectionFamily}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t.guardianName} *`} error={err("guardian")}>
            <input name="guardian_name" required maxLength={120} autoComplete="name" defaultValue={v.guardian_name} className={inputClass} aria-invalid={invalid("guardian")} />
          </Field>
          <Field label={`${t.phone} *`} error={err("phone")} help={t.phoneHelp}>
            <input name="guardian_phone" type="tel" required autoComplete="tel" dir="ltr" maxLength={32} defaultValue={v.guardian_phone} className={inputClass} aria-invalid={invalid("phone")} />
          </Field>
          <Field label={t.email} error={err("email")} help={t.emailHelp}>
            <input name="guardian_email" type="email" autoComplete="email" dir="ltr" maxLength={120} defaultValue={v.guardian_email} className={inputClass} aria-invalid={invalid("email")} />
          </Field>
          <Field label={t.city}>
            <input name="city" maxLength={80} autoComplete="address-level2" defaultValue={v.city} className={inputClass} />
          </Field>
          <Field label={t.language} help={t.languageHelp}>
            <select key={`l${v.guardian_lang ?? ""}`} name="guardian_lang" defaultValue={v.guardian_lang || locale} className={inputClass}>
              <option value="ar">العربية</option>
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
          </Field>
        </div>
        <Field label={t.message}>
          <textarea name="message" rows={3} maxLength={1000} defaultValue={v.message} className={inputClass} />
        </Field>
      </fieldset>

      {info.privacy.length > 0 && (
        <section className="rounded-xl bg-sand-100 px-4 py-3 text-xs text-ink-700">
          <h2 className="mb-1 font-semibold">{t.privacyTitle}</h2>
          <p>{info.privacy.join(" ")}</p>
          {info.details.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer font-medium text-brand-700">{t.privacyMore}</summary>
              <ul className="mt-1 list-disc space-y-1 ps-4">{info.details.map((line) => <li key={line}>{line}</li>)}</ul>
            </details>
          )}
        </section>
      )}
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <input type="checkbox" name="consent" value="1" required className="mt-0.5 size-4 shrink-0 accent-brand-600" />
        <span>{t.consent}</span>
      </label>
      {general && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{general}</p>}
      <Button type="submit" disabled={pending}>{pending ? t.sending : t.submit}</Button>
    </form>
  );
}
