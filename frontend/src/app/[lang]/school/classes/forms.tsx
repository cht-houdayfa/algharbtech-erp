"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { NextLevelProposal } from "@/lib/school";
import { saveClass, saveCmi, saveLevel, saveLevelOrder, saveSettings, saveYear, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
const CYCLES = ["preschool", "primary", "middle", "high"] as const;
const VATS = ["0", "10", "20"] as const;

export function YearForm({ t, locale }: { t: T; locale: Locale }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveYear, {});
  const v = state.values ?? {};
  const y = new Date().getFullYear();
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.setup.yearName}><input name="name" required dir="ltr" defaultValue={v.name ?? `${y}-${y + 1}`} className={inputClass} /></Field>
      <Field label={t.setup.start}><input name="date_start" type="date" dir="ltr" required defaultValue={v.date_start ?? `${y}-09-01`} className={inputClass} /></Field>
      <Field label={t.setup.end}><input name="date_end" type="date" dir="ltr" required defaultValue={v.date_end ?? `${y + 1}-06-30`} className={inputClass} /></Field>
      <Button disabled={pending}>{t.setup.addYear}</Button>
      <div className="sm:col-span-4"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

type LevelInit = { id: number; name: string; cycle: string; tuition: number; registration: number; insurance?: number; reregistration: number; next_level_id: number | null; last_level?: boolean; sequence: number; active: boolean };

