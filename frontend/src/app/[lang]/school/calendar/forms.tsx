"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CalendarEntry, CalendarKind, Named } from "@/lib/school";
import { deleteCalendarEntry, loadOfficialCalendar, saveCalendarEntry, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** Adds a day off or an event, or changes one (entry given). */
export function CalendarForm({ t, locale, back, kinds, levels, entry, today }: {
  t: T; locale: Locale; back: string; kinds: CalendarKind[]; levels: Named[]; entry?: CalendarEntry; today: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCalendarEntry, {});
  const k = t.calendar;
  const draft = entry ? { name: entry.name, kind: entry.kind, date_from: entry.date_from, date_to: entry.date_to === entry.date_from ? "" : entry.date_to,
    estimated: entry.estimated ? "1" : "", note: entry.note, levels: entry.level_ids.join(",") }
    : { name: "", kind: "closure", date_from: today, date_to: "", estimated: "", note: "", levels: "" };
  const v = { ...draft, ...state.values };
  const chosen = new Set(v.levels.split(",").filter(Boolean));
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <Field label={k.name}>
        <input name="name" required maxLength={120} defaultValue={v.name} readOnly={entry?.official} className={inputClass} />
      </Field>
      <Field label={k.kind}>
        <select key={`k${v.kind}`} name="kind" defaultValue={v.kind} className={inputClass}>
          {kinds.map((x) => <option key={x} value={x}>{k.kinds[x]}</option>)}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.from}>
          <input name="date_from" type="date" required dir="ltr" defaultValue={v.date_from} className={inputClass} />
        </Field>
        <Field label={k.to} help={k.toHelp}>
          <input name="date_to" type="date" dir="ltr" defaultValue={v.date_to} className={inputClass} />
        </Field>
      </div>
      {levels.length > 0 && (
        <fieldset className="text-sm">
          <legend className="mb-1.5 font-medium text-ink-700">{k.levels}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {levels.map((l) => (
              <label key={l.id} className="flex items-center gap-2">
                <input type="checkbox" name="level" value={l.id} defaultChecked={chosen.has(String(l.id))} className="size-4" /> {l.name}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-500">{k.levelsHelp}</p>
        </fieldset>
      )}
      <Field label={k.note}>
        <input name="note" maxLength={200} defaultValue={v.note} className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="estimated" value="1" defaultChecked={v.estimated === "1"} className="size-4" /> {k.estimatedHelp}
      </label>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : entry ? t.setup.save : k.add}</Button>
    </form>
  );
}

export function DeleteCalendarButton({ t, locale, back, entry }: { t: T; locale: Locale; back: string; entry: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteCalendarEntry, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="entry" value={entry} />
      <ErrorNote t={t} error={state.error} />
      <button disabled={pending} className="text-sm font-semibold text-danger-700 hover:underline">{t.calendar.remove}</button>
    </form>
  );
}

export function LoadOfficialButton({ t, locale, year }: { t: T; locale: Locale; year: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(loadOfficialCalendar, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={year} />
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.calendar.loadOfficial}</Button>
    </form>
  );
}
