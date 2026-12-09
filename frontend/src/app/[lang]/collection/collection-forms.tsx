"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { saveCalendar, savePromise, sendReminder, type CollectionState } from "./actions";

type T = Dictionary["collection"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const done = useSearchParams().get("done");
  const texts = t.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  return <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{texts[done]}</p>;
}

/** The three reminder thresholds (days after the due date), automatic sending and attached PDFs.
 * Controlled, so typed values survive an error. */
export function CalendarForm({ t, locale, days, auto, attachPdf }: {
  t: T; locale: Locale; days: [number, number, number]; auto: boolean; attachPdf: boolean;
}) {
  const [state, action, pending] = useActionState<CollectionState, FormData>(saveCalendar, {});
  const [values, setValues] = useState(days.map(String));
  const [isAuto, setAuto] = useState(auto);
  const [pdf, setPdf] = useState(attachPdf);
  const set = (i: number, v: string) => setValues(values.map((x, j) => (j === i ? v : x)));
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <h2 className="font-semibold">{t.calendarTitle}</h2>
      <div className="grid grid-cols-3 gap-2">
        {[t.levels[1], t.levels[2], t.levels[3]].map((label, i) => (
          <Field key={label} label={label}>
            <input name={`d${i + 1}`} inputMode="numeric" dir="ltr" value={values[i]} onChange={(e) => set(i, e.target.value)}
              aria-invalid={state.error === "days"} className={`${inputClass} tabular-nums`} />
          </Field>
        ))}
      </div>
      <p className="text-xs text-ink-500">{t.calendarHelp}</p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="auto" checked={isAuto} onChange={(e) => setAuto(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
        <span><span className="font-medium">{t.autoLabel}</span><span className="block text-xs text-ink-500">{t.autoHelp}</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="attach_pdf" checked={pdf} onChange={(e) => setPdf(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
        <span><span className="font-medium">{t.pdfLabel}</span><span className="block text-xs text-ink-500">{t.pdfHelp}</span></span>
      </label>
      <ErrorText t={t} error={state.error} />
      <div><Button variant="secondary" disabled={pending}>{pending ? t.working : t.save}</Button></div>
    </form>
  );
}

export function SendForm({ t, locale, id, suggested, lastLevel, email }: {
  t: T; locale: Locale; id: number; suggested: number | null; lastLevel: number; email: string;
}) {
  const [state, action, pending] = useActionState<CollectionState, FormData>(sendReminder, {});
  const [level, setLevel] = useState(String(suggested ?? Math.min(lastLevel + 1, 3)));
  return (
    <form action={action} className="flex flex-col gap-3"
      onSubmit={(e) => { if (!window.confirm(t.sendConfirm.replace("{email}", email))) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Field label={t.level}>
        <select name="level" value={level} onChange={(e) => setLevel(e.target.value)} className={inputClass}>
          {([1, 2, 3] as const).map((l) => <option key={l} value={l}>{t.levels[l]}</option>)}
        </select>
      </Field>
      <p className="text-xs text-ink-500">{t.levelHelp[level as "1" | "2" | "3"]}</p>
      <ErrorText t={t} error={state.error} />
      <div><Button disabled={pending}>{pending ? t.working : t.send}</Button></div>
    </form>
  );
}

export function PromiseForm({ t, locale, id, moveId, date, note, today }: {
  t: T; locale: Locale; id: number; moveId: number; date: string; note: string; today: string;
}) {
  const [state, action, pending] = useActionState<CollectionState, FormData>(savePromise, {});
  const [day, setDay] = useState(date);
  const [text, setText] = useState(note);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="move_id" value={moveId} />
      <div className="flex flex-wrap items-center gap-1.5">
        <input type="date" name="promise_date" aria-label={t.promiseDate} value={day} min={today} dir="ltr"
          onChange={(e) => setDay(e.target.value)} aria-invalid={state.error === "promise"} className={`${inputClass} w-40 py-1.5`} />
        <input name="note" aria-label={t.promiseNote} placeholder={t.promiseNote} value={text} maxLength={200}
          onChange={(e) => setText(e.target.value)} className={`${inputClass} w-40 py-1.5`} />
        <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">
          {pending ? t.working : t.savePromise}
        </button>
      </div>
      {state.error && <span role="alert" className="text-xs text-danger-700">{(t.errors as Record<string, string>)[state.error] ?? state.error}</span>}
    </form>
  );
}
