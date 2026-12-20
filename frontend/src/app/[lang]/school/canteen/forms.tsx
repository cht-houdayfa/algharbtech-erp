"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Menu } from "@/lib/school";
import { assignCanteen, saveCanteenSettings, saveMeals, saveMenus, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
type Pupil = { id: number; name: string; class_name: string; ate: boolean; canteen_plan?: "month" | "meal"; allergies?: string; month_meals: number; health_allergy?: string; health_severe?: boolean };

/** Who ate at the canteen today: one tap per pupil, allergies shown in red next to the name. */
export function MealsForm({ t, locale, date, pupils, taken }: { t: T; locale: Locale; date: string; pupils: Pupil[]; taken: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveMeals, {});
  const k = t.canteen;
  // Before the first save, the monthly subscribers are ticked: they normally eat every day.
  const [ate, setAte] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(pupils.map((p) => [p.id, taken ? p.ate : p.canteen_plan !== "meal"])));
  const count = pupils.filter((p) => ate[p.id]).length;
  const setAll = (v: boolean) => setAte(Object.fromEntries(pupils.map((p) => [p.id, v])));
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="date" value={date} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">{k.eating.replace("{n}", String(count)).replace("{total}", String(pupils.length))}</span>
        <button type="button" onClick={() => setAll(true)} className="text-brand-700 hover:underline">{k.all}</button>
        <button type="button" onClick={() => setAll(false)} className="text-brand-700 hover:underline">{k.none}</button>
      </div>
      <ul className="divide-y divide-sand-100">
        {pupils.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <input type="checkbox" name="ate" value={p.id} checked={!!ate[p.id]} onChange={(e) => setAte({ ...ate, [p.id]: e.target.checked })} className="size-5 accent-brand-600" />
              <span className="min-w-44 text-sm font-medium"><bdi>{p.name}</bdi></span>
              <span className="text-xs text-ink-500"><bdi>{p.class_name}</bdi></span>
              <span className="rounded-full bg-sand-100 px-2 py-0.5 text-xs text-ink-700">{p.canteen_plan === "meal" ? k.plans.meal : k.plans.month}</span>
              {p.allergies && <span className="rounded-full bg-danger-100 px-2 py-0.5 text-xs font-semibold text-danger-700">⚠ <bdi>{p.allergies}</bdi></span>}
              {p.health_allergy && p.health_allergy !== p.allergies && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${p.health_severe ? "bg-danger-100 text-danger-700" : "bg-warning-100 text-warning-700"}`}>⚕ <bdi>{p.health_allergy}</bdi></span>}
              {p.canteen_plan === "meal" && <span className="ms-auto text-xs text-ink-500">{k.monthMeals.replace("{n}", String(p.month_meals))}</span>}
            </label>
          </li>
        ))}
      </ul>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending || pupils.length === 0}>{pending ? t.form.working : taken ? k.update : k.save}</Button>
    </form>
  );
}

/** The week's menus, Monday to Saturday; an empty day removes its menu. */
export function MenusForm({ t, locale, date, menus, dayName }: { t: T; locale: Locale; date: string; menus: Menu[]; dayName: Record<string, string> }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveMenus, {});
  const k = t.canteen;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="date" value={date} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {menus.map((m) => (
          <fieldset key={m.date} className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-sand-200">
            <input type="hidden" name="day" value={m.date} />
            <legend className="px-1 text-sm font-semibold"><bdi>{dayName[m.date]}</bdi></legend>
            {(["starter", "main", "dessert"] as const).map((f) => (
              <input key={f} name={`${f}_${m.date}`} defaultValue={m[f]} maxLength={120} dir="auto" placeholder={k[f]} aria-label={`${k[f]} · ${dayName[m.date]}`} className={`${inputClass} py-1.5`} />
            ))}
            <input name={`note_${m.date}`} defaultValue={m.note} maxLength={120} dir="auto" placeholder={k.note} aria-label={`${k.note} · ${dayName[m.date]}`} className={`${inputClass} py-1.5 text-xs`} />
          </fieldset>
        ))}
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.saveMenus}</Button>
    </form>
  );
}

/** Puts a pupil on the canteen (monthly or per meal), takes them off, or records their allergies. */
export function CanteenPupilForm({ t, locale, date, pupils }: { t: T; locale: Locale; date: string;
  pupils: { id: number; name: string; class_name: string; plan: "none" | "month" | "meal"; allergies: string }[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(assignCanteen, {});
  const k = t.canteen;
  const [student, setStudent] = useState(state.values?.student ?? "");
  const current = pupils.find((p) => String(p.id) === student);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="date" value={date} />
      <Field label={t.transport.pupil}>
        <select name="student" required value={student} onChange={(e) => setStudent(e.target.value)} className={inputClass}>
          <option value="" disabled>—</option>
          {pupils.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.class_name}{p.plan !== "none" ? ` (${k.plans[p.plan]})` : ""}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={k.plan}>
          <select key={`p${student}`} name="plan" defaultValue={state.values?.plan ?? (current?.plan === "none" || !current ? "month" : current.plan)} className={inputClass}>
            <option value="month">{k.plans.month}</option>
            <option value="meal">{k.plans.meal}</option>
            <option value="none">{k.plans.none}</option>
          </select>
        </Field>
        <Field label={k.allergies}>
          <input key={`a${student}`} name="allergies" maxLength={200} dir="auto" defaultValue={state.values?.allergies ?? current?.allergies ?? ""} placeholder={k.allergiesHint} className={inputClass} />
        </Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
    </form>
  );
}

export function CanteenSettingsForm({ t, locale, fee, mealPrice, currency }: { t: T; locale: Locale; fee: number; mealPrice: number; currency: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCanteenSettings, {});
  const k = t.canteen;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`${k.monthlyFee} (${currency})`}>
          <input name="canteen_fee" inputMode="decimal" dir="ltr" defaultValue={state.values?.canteen_fee ?? String(fee)} className={inputClass} />
        </Field>
        <Field label={`${k.mealPrice} (${currency})`} help={k.mealPriceHelp}>
          <input name="meal_price" inputMode="decimal" dir="ltr" defaultValue={state.values?.meal_price ?? String(mealPrice)} className={inputClass} />
        </Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
    </form>
  );
}