export function LevelForm({ t, locale, level, levels }: { t: T; locale: Locale; level?: LevelInit; levels: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveLevel, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <input type="hidden" name="lang" value={locale} />
      {level && <input type="hidden" name="id" value={level.id} />}
      <Field label={t.setup.levelName}><input name="name" required maxLength={64} defaultValue={v.name ?? level?.name ?? ""} placeholder="CE1" className={inputClass} /></Field>
      <Field label={t.setup.cycle}>
        <select name="cycle" defaultValue={v.cycle ?? level?.cycle ?? "primary"} className={inputClass}>
          {CYCLES.map((c) => <option key={c} value={c}>{t.cycles[c]}</option>)}
        </select>
      </Field>
      <Field label={t.setup.tuition}><input name="tuition" inputMode="decimal" dir="ltr" required defaultValue={v.tuition ?? (level ? String(level.tuition) : "")} className={inputClass} /></Field>
      <Field label={t.setup.registration}><input name="registration" inputMode="decimal" dir="ltr" defaultValue={v.registration ?? (level ? String(level.registration) : "")} className={inputClass} /></Field>
      <Field label={t.setup.reregistration} help={t.setup.reregistrationHelp}><input name="reregistration" inputMode="decimal" dir="ltr" defaultValue={v.reregistration ?? (level?.reregistration ? String(level.reregistration) : "")} className={inputClass} /></Field>
      <Field label={t.setup.insurance} help={t.setup.insuranceHelp}><input name="insurance" inputMode="decimal" dir="ltr" defaultValue={v.insurance ?? (level?.insurance ? String(level.insurance) : "")} className={inputClass} /></Field>
      <Field label={t.setup.nextLevel} help={t.setup.nextLevelHelp}>
        <select name="next_level_id" defaultValue={v.next_level_id ?? (level?.last_level ? "last" : String(level?.next_level_id ?? ""))} className={inputClass}>
          <option value="">{t.setup.nextUnset}</option>
          <option value="last">{t.setup.lastLevel}</option>
          {levels.filter((l) => l.id !== level?.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <Field label={t.setup.order}><input name="sequence" inputMode="numeric" dir="ltr" defaultValue={v.sequence ?? String(level?.sequence ?? 10)} className={inputClass} /></Field>
      <div className="flex flex-col gap-2">
        {level && (
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="active" value="0" defaultChecked={!level.active} className="size-4 accent-brand-600" />{t.setup.archive}
          </label>
        )}
        <Button disabled={pending}>{level ? t.setup.save : t.setup.addLevel}</Button>
      </div>
      <div className="sm:col-span-4"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

/** Levels without a next one: the usual Moroccan order, proposed on request and saved once reviewed. */
export function NextLevelsForm({ t, locale, proposals, levels, open }: {
  t: T; locale: Locale; proposals: NextLevelProposal[]; levels: { id: number; name: string }[]; open: boolean;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveLevelOrder, {});
  const v = state.values ?? {};
  const hint = (p: NextLevelProposal) => p.kind === "missing" ? t.setup.nextMissing.replace("{level}", p.missing)
    : p.kind === "choose" ? t.setup.nextChoose : p.kind === "unknown" ? t.setup.nextUnknown : null;
  return (
    <details open={open || undefined} className="mt-3">
      <summary className="w-fit cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 ring-1 ring-sand-200 hover:bg-sand-100">{t.setup.nextPropose}</summary>
      <form action={action} className="mt-3 flex flex-col gap-3 rounded-xl bg-white p-4 text-ink-900">
        <input type="hidden" name="lang" value={locale} />
        <p className="text-sm text-ink-500">{t.setup.nextReview}</p>
        <ul className="flex flex-col gap-3">
          {proposals.map((p) => (
            <li key={p.id} className="grid items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[8rem_16rem_1fr]">
              <input type="hidden" name="level" value={p.id} />
              <span id={`next-${p.id}`} className="font-semibold">{p.name}</span>
              <select name={`n_${p.id}`} aria-labelledby={`next-${p.id}`} defaultValue={v[String(p.id)] ?? (p.kind === "last" ? "last" : String(p.next_level_id ?? ""))} className={inputClass}>
                <option value="">{t.setup.nextUnset}</option>
                <option value="last">{t.setup.lastLevel}</option>
                {levels.filter((l) => l.id !== p.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              {hint(p) && <span className="text-xs text-warning-700">{hint(p)}</span>}
            </li>
          ))}
        </ul>
        <ErrorNote t={t} error={state.error} />
        <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.nextSave}</Button>
      </form>
    </details>
  );
}

type ClassInit = { id: number; name: string; level_id: number; capacity: number; teacher: string; main_teacher_id?: number | null; room_id?: number | null };

export function ClassForm({ t, locale, yearId, levels, cls, teachers = [], rooms = [] }: {
  t: T; locale: Locale; yearId: number; levels: { id: number; name: string }[]; cls?: ClassInit;
  teachers?: { id: number; name: string }[]; rooms?: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveClass, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3 sm:items-end">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year_id" value={yearId} />
      {cls && <input type="hidden" name="id" value={cls.id} />}
      <Field label={t.setup.className}><input name="name" required maxLength={32} dir="ltr" defaultValue={v.name ?? cls?.name ?? ""} placeholder="CE1-A" className={inputClass} /></Field>
      <Field label={t.setup.level}>
        <select name="level_id" required defaultValue={v.level_id ?? String(cls?.level_id ?? "")} className={inputClass}>
          <option value="" disabled>—</option>
          {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <Field label={t.setup.capacity}><input name="capacity" inputMode="numeric" dir="ltr" defaultValue={v.capacity ?? String(cls?.capacity ?? 30)} className={inputClass} /></Field>
      {teachers.length > 0 ? (
        <Field label={t.setup.teacher}>
          <select name="main_teacher_id" defaultValue={v.main_teacher_id ?? String(cls?.main_teacher_id ?? "")} className={inputClass}>
            <option value="">—</option>
            {teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
      ) : (
        <Field label={t.setup.teacher}><input name="teacher" maxLength={64} defaultValue={v.teacher ?? cls?.teacher ?? ""} className={inputClass} /></Field>
      )}
      {rooms.length > 0 && (
        <Field label={t.timetable.usualRoom}>
          <select name="room_id" defaultValue={v.room_id ?? String(cls?.room_id ?? "")} className={inputClass}>
            <option value="">—</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
      )}
      <Button disabled={pending}>{cls ? t.setup.save : t.setup.addClass}</Button>
      <div className="sm:col-span-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

type Settings = { transport_fee: number; canteen_fee: number; sibling_discount: number; pass_average: number; vat_tuition: string; vat_transport: string; vat_canteen: string; vat_insurance: string };

export function SettingsForm({ t, locale, settings }: { t: T; locale: Locale; settings: Settings }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveSettings, {});
  const v = state.values ?? {};
  const vat = (name: "vat_tuition" | "vat_transport" | "vat_canteen" | "vat_insurance", label: string, help?: string) => (
    <Field label={label} help={help}>
      <select name={name} defaultValue={v[name] ?? settings[name]} className={inputClass}>
        {VATS.map((r) => <option key={r} value={r}>{r === "0" ? t.setup.exempt : `${r} %`}</option>)}
      </select>
    </Field>
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t.setup.transportFee}><input name="transport_fee" inputMode="decimal" dir="ltr" defaultValue={v.transport_fee ?? String(settings.transport_fee)} className={inputClass} /></Field>
        <Field label={t.setup.canteenFee}><input name="canteen_fee" inputMode="decimal" dir="ltr" defaultValue={v.canteen_fee ?? String(settings.canteen_fee)} className={inputClass} /></Field>
        <Field label={t.setup.sibling} help={t.setup.siblingHelp}><input name="sibling_discount" inputMode="decimal" dir="ltr" defaultValue={v.sibling_discount ?? String(settings.sibling_discount)} className={inputClass} /></Field>
        <Field label={t.setup.passAverage} help={t.setup.passAverageHelp}><input name="pass_average" inputMode="decimal" dir="ltr" defaultValue={v.pass_average ?? String(settings.pass_average ?? 10)} className={inputClass} /></Field>
        {vat("vat_tuition", t.setup.vatTuition, t.setup.vatTuitionHelp)}
        {vat("vat_transport", t.setup.vatTransport, t.setup.vatCheck)}
        {vat("vat_canteen", t.setup.vatCanteen, t.setup.vatCheck)}
        {vat("vat_insurance", t.setup.vatInsurance, t.setup.vatCheck)}
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{t.setup.save}</Button>
    </form>
  );
}

/** The school's CMI merchant account for parents' card payments. The store key is write-only. */
export function CmiForm({ t, locale, clientId, keySet, live }: { t: T; locale: Locale; clientId: string; keySet: boolean; live: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCmi, {});
  const c = t.cmi;
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="lang" value={locale} />
      <Field label={c.clientId}>
        <input name="client_id" dir="ltr" autoComplete="off" defaultValue={state.values?.client_id ?? clientId} className={inputClass} />
      </Field>
      <Field label={c.storeKey} help={keySet ? c.keySet : c.keyHelp}>
        <input name="store_key" type="password" dir="ltr" autoComplete="new-password" placeholder={keySet ? "••••••••" : ""} className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="live" value="1" defaultChecked={live} className="size-4 accent-brand-600" />{c.live}</label>
      {keySet && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="clear_key" value="1" className="size-4 accent-brand-600" />{c.clearKey}</label>}
      <div className="sm:col-span-2 flex flex-col gap-3">
        <ErrorNote t={t} error={state.error} />
        <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
      </div>
    </form>
  );
}
