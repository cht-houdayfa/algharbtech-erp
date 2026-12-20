"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { DIRECTIONS, type Direction } from "@/lib/school-query";
import { ErrorNote } from "../../school/error-note";
import { parentRideSkip, type ParentFormState } from "../actions";

type S = Dictionary["school"];

/** The family tells the bus their child will not ride on a day (one way or both). */
export function ParentRideSkipForm({ t, locale, student, today }: { t: S; locale: Locale; student: number; today: string }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(parentRideSkip, {});
  const k = t.transport;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.date}</span>
        <input name="date" type="date" required min={today} dir="ltr" defaultValue={state.values?.date ?? today} className={inputClass} /></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.trips}</span>
        <select key={`d${state.values?.direction ?? ""}`} name="direction" defaultValue={state.values?.direction ?? "both"} className={inputClass}>
          {(["both", ...DIRECTIONS] as const).map((w) => <option key={w} value={w}>{k.ways[w]}</option>)}
        </select></label>
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.notRidingSave}</Button>
      <div className="w-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

/** Cancels it: the child takes the bus after all (before the same deadline). */
export function ParentRideBack({ t, locale, student, date, direction }: { t: S; locale: Locale; student: number; date: string; direction: Direction }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(parentRideSkip, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="cancel" value="1" />
      <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{t.transport.rideBack}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
