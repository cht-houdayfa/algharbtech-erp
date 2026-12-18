"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { RouteChoice } from "@/lib/school";
import { DIRECTIONS } from "@/lib/school-query";
import { decideDoor, decideRideChange, saveRideChange, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type T = Dictionary["school"];

/** Approves (seats of that day checked) or refuses, with a reason the family reads, a family's one-day change. */
export function DecideChange({ t, locale, change, back }: { t: T; locale: Locale; change: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(decideRideChange, {});
  const k = t.transport;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="change" value={change} />
      <input type="hidden" name="back" value={back} />
      <Button name="approve" value="1" className="w-fit" disabled={pending}>{k.changeApprove}</Button>
      <input name="reason" maxLength={200} placeholder={k.changeReason} defaultValue={state.values?.reason ?? ""} className={`${inputClass} min-w-48 flex-1`} />
      <button name="approve" value="0" disabled={pending}
        className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-danger-700 ring-1 ring-sand-200 hover:bg-danger-100 disabled:opacity-50">{k.changeRefuse}</button>
      <div className="w-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function CancelChange({ t, locale, change, back }: { t: T; locale: Locale; change: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRideChange, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="cancel" value={change} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{t.transport.changeCancel}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** The office notes a one-day change itself (a call from the family): approved at once, seats checked. */
export function ChangeForm({ t, locale, date, back, routes, pupils }: {
  t: T; locale: Locale; date: string; back: string; routes: RouteChoice[]; pupils: { id: number; name: string; class_name: string }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRideChange, {});
  const k = t.transport;
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.pupil}</span>
        <select key={`p${v.student ?? ""}`} name="student" required defaultValue={v.student ?? ""} className={inputClass}>
          <option value="" disabled>—</option>
          {pupils.map((p) => <option key={p.id} value={p.id}>{p.name}{p.class_name ? ` · ${p.class_name}` : ""}</option>)}
        </select></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.date}</span>
        <input name="date" type="date" required dir="ltr" defaultValue={v.date ?? date} className={inputClass} /></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.trips}</span>
        <select key={`d${v.direction ?? ""}`} name="direction" defaultValue={v.direction ?? "home"} className={inputClass}>
          {(["both", ...DIRECTIONS] as const).map((w) => <option key={w} value={w}>{k.ways[w]}</option>)}
        </select></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.changeTo}</span>
        <select key={`s${v.stop ?? ""}`} name="stop" required defaultValue={v.stop ?? ""} className={inputClass}>
          <option value="" disabled>{k.noStop}</option>
          {routes.filter((r) => r.stops.length > 0).map((r) => (
            <optgroup key={r.id} label={r.name}>
              {r.stops.map((s) => <option key={s.id} value={`${r.id}:${s.id}`}>{s.name}</option>)}
            </optgroup>
          ))}
        </select></label>
      <label className="text-sm lg:col-span-2"><span className="mb-1 block text-xs text-ink-500">{k.changeNote}</span>
        <input name="note" maxLength={200} defaultValue={v.note ?? ""} placeholder={k.changeNoteHint} className={inputClass} /></label>
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.changeSave}</Button>
      <div className="sm:col-span-2 lg:col-span-3"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function DecideDoor({ t, locale, stop, back }: { t: T; locale: Locale; stop: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(decideDoor, {});
  const k = t.transport;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="stop" value={stop} />
      <input type="hidden" name="back" value={back} />
      <Button name="accept" value="1" className="w-fit" disabled={pending}>{k.doorAccept}</Button>
      <button name="accept" value="0" disabled={pending}
        className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-danger-700 ring-1 ring-sand-200 hover:bg-danger-100 disabled:opacity-50">{k.doorRefuse}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
